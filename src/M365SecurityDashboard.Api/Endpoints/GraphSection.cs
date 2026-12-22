using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.Extensions.Options;
using M365SecurityDashboard.Api.Data.Tenancy;
using M365SecurityDashboard.Api.Services;

namespace M365SecurityDashboard.Api.Endpoints;

/// <summary>
/// The shared shape of a Graph-backed dashboard section. "Not configured" and "failed" both return the
/// section's empty shape plus configured/error, so one failing section degrades on its own and never
/// 500s the page. The section body returns its payload without configured/error; they are merged in here.
/// </summary>
internal static class GraphSection
{
    public const string GenericError = "An error occurred. Check server logs for details.";

    /// <summary>
    /// Shown on a card when Graph stopped part-way through one of its lists. Every
    /// section response may carry "notes": plain sentences the page shows on the card.
    /// </summary>
    public const string PartialNote =
        "Microsoft Graph returned only part of this list, so the numbers here may be low. Refresh in a few minutes to try again.";

    /// <param name="empty">The section's payload when there is nothing to show.</param>
    /// <param name="requiredPermission">Named in the error when Graph refuses access; null when the
    /// section's calls need more than one permission and naming one would mislead.</param>
    public static Task<IResult> RunAsync(
        ILogger logger, TenantGraphCredentials creds, IServiceProvider services,
        object empty, string? requiredPermission, Func<GraphApiClient, Task<object>> body, CancellationToken ct) =>
        RunCoreAsync(logger, creds.IsConfiguredAsync, services.GetRequiredService<GraphApiClient>,
            services.GetService<IOptions<JsonOptions>>()?.Value.SerializerOptions ?? new JsonSerializerOptions(JsonSerializerDefaults.Web),
            empty, requiredPermission, body, ct,
            granted => services.GetService<GraphPermissionObservations>()?
                .Record(services.GetService<ITenantContext>()?.Current, requiredPermission!, granted));

    internal static async Task<IResult> RunCoreAsync<TClient>(
        ILogger logger, Func<CancellationToken, Task<bool>> isConfigured, Func<TClient> client, JsonSerializerOptions json,
        object empty, string? requiredPermission, Func<TClient, Task<object>> body, CancellationToken ct,
        Action<bool>? observePermission = null)
    {
        if (!await isConfigured(ct)) return Shape(empty, json, configured: false, error: null);
        try
        {
            var c = client();
            var payload = await body(c);
            var partial = c is GraphApiClient g && g.IncompleteReads.Count > 0;
            if (requiredPermission is not null) observePermission?.Invoke(true);
            return Shape(payload, json, configured: true, error: null, partial);
        }
        // A cancelled request has nobody to answer. An HttpClient timeout is also an
        // OperationCanceledException, but with ct not cancelled, so it still gets the error payload.
        catch (Exception ex) when (!ct.IsCancellationRequested)
        {
            logger.LogError(ex, "Dashboard endpoint error");
            if (requiredPermission is not null && GraphErrorHint.IsMissingPermission(ex.Message)) observePermission?.Invoke(false);
            return Shape(empty, json, configured: true,
                error: GraphErrorHint.DescribeOrNull(ex.Message, requiredPermission) ?? GenericError);
        }
    }

    // Serialised with the app's own options so enums and naming match every other response.
    private static IResult Shape(object payload, JsonSerializerOptions json, bool configured, string? error, bool partial = false)
    {
        var o = JsonSerializer.SerializeToNode(payload, payload.GetType(), json) as JsonObject ?? new JsonObject();
        o["configured"] = configured;
        if (error is not null) o["error"] = error;
        if (partial)
        {
            // Added to any notes the section wrote itself, so the page has one list to show.
            o["partial"] = true;
            if (o["notes"] is not JsonArray notes) o["notes"] = notes = new JsonArray();
            notes.Add(PartialNote);
        }
        return Results.Ok(o);
    }
}
