using System.Diagnostics;
using Microsoft.AspNetCore.Mvc;

namespace TphrcUptime.Controllers;

[ApiController]
[Route("api/health")]
public sealed class HealthController : ControllerBase
{
    private static readonly long StartedAt = Stopwatch.GetTimestamp();

    [HttpGet]
    [HttpHead]
    public IActionResult Get()
    {
        Response.Headers.CacheControl = "no-store";

        if (HttpMethods.IsHead(Request.Method))
        {
            return Ok();
        }

        var uptimeSec = (long)Stopwatch.GetElapsedTime(StartedAt).TotalSeconds;
        return Ok(new
        {
            status = "ok",
            service = "tphrc-uptime-monitor",
            runtime = ".NET 10 (ASP.NET Core MVC)",
            timestamp = DateTimeOffset.UtcNow.ToString("O"),
            uptimeSec
        });
    }
}
