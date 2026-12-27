using System.Net;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using M365SecurityDashboard.Api.Data;
using M365SecurityDashboard.Api.Models;
using M365SecurityDashboard.Api.Services;
using Xunit;

namespace M365SecurityDashboard.Api.Tests;

public class NotificationSenderTests : IDisposable
{
    private readonly AppDbContext _db;
    private readonly SecretProtector _protector;

    public NotificationSenderTests()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase(databaseName: Guid.NewGuid().ToString())
            .Options;
        _db = new AppDbContext(options, TestTenancy.For(TestTenancy.Default));
        _protector = new SecretProtector(new EphemeralDataProtectionProvider(), NullLogger<SecretProtector>.Instance);
    }

    public void Dispose()
    {
        _db.Database.EnsureDeleted();
        _db.Dispose();
    }

    private class MockHttpMessageHandler : HttpMessageHandler
    {
        public HttpStatusCode StatusCodeToReturn { get; set; } = HttpStatusCode.OK;
        public int RequestCount { get; private set; }

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            RequestCount++;
            return Task.FromResult(new HttpResponseMessage(StatusCodeToReturn));
        }
    }

    private class MockHttpClientFactory(HttpMessageHandler handler) : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new HttpClient(handler);
    }

    [Fact]
    public async Task DispatchAsync_SkipWhenAlertSeverityBelowMinSeverity()
    {
        var handler = new MockHttpMessageHandler();
        var factory = new MockHttpClientFactory(handler);
        var sender = new NotificationSender(factory, _protector, NullLogger<NotificationSender>.Instance);

        var cfg = new NotificationSettings { MinSeverity = "high", WebhookEnabled = true, WebhookUrl = "https://example.com/webhook" };
        var alert = new TriggeredAlert { Id = Guid.NewGuid(), PolicyId = Guid.NewGuid(), PolicyName = "Test Policy", Severity = "low", Status = "new", Condition = "c", MetricValue = 1, Threshold = 1, TriggeredAt = DateTimeOffset.UtcNow };

        await sender.DispatchAsync(_db, cfg, alert, CancellationToken.None);

        Assert.Equal(0, handler.RequestCount);
        Assert.Empty(_db.NotificationLogs);
    }

    [Fact]
    public async Task DispatchAsync_WebhookSuccess_LogsSuccessRow()
    {
        var handler = new MockHttpMessageHandler { StatusCodeToReturn = HttpStatusCode.OK };
        var factory = new MockHttpClientFactory(handler);
        var sender = new NotificationSender(factory, _protector, NullLogger<NotificationSender>.Instance);

        var cfg = new NotificationSettings { MinSeverity = "low", WebhookEnabled = true, WebhookUrl = "https://example.com/webhook" };
        var alert = new TriggeredAlert { Id = Guid.NewGuid(), PolicyId = Guid.NewGuid(), PolicyName = "Critical Policy", Severity = "critical", Status = "new", Condition = "c", MetricValue = 10, Threshold = 1, TriggeredAt = DateTimeOffset.UtcNow };

        await sender.DispatchAsync(_db, cfg, alert, CancellationToken.None);
        await _db.SaveChangesAsync();

        Assert.Equal(1, handler.RequestCount);
        var log = Assert.Single(_db.NotificationLogs);
        Assert.True(log.Success);
        Assert.Equal("webhook", log.Channel);
    }

    [Fact]
    public async Task DispatchAsync_WebhookFailure_LogsErrorRow()
    {
        var handler = new MockHttpMessageHandler { StatusCodeToReturn = HttpStatusCode.InternalServerError };
        var factory = new MockHttpClientFactory(handler);
        var sender = new NotificationSender(factory, _protector, NullLogger<NotificationSender>.Instance);

        var cfg = new NotificationSettings { MinSeverity = "low", WebhookEnabled = true, WebhookUrl = "https://example.com/webhook" };
        var alert = new TriggeredAlert { Id = Guid.NewGuid(), PolicyId = Guid.NewGuid(), PolicyName = "Fail Policy", Severity = "high", Status = "new", Condition = "c", MetricValue = 5, Threshold = 1, TriggeredAt = DateTimeOffset.UtcNow };

        await sender.DispatchAsync(_db, cfg, alert, CancellationToken.None);
        await _db.SaveChangesAsync();

        Assert.Equal(1, handler.RequestCount);
        var log = Assert.Single(_db.NotificationLogs);
        Assert.False(log.Success);
        Assert.NotNull(log.Error);
        Assert.Contains("500", log.Error);
    }

    [Fact]
    public async Task DispatchAsync_ClientOnlyRoutingWithNoClientEmail_NeverFallsBackToTheMspFromMailbox()
    {
        var handler = new MockHttpMessageHandler();
        var sender = new NotificationSender(new MockHttpClientFactory(handler), _protector, NullLogger<NotificationSender>.Instance);
        var install = new NotificationSettings
        {
            MinSeverity = "low", EmailEnabled = true, SmtpHost = "127.0.0.1", SmtpPort = 1, SmtpUseSsl = false,
            FromAddress = "alerts@msp.test", DefaultRecipient = "soc@msp.test",
        };
        // The MSP opted out of this client; the client has only a Teams channel.
        var cfg = NotificationRouting.Apply(install, new TenantNotificationRouting { NotifyMsp = false, NotifyClient = true, TeamsWebhookUrl = "https://client.webhook.test/x" });
        var alert = new TriggeredAlert { Id = Guid.NewGuid(), PolicyId = Guid.NewGuid(), PolicyName = "Risky Users", Severity = "high", Status = "new", Condition = "c", MetricValue = 2, Threshold = 1, TriggeredAt = DateTimeOffset.UtcNow };

        await sender.DispatchAsync(_db, cfg, alert, CancellationToken.None);
        await _db.SaveChangesAsync();

        Assert.Empty(_db.NotificationLogs.Where(l => l.Channel == "email"));
    }

    [Fact]
    public async Task SendInviteEmailAsync_SmtpNotConfigured_ReturnsError()
    {
        var handler = new MockHttpMessageHandler();
        var factory = new MockHttpClientFactory(handler);
        var sender = new NotificationSender(factory, _protector, NullLogger<NotificationSender>.Instance);

        var cfg = new NotificationSettings { EmailEnabled = false, SmtpHost = "" };

        var (ok, err) = await sender.SendInviteEmailAsync(cfg, "user@contoso.com", "Analyst", "https://vigil365.local", CancellationToken.None);

        Assert.False(ok);
        Assert.NotNull(err);
        Assert.Contains("not configured", err);
    }

    [Fact]
    public async Task Delivery_history_never_stores_the_secret_part_of_a_webhook_url()
    {
        var sender = new NotificationSender(new MockHttpClientFactory(new MockHttpMessageHandler()), _protector, NullLogger<NotificationSender>.Instance);
        var cfg = new NotificationSettings
        {
            MinSeverity = "low",
            TeamsEnabled = true, TeamsWebhookUrl = "https://hooks.slack.test/services/T0/B0/SECRET",
            WebhookEnabled = true, WebhookUrl = "https://siem.example.test:8443/ingest?token=SECRET",
        };
        var alert = new TriggeredAlert { Id = Guid.NewGuid(), PolicyId = Guid.NewGuid(), PolicyName = "p", Severity = "high", Status = "new", Condition = "c", MetricValue = 1, Threshold = 1, TriggeredAt = DateTimeOffset.UtcNow };

        // Once as instant alerts, once as a digest: each path writes its own rows.
        await sender.DispatchAsync(_db, cfg, alert, CancellationToken.None);
        cfg.TeamsDigest = cfg.WebhookDigest = true;
        await sender.SendDigestRollupAsync(_db, cfg, [alert], CancellationToken.None);
        await _db.SaveChangesAsync();

        var logs = await _db.NotificationLogs.ToListAsync();
        Assert.Equal(4, logs.Count);
        Assert.All(logs, l => Assert.Equal(l.Channel == "teams" ? "https://hooks.slack.test" : "https://siem.example.test:8443", l.Target));
    }

    private sealed class CapturingLoggerProvider : ILoggerProvider, ILogger
    {
        public List<string> Lines { get; } = [];
        public ILogger CreateLogger(string categoryName) => this;
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull { Lines.Add($"{state}"); return null; }
        public bool IsEnabled(LogLevel logLevel) => true;
        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
            => Lines.Add($"{formatter(state, exception)} {exception}");
        public void Dispose() { }
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)] // .NET's default does log the path; if this ever fails, RemoveAllLoggers is no longer needed
    public async Task The_webhook_url_never_reaches_the_server_logs(bool asRegistered)
    {
        var captured = new CapturingLoggerProvider();
        var services = new ServiceCollection();
        services.AddLogging(l => l.SetMinimumLevel(LogLevel.Trace).AddProvider(captured));
        var client = services.AddHttpClient(NotificationSender.WebhookClient)
            .ConfigurePrimaryHttpMessageHandler(() => new MockHttpMessageHandler { StatusCodeToReturn = HttpStatusCode.NotFound });
        if (asRegistered) client.RemoveAllLoggers(); // as in Program.cs
        await using var sp = services.BuildServiceProvider();
        var sender = new NotificationSender(sp.GetRequiredService<IHttpClientFactory>(), _protector, sp.GetRequiredService<ILogger<NotificationSender>>());
        var cfg = new NotificationSettings { MinSeverity = "low", TeamsEnabled = true, TeamsWebhookUrl = "https://hooks.slack.test/services/T0/B0/SECRET" };
        var alert = new TriggeredAlert { Id = Guid.NewGuid(), PolicyId = Guid.NewGuid(), PolicyName = "p", Severity = "high", Status = "new", Condition = "c", MetricValue = 1, Threshold = 1, TriggeredAt = DateTimeOffset.UtcNow };

        await sender.DispatchAsync(_db, cfg, alert, CancellationToken.None);
        await _db.SaveChangesAsync();

        Assert.Contains("404", Assert.Single(_db.NotificationLogs).Error); // the post really went through this client
        Assert.Equal(!asRegistered, captured.Lines.Any(l => l.Contains("SECRET")));
    }

    [Theory]
    [InlineData("https://user:pass@hooks.example.test/a?b=c#d", "https://hooks.example.test")]
    [InlineData("https://hooks.example.test", "https://hooks.example.test")] // already redacted
    [InlineData("not a url SECRET", "[redacted]")]
    [InlineData("[redacted]", "[redacted]")]
    [InlineData(null, "")]
    public void RedactWebhookUrl_keeps_only_scheme_host_and_port(string? url, string expected)
        => Assert.Equal(expected, NotificationSender.RedactWebhookUrl(url));
}
