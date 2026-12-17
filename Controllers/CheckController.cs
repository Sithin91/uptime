using Microsoft.AspNetCore.Mvc;
using TphrcUptime.Models;
using TphrcUptime.Services;

namespace TphrcUptime.Controllers;

[ApiController]
[Route("api/check")]
public sealed class CheckController : ControllerBase
{
    private readonly UptimeProbeService _probeService;

    public CheckController(UptimeProbeService probeService)
    {
        _probeService = probeService;
    }

    [HttpPost]
    public async Task<IActionResult> Post(
        [FromBody] CheckBatchRequest? body,
        CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";

        if (body?.Targets is null)
        {
            return BadRequest(new
            {
                error = "Request body must include a 'targets' array."
            });
        }

        var origin = $"{Request.Scheme}://{Request.Host}";
        var results = await _probeService.CheckBatchAsync(
            body.Targets,
            origin,
            cancellationToken);

        return Ok(new CheckBatchResponse(results));
    }
}
