using BeautyCrm.Api.Infrastructure;
using BeautyCrm.Infrastructure.Integrations.Channels;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace BeautyCrm.Api.Controllers;

/// <summary>
/// Спільний webhook Meta (§36.4, ADR-029 §2.4). ПУБЛІЧНИЙ за дизайном: автентичність - X-Hub-Signature-256 секретом
/// застосунку; до перевірки підпису тіло не розбирається й БД не читається.
/// </summary>
[ApiController]
[AllowAnonymous]
[EnableRateLimiting(WebhookRateLimit.Policy)]
[Route("api/beauty/webhooks/meta")]
public sealed class MetaWebhookController(MetaWebhookService meta) : ControllerBase
{
    private const int MaxBodyBytes = 1_048_576;

    [HttpGet]
    public IActionResult Handshake(
        [FromQuery(Name = "hub.mode")] string? mode = null, [FromQuery(Name = "hub.verify_token")] string? verifyToken = null,
        [FromQuery(Name = "hub.challenge")] string? challenge = null) =>
        meta.VerifyHandshake(mode, verifyToken, challenge)
            ? Content(challenge!, "text/plain")
            : StatusCode(StatusCodes.Status403Forbidden);

    [HttpPost]
    [RequestSizeLimit(MaxBodyBytes)]
    public async Task<IActionResult> Receive(CancellationToken ct)
    {
        using var buffer = new MemoryStream();
        await Request.Body.CopyToAsync(buffer, ct); // сирі байти: підпис рахується саме над ними
        var signature = Request.Headers[MetaWebhookService.SignatureHeader].ToString();
        var result = await meta.HandleAsync(buffer.ToArray(), signature, ct);
        return result.Outcome switch
        {
            MetaWebhookOutcome.Accepted => Ok(new { accepted = result.Accepted }),
            MetaWebhookOutcome.InvalidSignature => Unauthorized(new ApiError("invalid_signature", "Signature verification failed.")),
            MetaWebhookOutcome.BadPayload => BadRequest(new ApiError("bad_payload", "Payload could not be parsed.")),
            MetaWebhookOutcome.Disabled => NotFound(new ApiError("channel_not_found", "Unknown channel.")),
            _ => StatusCode(StatusCodes.Status500InternalServerError, new ApiError("temporary_failure", "Try again later.")),
        };
    }
}
