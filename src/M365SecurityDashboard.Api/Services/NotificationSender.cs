using System.Net;
using System.Net.Http.Headers;
using System.Net.Mail;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using M365SecurityDashboard.Api.Data;
using M365SecurityDashboard.Api.Models;
using M365SecurityDashboard.Api.Services.Common;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace M365SecurityDashboard.Api.Services;

/// <summary>
/// Delivers triggered-alert notifications over Microsoft Teams / Slack incoming
/// webhooks, SMTP email, and a generic JSON webhook. Every attempt is logged.
/// </summary>
public sealed class NotificationSender(
    IHttpClientFactory httpFactory,
    SecretProtector protector,
    ILogger<NotificationSender> logger,
    IConfiguration? config = null,
    IOptions<EditionOptions>? edition = null)
{
    /// <summary>The HTTP client for webhook posts. Registered without request logging: .NET logs the URL's path, which is the credential.</summary>
    public const string WebhookClient = "webhooks";

    public sealed record ReportAttachment(string FileName, string ContentType, byte[] Bytes);

    // An unrecognised severity ranks as low, so it is still delivered at the lowest threshold.
    private static int Rank(string? sev) => SeverityScale.Rank(sev, unknownAs: SeverityScale.Low);

    /// <summary>Deep link to this alert in Vigil365 — one click from a Teams
    /// message or email straight to the alert. Null when no base URL is configured.</summary>
    private string? AlertLink(TriggeredAlert a)
    {
        var baseUrl = config?["Auth:RedirectUri"];
        return string.IsNullOrWhiteSpace(baseUrl) ? null : $"{baseUrl.TrimEnd('/')}/#/alertcenter?alert={a.Id}";
    }

    /// <summary>
    /// The current client's name, for messages that may land in a channel several clients
    /// share. Null in the single-tenant edition, where there is only one organisation to mean.
    /// </summary>
    private async Task<string?> ClientNameAsync(AppDbContext db, CancellationToken ct)
    {
        if (edition?.Value.IsMsp != true || db.CurrentTenantIdOrNull is not Guid id) return null;
        var name = await db.ClientTenants.AsNoTracking().Where(t => t.Id == id).Select(t => t.Name).FirstOrDefaultAsync(ct);
        return string.IsNullOrWhiteSpace(name) ? null : name.Trim();
    }

    /// <summary>Dispatch all configured channels for a single triggered alert.</summary>
    public async Task DispatchAsync(AppDbContext db, NotificationSettings cfg, TriggeredAlert alert, CancellationToken ct)
    {
        if (Rank(alert.Severity) < Rank(cfg.MinSeverity))
            return; // below the configured minimum severity — skip

        // Sensitive fields are stored DPAPI-encrypted at rest — decrypt for use only.
        var teamsUrl = protector.Unprotect(cfg.TeamsWebhookUrl);
        var webhookUrl = protector.Unprotect(cfg.WebhookUrl);
        var webhookSecret = protector.Unprotect(cfg.WebhookSigningSecret);
        var smtpPassword = protector.Unprotect(cfg.SmtpPassword);

        // Channels in digest mode are skipped here — the NotificationDigestWorker
        // batches their alerts into a single daily rollup instead.
        if (cfg.TeamsEnabled && !cfg.TeamsDigest && !string.IsNullOrWhiteSpace(teamsUrl))
            await SendTeamsAsync(db, teamsUrl!, alert, ct);

        if (cfg.WebhookEnabled && !cfg.WebhookDigest && !string.IsNullOrWhiteSpace(webhookUrl))
            await SendWebhookAsync(db, webhookUrl!, webhookSecret, alert, ct);

        if (cfg.EmailEnabled && !cfg.EmailDigest && !string.IsNullOrWhiteSpace(cfg.SmtpHost))
        {
            var to = alert.Status == "new" ? EmailRecipients(cfg) : cfg.DefaultRecipient;
            if (!string.IsNullOrWhiteSpace(to))
                await SendEmailAsync(db, cfg, smtpPassword, to!, alert, ct);
        }
    }

    private static string? FirstNonEmpty(params string?[] vals)
        => vals.FirstOrDefault(v => !string.IsNullOrWhiteSpace(v));

    /// <summary>The routed recipients; with none, the From mailbox — unless this client's routing leaves the MSP out.</summary>
    private static string? EmailRecipients(NotificationSettings cfg)
        => FirstNonEmpty(cfg.DefaultRecipient, cfg.FromAddressFallback ? cfg.FromAddress : null);

    /// <summary>
    /// Dispatches a delivery-failure heads-up, deliberately skipping the channels that
    /// are themselves failing (no point retrying a broken webhook to announce it is
    /// broken). Digest mode is ignored — this is an operational alert, always instant.
    /// </summary>
    public async Task DispatchDeliveryFailureAsync(
        AppDbContext db, NotificationSettings cfg, TriggeredAlert notice, ISet<string> failingChannels, CancellationToken ct)
    {
        var teamsUrl = protector.Unprotect(cfg.TeamsWebhookUrl);
        var webhookUrl = protector.Unprotect(cfg.WebhookUrl);
        var webhookSecret = protector.Unprotect(cfg.WebhookSigningSecret);
        var smtpPassword = protector.Unprotect(cfg.SmtpPassword);

        if (cfg.TeamsEnabled && !failingChannels.Contains("teams") && !string.IsNullOrWhiteSpace(teamsUrl))
            await SendTeamsAsync(db, teamsUrl!, notice, ct);
        if (cfg.WebhookEnabled && !failingChannels.Contains("webhook") && !string.IsNullOrWhiteSpace(webhookUrl))
            await SendWebhookAsync(db, webhookUrl!, webhookSecret, notice, ct);
        if (cfg.EmailEnabled && !failingChannels.Contains("email") && !string.IsNullOrWhiteSpace(cfg.SmtpHost))
        {
            var to = EmailRecipients(cfg);
            if (!string.IsNullOrWhiteSpace(to))
                await SendEmailAsync(db, cfg, smtpPassword, to!, notice, ct);
        }
    }

    /// <summary>
    /// Sends a one-off access-notification ("invite") email to a pre-provisioned user,
    /// reusing the configured SMTP settings. These are internal tenant users who already
    /// have Microsoft accounts — this is a courtesy notice + sign-in link, not an account
    /// creation. Returns (ok, error) rather than writing a NotificationLog row (those are
    /// keyed to triggered alerts).
    /// </summary>
    public async Task<(bool ok, string? error)> SendInviteEmailAsync(
        NotificationSettings cfg, string toEmail, string role, string dashboardUrl, CancellationToken ct)
    {
        if (!cfg.EmailEnabled || string.IsNullOrWhiteSpace(cfg.SmtpHost))
            return (false, "SMTP email is not configured. Set it up in Settings → Notifications first.");

        var smtpPassword = protector.Unprotect(cfg.SmtpPassword);
        try
        {
            using var msg = new MailMessage
            {
                From = FromAddress(cfg),
                Subject = "You've been granted access to Vigil365",
                IsBodyHtml = true,
                Body = $"""
                    <div style="font-family:Segoe UI,Arial,sans-serif;max-width:480px">
                      <h2 style="color:#2563eb;margin:0 0 8px">Vigil365 — Access Granted</h2>
                      <p style="margin:0 0 12px;color:#475569">
                        You've been granted <b>{WebUtility.HtmlEncode(role)}</b> access to the
                        Vigil365 Microsoft 365 security dashboard.
                      </p>
                      <p style="margin:0 0 16px;color:#475569">
                        Sign in with your Microsoft 365 account to get started:
                      </p>
                      <p style="margin:0 0 20px">
                        <a href="{WebUtility.HtmlEncode(dashboardUrl)}"
                           style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;
                                  padding:10px 20px;border-radius:8px;font-weight:600">Open Vigil365</a>
                      </p>
                      <p style="margin:0;color:#94a3b8;font-size:12px">
                        Access is restricted to your organisation. If you didn't expect this, you can ignore this email.
                      </p>
                    </div>
                    """,
            };
            msg.To.Add(toEmail);

            using var client = CreateSmtpClient(cfg, smtpPassword);
            await client.SendMailAsync(msg, ct);
            return (true, null);
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Invite email to {Email} failed", toEmail);
            return (false, ex.Message);
        }
    }

    /// <summary>
    /// Sends a scheduled/report email (e.g. the executive digest) over the configured
    /// SMTP settings, with an optional CSV attachment. Returns (ok, error) rather than
    /// writing a NotificationLog row (those are keyed to triggered alerts).
    /// </summary>
    public async Task<(bool ok, string? error)> SendReportEmailAsync(
        NotificationSettings cfg, IEnumerable<string> recipients, string subject,
        string htmlBody, IEnumerable<ReportAttachment> attachments, CancellationToken ct)
    {
        if (!cfg.EmailEnabled || string.IsNullOrWhiteSpace(cfg.SmtpHost))
            return (false, "SMTP email is not configured. Set it up in Settings → Notifications first.");

        var to = recipients.Where(r => !string.IsNullOrWhiteSpace(r)).Select(r => r.Trim()).Distinct().ToList();
        if (to.Count == 0) return (false, "No recipients configured for this report.");

        var smtpPassword = protector.Unprotect(cfg.SmtpPassword);
        var attachmentStreams = new List<System.IO.MemoryStream>();
        try
        {
            using var msg = new MailMessage
            {
                From = FromAddress(cfg),
                Subject = subject,
                IsBodyHtml = true,
                Body = htmlBody,
            };
            foreach (var r in to) msg.To.Add(r);

            foreach (var attachment in attachments)
            {
                if (attachment.Bytes.Length == 0) continue;
                var stream = new System.IO.MemoryStream(attachment.Bytes);
                attachmentStreams.Add(stream);
                msg.Attachments.Add(new Attachment(stream, attachment.FileName, attachment.ContentType));
            }

            using var client = CreateSmtpClient(cfg, smtpPassword);
            await client.SendMailAsync(msg, ct);
            return (true, null);
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Report email '{Subject}' failed", subject);
            return (false, ex.Message);
        }
        finally
        {
            foreach (var stream in attachmentStreams) stream.Dispose();
        }
    }

    /// <summary>
    /// Sends a batched daily digest of triggered alerts to whichever channels have
    /// digest mode enabled. Each channel attempt is logged (TriggeredAlertId = empty
    /// so digest rows are distinguishable from per-alert rows). Returns the number of
    /// channel sends that succeeded.
    /// </summary>
    public async Task<(int Sent, int Attempted)> SendDigestRollupAsync(AppDbContext db, NotificationSettings cfg, IReadOnlyList<TriggeredAlert> alerts, CancellationToken ct)
    {
        if (alerts.Count == 0) return (0, 0);
        var teamsUrl = protector.Unprotect(cfg.TeamsWebhookUrl);
        var webhookUrl = protector.Unprotect(cfg.WebhookUrl);
        var webhookSecret = protector.Unprotect(cfg.WebhookSigningSecret);
        var smtpPassword = protector.Unprotect(cfg.SmtpPassword);
        var sent = 0;
        var attempted = 0;

        var ordered = alerts.OrderByDescending(a => Rank(a.Severity)).ThenByDescending(a => a.TriggeredAt).ToList();
        var client = await ClientNameAsync(db, ct);
        var title = $"Vigil365 daily digest — {(client is null ? "" : $"{client} — ")}{alerts.Count} alert{(alerts.Count == 1 ? "" : "s")}";

        if (cfg.TeamsEnabled && cfg.TeamsDigest && !string.IsNullOrWhiteSpace(teamsUrl))
        {
            var facts = ordered.Take(20).Select(a => new { title = a.Severity.ToUpperInvariant(), value = a.PolicyName }).ToArray();
            var card = new
            {
                type = "message",
                attachments = new[] { new {
                    contentType = "application/vnd.microsoft.card.adaptive",
                    content = new {
                        type = "AdaptiveCard", version = "1.4",
                        body = new object[] {
                            new { type = "TextBlock", text = title, weight = "Bolder", size = "Medium" },
                            new { type = "FactSet", facts },
                        },
                    },
                } },
            };
            attempted++;
            if (await PostDigestAsync(db, "teams", teamsUrl!, JsonSerializer.Serialize(card), alerts.Count, ct)) sent++;
        }

        if (cfg.WebhookEnabled && cfg.WebhookDigest && !string.IsNullOrWhiteSpace(webhookUrl))
        {
            var payload = JsonSerializer.Serialize(new
            {
                source = "Vigil365", kind = "digest", count = alerts.Count,
                alerts = ordered.Select(a => new { a.PolicyName, a.Severity, a.Category, a.MetricValue, a.Threshold, a.TriggeredAt }),
            });
            attempted++;
            if (await PostDigestAsync(db, "webhook", webhookUrl!, payload, alerts.Count, ct, webhookSecret)) sent++;
        }

        if (cfg.EmailEnabled && cfg.EmailDigest && !string.IsNullOrWhiteSpace(cfg.SmtpHost))
        {
            var to = EmailRecipients(cfg);
            if (!string.IsNullOrWhiteSpace(to))
            {
                attempted++;
                if (await SendDigestEmailAsync(db, cfg, smtpPassword, to!, title, ordered, ct)) sent++;
            }
        }
        return (sent, attempted);
    }

    private async Task<bool> PostDigestAsync(AppDbContext db, string channel, string url, string json, int count, CancellationToken ct, string? signingSecret = null)
    {
        var log = new NotificationLog { TriggeredAlertId = Guid.Empty, PolicyName = $"Daily digest ({count})", Channel = channel, Target = RedactWebhookUrl(url) };
        try
        {
            var http = httpFactory.CreateClient(WebhookClient);
            http.Timeout = TimeSpan.FromSeconds(15);
            using var content = new StringContent(json, Encoding.UTF8, "application/json");
            AddWebhookSignature(content.Headers, json, signingSecret);
            using var resp = await http.PostAsync(url, content, ct);
            log.Success = resp.IsSuccessStatusCode;
            if (!resp.IsSuccessStatusCode) log.Error = TextLimits.Truncate($"{(int)resp.StatusCode} {resp.ReasonPhrase}", 1000);
        }
        catch (Exception ex)
        {
            log.Success = false;
            log.Error = TextLimits.Truncate(ex.Message, 1000);
            logger.LogWarning(ex, "Digest {Channel} send failed", channel);
        }
        db.NotificationLogs.Add(log);
        return log.Success;
    }

    private async Task<bool> SendDigestEmailAsync(AppDbContext db, NotificationSettings cfg, string? smtpPassword, string to, string title, IReadOnlyList<TriggeredAlert> alerts, CancellationToken ct)
    {
        var log = new NotificationLog { TriggeredAlertId = Guid.Empty, PolicyName = $"Daily digest ({alerts.Count})", Channel = "email", Target = TextLimits.Truncate(to, 120) };
        try
        {
            var rows = new StringBuilder();
            foreach (var a in alerts.Take(50))
                rows.Append($"<tr><td style=\"padding:4px 10px 4px 0\"><b style=\"color:#{SevColor(a.Severity)}\">{a.Severity.ToUpperInvariant()}</b></td>"
                    + $"<td style=\"padding:4px 10px 4px 0\">{WebUtility.HtmlEncode(a.PolicyName)}</td>"
                    + $"<td style=\"padding:4px 0;color:#64748b\">{a.TriggeredAt:dd MMM HH:mm}</td></tr>");
            using var msg = new MailMessage
            {
                From = FromAddress(cfg),
                Subject = $"[Vigil365] {title}",
                IsBodyHtml = true,
                Body = $"<div style=\"font-family:Segoe UI,Arial,sans-serif\"><h2 style=\"color:#2563eb;margin:0 0 12px\">{WebUtility.HtmlEncode(title)}</h2>"
                    + $"<table style=\"border-collapse:collapse;font-size:14px\">{rows}</table></div>",
            };
            msg.To.Add(to);
            using var client = CreateSmtpClient(cfg, smtpPassword);
            await client.SendMailAsync(msg, ct);
            log.Success = true;
        }
        catch (Exception ex)
        {
            log.Success = false;
            log.Error = TextLimits.Truncate(ex.Message, 1000);
            logger.LogWarning(ex, "Digest email send failed");
        }
        db.NotificationLogs.Add(log);
        return log.Success;
    }

    private static string SevColor(string sev) => SeverityScale.HexColor(sev);

    private static SmtpClient CreateSmtpClient(NotificationSettings cfg, string? smtpPassword) => new(cfg.SmtpHost, cfg.SmtpPort)
    {
        EnableSsl = cfg.SmtpUseSsl,
        Credentials = string.IsNullOrWhiteSpace(cfg.SmtpUsername)
            ? CredentialCache.DefaultNetworkCredentials
            : new NetworkCredential(cfg.SmtpUsername, smtpPassword),
    };

    private static MailAddress FromAddress(NotificationSettings cfg) =>
        new(cfg.FromAddress ?? cfg.SmtpUsername ?? "vigil365@localhost");

    private async Task SendTeamsAsync(AppDbContext db, string url, TriggeredAlert a, CancellationToken ct)
    {
        var cardColor = a.Severity.ToLowerInvariant() switch
        {
            "critical" or "high" => "Attention",
            "medium" => "Warning",
            "low" => "Accent",
            _ => "Default"
        };
        var client = await ClientNameAsync(db, ct);

        // Modern Adaptive Card structure compatible with Teams Workflows / Incoming Webhooks
        var cardPayload = new
        {
            type = "message",
            attachments = new[]
            {
                new
                {
                    contentType = "application/vnd.microsoft.card.adaptive",
                    content = new
                    {
                        type = "AdaptiveCard",
                        version = "1.4",
                        body = new object[]
                        {
                            new
                            {
                                type = "TextBlock",
                                text = client is null ? $"Vigil365: {a.PolicyName}" : $"Vigil365: {client} — {a.PolicyName}",
                                weight = "Bolder",
                                size = "Medium",
                                color = cardColor
                            },
                            new
                            {
                                type = "FactSet",
                                facts = new[]
                                {
                                    client is null ? null : new { title = "Client", value = client },
                                    new { title = "Severity", value = a.Severity.ToUpperInvariant() },
                                    new { title = "Condition", value = a.Condition },
                                    new { title = "Observed Value", value = a.MetricValue.ToString() },
                                    new { title = "Threshold", value = a.Threshold.ToString() },
                                    new { title = "Category", value = a.Category },
                                    new { title = "Triggered At", value = a.TriggeredAt.ToString("u") }
                                }.Where(f => f is not null)
                            }
                        },
                        actions = AlertLink(a) is { } link
                            ? new object[] { new { type = "Action.OpenUrl", title = "Open in Vigil365", url = link } }
                            : [],
                    }
                }
            }
        };

        await PostJsonAsync(db, "teams", url, JsonSerializer.Serialize(cardPayload), a, ct);
    }

    private async Task SendWebhookAsync(AppDbContext db, string url, string? signingSecret, TriggeredAlert a, CancellationToken ct)
    {
        var payload = JsonSerializer.Serialize(new
        {
            source = "Vigil365",
            id = a.Id,
            policyName = a.PolicyName,
            severity = a.Severity,
            category = a.Category,
            condition = a.Condition,
            metricValue = a.MetricValue,
            threshold = a.Threshold,
            triggeredAt = a.TriggeredAt,
            status = a.Status,
            link = AlertLink(a),
        });
        await PostJsonAsync(db, "webhook", url, payload, a, ct, signingSecret);
    }

    private async Task PostJsonAsync(AppDbContext db, string channel, string url, string json, TriggeredAlert a, CancellationToken ct, string? signingSecret = null)
    {
        var log = new NotificationLog { TriggeredAlertId = a.Id, PolicyName = a.PolicyName, Channel = channel, Target = RedactWebhookUrl(url) };
        try
        {
            var http = httpFactory.CreateClient(WebhookClient);
            http.Timeout = TimeSpan.FromSeconds(15);
            using var content = new StringContent(json, Encoding.UTF8, "application/json");
            AddWebhookSignature(content.Headers, json, signingSecret);
            using var resp = await http.PostAsync(url, content, ct);
            log.Success = resp.IsSuccessStatusCode;
            if (!resp.IsSuccessStatusCode)
                log.Error = TextLimits.Truncate($"{(int)resp.StatusCode} {resp.ReasonPhrase}", 1000);
        }
        catch (Exception ex)
        {
            log.Success = false;
            log.Error = TextLimits.Truncate(ex.Message, 1000);
            logger.LogWarning(ex, "Notification {Channel} failed for policy {Policy}", channel, a.PolicyName);
        }
        db.NotificationLogs.Add(log);
    }

    /// <summary>
    /// A webhook URL as delivery history may show it: scheme, host and port only. The path
    /// and query are the credential (whoever holds them can post to the channel), and
    /// history is readable by Analysts while the URL itself is Admin-only.
    /// </summary>
    internal static string RedactWebhookUrl(string? url)
    {
        if (string.IsNullOrWhiteSpace(url)) return "";
        // Uri.Authority leaves out any user:password@ part.
        return Uri.TryCreate(url, UriKind.Absolute, out var uri) && (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps)
            ? TextLimits.Truncate($"{uri.Scheme}://{uri.Authority}", 120)
            : "[redacted]";
    }

    private static void AddWebhookSignature(HttpContentHeaders headers, string json, string? signingSecret)
    {
        if (string.IsNullOrWhiteSpace(signingSecret)) return;
        var timestamp = DateTimeOffset.UtcNow.ToUnixTimeSeconds().ToString();
        var body = $"{timestamp}.{json}";
        using var hmac = new HMACSHA256(Encoding.UTF8.GetBytes(signingSecret));
        var signature = Convert.ToHexString(hmac.ComputeHash(Encoding.UTF8.GetBytes(body))).ToLowerInvariant();
        headers.Add("X-Vigil365-Timestamp", timestamp);
        headers.Add("X-Vigil365-Signature", $"sha256={signature}");
    }

    private async Task SendEmailAsync(AppDbContext db, NotificationSettings cfg, string? smtpPassword, string to, TriggeredAlert a, CancellationToken ct)
    {
        var log = new NotificationLog { TriggeredAlertId = a.Id, PolicyName = a.PolicyName, Channel = "email", Target = TextLimits.Truncate(to, 120) };
        try
        {
            using var msg = new MailMessage
            {
                From = FromAddress(cfg),
                Subject = $"[Vigil365] {a.Severity.ToUpperInvariant()} — {a.PolicyName}",
                IsBodyHtml = true,
                Body = $"""
                    <div style="font-family:Segoe UI,Arial,sans-serif">
                      <h2 style="color:#{SevColor(a.Severity)};margin:0 0 8px">{WebUtility.HtmlEncode(a.PolicyName)}</h2>
                      <p style="margin:0 0 12px;color:#475569">{WebUtility.HtmlEncode(a.Condition)}</p>
                      <table style="border-collapse:collapse;font-size:14px">
                        <tr><td style="padding:4px 12px 4px 0;color:#64748b">Severity</td><td><b>{a.Severity}</b></td></tr>
                        <tr><td style="padding:4px 12px 4px 0;color:#64748b">Observed</td><td>{a.MetricValue}</td></tr>
                        <tr><td style="padding:4px 12px 4px 0;color:#64748b">Threshold</td><td>{a.Threshold}</td></tr>
                        <tr><td style="padding:4px 12px 4px 0;color:#64748b">Category</td><td>{a.Category}</td></tr>
                        <tr><td style="padding:4px 12px 4px 0;color:#64748b">Triggered</td><td>{a.TriggeredAt:u}</td></tr>
                      </table>
                      {(AlertLink(a) is { } link
                        ? $"""<p style="margin:16px 0 0"><a href="{WebUtility.HtmlEncode(link)}" style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;padding:9px 18px;border-radius:8px;font-weight:600">Open in Vigil365</a></p>"""
                        : "")}
                    </div>
                    """,
            };
            msg.To.Add(to);

            using var client = CreateSmtpClient(cfg, smtpPassword);
            await client.SendMailAsync(msg, ct);
            log.Success = true;
        }
        catch (Exception ex)
        {
            log.Success = false;
            log.Error = TextLimits.Truncate(ex.Message, 1000);
            logger.LogWarning(ex, "Email notification failed for policy {Policy}", a.PolicyName);
        }
        db.NotificationLogs.Add(log);
    }

}
