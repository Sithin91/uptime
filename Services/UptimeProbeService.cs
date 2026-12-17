using System.Diagnostics;
using System.Net;
using System.Text.Json;
using TphrcUptime.Models;

namespace TphrcUptime.Services;

public sealed class UptimeProbeService
{
    public const int MaxTargetsPerBatch = 25;
    private const int DefaultTimeoutMs = 8000;
    private const int MinTimeoutMs = 1000;
    private const int MaxTimeoutMs = 20000;
    private const int DefaultDegradedThresholdMs = 1500;

    private readonly HttpClient _httpClient;

    public UptimeProbeService(HttpClient httpClient)
    {
        _httpClient = httpClient;
        _httpClient.DefaultRequestHeaders.UserAgent.ParseAdd("TphrcUptime-Monitor/1.0");
    }

    public async Task<IReadOnlyList<CheckTargetResult>> CheckBatchAsync(
        IEnumerable<CheckTargetInput> targets,
        string origin,
        CancellationToken requestCancellationToken)
    {
        var batch = targets
            .Where(t => !string.IsNullOrWhiteSpace(t.Id) && !string.IsNullOrWhiteSpace(t.Url))
            .Take(MaxTargetsPerBatch)
            .ToArray();

        var tasks = batch.Select(target =>
            PingTargetAsync(target, origin, requestCancellationToken));

        return await Task.WhenAll(tasks);
    }

