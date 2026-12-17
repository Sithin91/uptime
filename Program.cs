using System.Diagnostics;
using System.Text.Json;
using TphrcUptime.Models;
using TphrcUptime.Services;

var builder = WebApplication.CreateBuilder(args);

builder.Services.ConfigureHttpJsonOptions(options =>
{
    options.SerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
});

builder.Services.AddHttpClient<UptimeProbeService>()
    .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler
    {
        AllowAutoRedirect = true,
        MaxAutomaticRedirections = 5,
        PooledConnectionLifetime = TimeSpan.FromMinutes(2),
    });

var app = builder.Build();

var startedAt = Stopwatch.GetTimestamp();

app.UseDefaultFiles();
app.UseStaticFiles();

app.MapMethods("/api/health", ["GET", "HEAD"], (HttpContext context) =>
{
    context.Response.Headers.CacheControl = "no-store";

    if (HttpMethods.IsHead(context.Request.Method))
    {
        return Results.Ok();
    }

    var uptimeSec = (long)Stopwatch.GetElapsedTime(startedAt).TotalSeconds;
    return Results.Ok(new
    {
        status = "ok",
        service = "tphrc-uptime-monitor",
        runtime = ".NET 10",
        timestamp = DateTimeOffset.UtcNow.ToString("O"),
        uptimeSec
    });
});

app.MapPost("/api/check", async (
    CheckBatchRequest? body,
    HttpContext context,
    UptimeProbeService probeService,
    CancellationToken cancellationToken) =>
{
    context.Response.Headers.CacheControl = "no-store";

    if (body?.Targets is null)
    {
        return Results.BadRequest(new
        {
            error = "Request body must include a 'targets' array."
        });
    }

    var origin = $"{context.Request.Scheme}://{context.Request.Host}";
    var results = await probeService.CheckBatchAsync(body.Targets, origin, cancellationToken);

    return Results.Ok(new CheckBatchResponse(results));
});

app.MapFallbackToFile("index.html");

app.Run();
