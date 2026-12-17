using System.Text.Json;

namespace TphrcUptime.Models;

public sealed record CheckTargetInput(
    string Id,
    string Url,
    string? Method = "GET",
    JsonElement? ExpectedStatus = null,
    int? TimeoutMs = null,
    int? DegradedThresholdMs = null
);

public sealed record CheckBatchRequest(
    List<CheckTargetInput>? Targets
);

public sealed record CheckTargetResult(
    string Id,
    string CheckedAt,
    string Status,
    int? StatusCode,
    long? LatencyMs,
    string? Error = null
);

public sealed record CheckBatchResponse(
    IReadOnlyList<CheckTargetResult> Results
);