    private async Task<CheckTargetResult> PingTargetAsync(
        CheckTargetInput target,
        string origin,
        CancellationToken requestCancellationToken)
    {
        var checkedAt = DateTimeOffset.UtcNow.ToString("O");
        var resolvedUrl = ResolveTargetUrl(target.Url, origin);

        if (!Uri.TryCreate(resolvedUrl, UriKind.Absolute, out var uri) ||
            (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
        {
            return new CheckTargetResult(
                Id: target.Id,
                CheckedAt: checkedAt,
                Status: "down",
                StatusCode: null,
                LatencyMs: null,
                Error: "Invalid URL (must be http://, https://, or relative /path)"
            );
        }

        if (IsBlockedMetadataTarget(uri))
        {
            return new CheckTargetResult(
                Id: target.Id,
                CheckedAt: checkedAt,
                Status: "down",
                StatusCode: null,
                LatencyMs: null,
                Error: "Blocked cloud metadata endpoint"
            );
        }

        var method = string.Equals(target.Method, "HEAD", StringComparison.OrdinalIgnoreCase)
            ? HttpMethod.Head
            : HttpMethod.Get;

        var timeoutMs = ClampTimeout(target.TimeoutMs);
        var degradedThresholdMs = target.DegradedThresholdMs is >= 100
            ? target.DegradedThresholdMs.Value
            : DefaultDegradedThresholdMs;

        var expectedCode = ParseExpectedStatus(target.ExpectedStatus);

        using var timeoutCts = new CancellationTokenSource(TimeSpan.FromMilliseconds(timeoutMs));
        using var linkedCts = CancellationTokenSource.CreateLinkedTokenSource(
            timeoutCts.Token,
            requestCancellationToken);

        var stopwatch = Stopwatch.StartNew();

        try
        {
            using var request = new HttpRequestMessage(method, uri);
            request.Headers.TryAddWithoutValidation("Accept", "*/*");

            using var response = await _httpClient.SendAsync(
                request,
                HttpCompletionOption.ResponseHeadersRead,
                linkedCts.Token);

            stopwatch.Stop();
            var latencyMs = Math.Max(1L, stopwatch.ElapsedMilliseconds);
            var statusCode = (int)response.StatusCode;

            var (status, error) = EvaluateResponse(
                statusCode,
                latencyMs,
                expectedCode,
                degradedThresholdMs);

            return new CheckTargetResult(
                Id: target.Id,
                CheckedAt: checkedAt,
                Status: status,
                StatusCode: statusCode,
                LatencyMs: latencyMs,
                Error: error
            );
        }
        catch (OperationCanceledException) when (timeoutCts.IsCancellationRequested && !requestCancellationToken.IsCancellationRequested)
        {
            stopwatch.Stop();
            return new CheckTargetResult(
                Id: target.Id,
                CheckedAt: checkedAt,
                Status: "down",
                StatusCode: null,
                LatencyMs: Math.Max(1L, stopwatch.ElapsedMilliseconds),
                Error: $"Timed out after {timeoutMs}ms"
            );
        }
        catch (HttpRequestException ex)
        {
            stopwatch.Stop();
            var message = ex.StatusCode is not null
                ? $"HTTP {(int)ex.StatusCode}: {ex.Message}"
                : ex.InnerException?.Message ?? ex.Message;

            return new CheckTargetResult(
                Id: target.Id,
                CheckedAt: checkedAt,
                Status: "down",
                StatusCode: ex.StatusCode is not null ? (int)ex.StatusCode : null,
                LatencyMs: Math.Max(1L, stopwatch.ElapsedMilliseconds),
                Error: message
            );
        }
        catch (Exception ex)
        {
            stopwatch.Stop();
            return new CheckTargetResult(
                Id: target.Id,
                CheckedAt: checkedAt,
                Status: "down",
                StatusCode: null,
                LatencyMs: Math.Max(1L, stopwatch.ElapsedMilliseconds),
                Error: ex.Message
            );
        }
    }

    private static bool IsBlockedMetadataTarget(Uri uri)
    {
        var host = uri.DnsSafeHost;
        if (string.Equals(host, "metadata.google.internal", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(host, "metadata.azure.com", StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        if (IPAddress.TryParse(host, out var ip))
        {
            var bytes = ip.GetAddressBytes();
            // Block 169.254.0.0/16 link-local / Azure IMDS (169.254.169.254)
            if (bytes.Length == 4 && bytes[0] == 169 && bytes[1] == 254)
            {
                return true;
            }
        }

        return false;
    }

    private static string ResolveTargetUrl(string rawUrl, string origin)
    {
        var trimmed = rawUrl.Trim();
        if (trimmed.StartsWith('/') && Uri.TryCreate(origin, UriKind.Absolute, out var baseUri))
        {
            return new Uri(baseUri, trimmed).ToString();
        }
        return trimmed;
    }

    private static int ClampTimeout(int? value)
    {
        if (value is null) return DefaultTimeoutMs;
        return Math.Clamp(value.Value, MinTimeoutMs, MaxTimeoutMs);
    }

    private static int? ParseExpectedStatus(JsonElement? expected)
    {
        if (expected is null) return null;

        if (expected.Value.ValueKind == JsonValueKind.Number &&
            expected.Value.TryGetInt32(out var code) &&
            code is >= 100 and <= 599)
        {
            return code;
        }

        if (expected.Value.ValueKind == JsonValueKind.String)
        {
            var str = expected.Value.GetString();
            if (int.TryParse(str, out var parsed) && parsed is >= 100 and <= 599)
            {
                return parsed;
            }
        }

        return null; // Default: "2xx"
    }

    private static (string Status, string? Error) EvaluateResponse(
        int statusCode,
        long latencyMs,
        int? exactExpectedCode,
        int degradedThresholdMs)
    {
        var matches = exactExpectedCode.HasValue
            ? statusCode == exactExpectedCode.Value
            : statusCode is >= 200 and < 300;

        if (!matches)
        {
            var expectedLabel = exactExpectedCode.HasValue
                ? exactExpectedCode.Value.ToString()
                : "2xx";

            return ("down", $"Expected HTTP {expectedLabel}, got {statusCode}");
        }

        if (latencyMs > degradedThresholdMs)
        {
            return ("degraded", $"Slow response ({latencyMs}ms > {degradedThresholdMs}ms threshold)");
        }

        return ("up", null);
    }
}
