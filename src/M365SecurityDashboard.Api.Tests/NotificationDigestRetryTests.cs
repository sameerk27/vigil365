using System.Net;
using M365SecurityDashboard.Api.Data;
using M365SecurityDashboard.Api.Models;
using M365SecurityDashboard.Api.Services;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace M365SecurityDashboard.Api.Tests;

/// <summary>A digest nobody received is still owed: its alerts must be in the one that gets through.</summary>
public sealed class NotificationDigestRetryTests
{
    private static readonly DateTimeOffset Eight = new(2026, 7, 17, 8, 5, 0, TimeSpan.Zero);

    private sealed class Webhook : HttpMessageHandler, IHttpClientFactory
    {
        public HttpStatusCode Answer = HttpStatusCode.OK;
        public List<string> Bodies { get; } = [];
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Bodies.Add(await request.Content!.ReadAsStringAsync(ct));
            return new HttpResponseMessage(Answer);
        }
        public HttpClient CreateClient(string name) => new(this, disposeHandler: false);
    }

    private static readonly SecretProtector Protector = new(new EphemeralDataProtectionProvider(), NullLogger<SecretProtector>.Instance);

    private static NotificationDigestWorker Worker() =>
        new(new ServiceCollection().BuildServiceProvider(), NullLogger<NotificationDigestWorker>.Instance);

    private static async Task<AppDbContext> SeededAsync(DateTimeOffset? lastDigest, bool webhookOn = true)
    {
        var db = TestAppDbContextFactory.Create();
        db.NotificationSettings.Add(new NotificationSettings
        {
            MinSeverity = "low", WebhookEnabled = webhookOn, WebhookUrl = "https://hook.test/x", WebhookDigest = true, DigestHourUtc = 8,
        });
        db.TenantNotificationRoutings.Add(new TenantNotificationRouting { LastDigestAt = lastDigest });
        db.TriggeredAlerts.Add(new TriggeredAlert { Id = Guid.NewGuid(), PolicyId = Guid.NewGuid(), PolicyName = "Risky users", Severity = "high", Status = "new", TriggeredAt = Eight.AddHours(-3) });
        await db.SaveChangesAsync();
        return db;
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)] // the very first digest
    public async Task A_failed_digest_is_retried_the_same_day_with_the_same_alerts_then_sent_once(bool sentBefore)
    {
        await using var db = await SeededAsync(sentBefore ? Eight.AddDays(-1) : null);
        var hook = new Webhook { Answer = HttpStatusCode.InternalServerError };
        var sender = new NotificationSender(hook, Protector, NullLogger<NotificationSender>.Instance);

        await Worker().TickAsync(db, sender, Eight, CancellationToken.None);
        hook.Answer = HttpStatusCode.OK;
        await Worker().TickAsync(db, sender, Eight.AddHours(1), CancellationToken.None);
        await Worker().TickAsync(db, sender, Eight.AddHours(2), CancellationToken.None);

        Assert.Equal(2, hook.Bodies.Count); // failed, delivered, then nothing more today
        Assert.Contains("Risky users", hook.Bodies[1]);
        Assert.Equal(Eight.AddHours(1), (await db.TenantNotificationRoutings.SingleAsync()).LastDigestAt);
    }

    [Fact]
    public async Task A_digest_still_failing_at_midnight_is_covered_by_the_next_days()
    {
        await using var db = await SeededAsync(null);
        var hook = new Webhook { Answer = HttpStatusCode.InternalServerError };
        var sender = new NotificationSender(hook, Protector, NullLogger<NotificationSender>.Instance);

        await Worker().TickAsync(db, sender, Eight, CancellationToken.None);
        hook.Answer = HttpStatusCode.OK;
        await Worker().TickAsync(db, sender, Eight.AddDays(1), CancellationToken.None);

        Assert.Contains("Risky users", hook.Bodies[1]);
    }

    [Fact]
    public async Task With_no_channel_to_send_on_the_digest_is_not_retried_or_saved_up()
    {
        await using var db = await SeededAsync(Eight.AddDays(-1), webhookOn: false);
        var hook = new Webhook();

        await Worker().TickAsync(db, new NotificationSender(hook, Protector, NullLogger<NotificationSender>.Instance), Eight, CancellationToken.None);

        Assert.Empty(hook.Bodies);
        Assert.Equal(Eight, (await db.TenantNotificationRoutings.SingleAsync()).LastDigestAt);
    }

    [Fact]
    public async Task An_MSP_digest_that_fails_to_send_stays_due()
    {
        await using var db = TestAppDbContextFactory.Create();
        db.ClientTenants.AddRange(new ClientTenant { Id = Guid.NewGuid(), Name = "A", IsActive = true }, new ClientTenant { Id = Guid.NewGuid(), Name = "B", IsActive = true });
        // Nothing listens on port 1, so the send fails at once.
        db.NotificationSettings.Add(new NotificationSettings
        {
            MspDigestEnabled = true, MspDigestHourUtc = 8, LastMspDigestAt = Eight.AddDays(-1),
            EmailEnabled = true, SmtpHost = "127.0.0.1", SmtpPort = 1, SmtpUseSsl = false, FromAddress = "a@msp.test", DefaultRecipient = "soc@msp.test",
        });
        await db.SaveChangesAsync();
        var creds = new TenantGraphCredentials(db, TestTenancy.For(TestTenancy.Default), Options.Create(new GraphOptions()), Protector, Options.Create(new EditionOptions()));

        await Worker().MspTickAsync(db, new NotificationSender(new Webhook(), Protector, NullLogger<NotificationSender>.Instance),
            new TenantRollupService(db, creds), new ConfigurationBuilder().Build(), Eight, CancellationToken.None);

        var install = await db.NotificationSettings.AsNoTracking().SingleAsync();
        Assert.Equal(Eight.AddDays(-1), install.LastMspDigestAt);
        Assert.True(TenantRollupService.IsMspDigestDue(install, Eight.AddHours(1)));
    }
}
