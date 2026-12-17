(() => {
  "use strict";

  const MONITORS_KEY = "tphrcuptime.monitors.v1";
  const AUTOPOLL_KEY = "tphrcuptime.autopoll.v1";
  const MAX_HISTORY = 45;

  const NAV_TITLES = {
    overview: "Overview",
    services: "Services",
    incidents: "Incidents",
    alerts: "Alerts",
    "status-pages": "Status pages",
    reports: "Reports",
    settings: "Settings",
  };

  const WINDOW_CONFIG = {
    "15m": { label: "15m", durationMs: 15 * 60 * 1000, bucketCount: 18 },
    "1h": { label: "1h", durationMs: 60 * 60 * 1000, bucketCount: 24 },
    "6h": { label: "6h", durationMs: 6 * 60 * 60 * 1000, bucketCount: 24 },
    "24h": { label: "24h", durationMs: 24 * 60 * 60 * 1000, bucketCount: 24 },
  };

  const state = {
    monitors: [],
    autoPoll: true,
    activeNav: "overview",
    chartWindow: "1h",
    statusFilter: "all",
    searchQuery: "",
    checkingIds: new Set(),
    expandedIds: new Set(),
    inFlightIds: new Set(),
    editingId: null,
    lastUpdatedAt: Date.now(),
    nowMs: Date.now(),
  };

  // DOM References
  const viewRoot = document.getElementById("view-root");
  const breadcrumbEl = document.getElementById("breadcrumb-current");
  const navServicesCount = document.getElementById("nav-services-count");
  const navIncidentsCount = document.getElementById("nav-incidents-count");
  const searchInput = document.getElementById("global-search");
  const autoPollBtn = document.getElementById("auto-poll-btn");
  const autoPollLabel = document.getElementById("auto-poll-label");
  const checkAllBtn = document.getElementById("check-all-btn");
  const addServiceBtn = document.getElementById("add-service-btn");
  const bannerEl = document.getElementById("banner");
  const bannerTextEl = document.getElementById("banner-text");
  const bannerDismissBtn = document.getElementById("banner-dismiss");
  const importFileInput = document.getElementById("import-file-input");

  const sidebar = document.getElementById("sidebar");
  const mobileBackdrop = document.getElementById("mobile-backdrop");
  const mobileMenuBtn = document.getElementById("mobile-menu-btn");

  // Modal References
  const modal = document.getElementById("monitor-modal");
  const modalTitle = document.getElementById("modal-title");
  const modalSubmitBtn = document.getElementById("modal-submit-btn");
  const modalCloseBtn = document.getElementById("modal-close-btn");
  const modalCancelBtn = document.getElementById("modal-cancel-btn");
  const presetRow = document.getElementById("preset-row");
  const monitorForm = document.getElementById("monitor-form");
  const fieldUrl = document.getElementById("field-url");
  const fieldName = document.getElementById("field-name");
  const fieldMethod = document.getElementById("field-method");
  const fieldInterval = document.getElementById("field-interval");
  const fieldExpectedMode = document.getElementById("field-expected-mode");
  const fieldExpectedCode = document.getElementById("field-expected-code");
  const fieldDegraded = document.getElementById("field-degraded");
  const fieldTimeout = document.getElementById("field-timeout");
  const modalError = document.getElementById("modal-error");

  function createId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return "mon_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function normalizeUrl(raw) {
    const trimmed = String(raw || "").trim();
    if (!trimmed) return "";
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    if (trimmed.startsWith("/")) return trimmed;
    return "https://" + trimmed;
  }

  function isValidTargetUrl(value) {
    if (value.startsWith("/")) return true;
    try {
      const parsed = new URL(value);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  }

  function deriveMonitorName(url) {
    if (url.startsWith("/")) return url;
    try {
      const parsed = new URL(url);
      const path = parsed.pathname === "/" ? "" : parsed.pathname;
      return parsed.host + path;
    } catch {
      return url;
    }
  }

  function createDefaultMonitors() {
    const now = new Date().toISOString();
    return [
      {
        id: "default-local-health",
        name: "Local App Health",
        url: "/api/health",
        method: "GET",
        expectedStatus: "2xx",
        intervalSec: 15,
        timeoutMs: 5000,
        degradedThresholdMs: 500,
        paused: false,
        createdAt: now,
        history: [],
      },
      {
        id: "default-github-zen",
        name: "GitHub API",
        url: "https://api.github.com/zen",
        method: "GET",
        expectedStatus: 200,
        intervalSec: 30,
        timeoutMs: 8000,
        degradedThresholdMs: 1500,
        paused: false,
        createdAt: now,
        history: [],
      },
      {
        id: "default-cloudflare",
        name: "Cloudflare Edge",
        url: "https://www.cloudflare.com/cdn-cgi/trace",
        method: "GET",
        expectedStatus: 200,
        intervalSec: 30,
        timeoutMs: 8000,
        degradedThresholdMs: 1500,
        paused: false,
        createdAt: now,
        history: [],
      },
      {
        id: "default-example",
        name: "Example.com",
        url: "https://example.com",
        method: "HEAD",
        expectedStatus: "2xx",
        intervalSec: 60,
        timeoutMs: 8000,
        degradedThresholdMs: 1500,
        paused: false,
        createdAt: now,
        history: [],
      },
    ];
  }

  function sanitizeMonitor(raw) {
    if (!raw || typeof raw !== "object" || typeof raw.url !== "string" || !raw.url.trim()) {
      return null;
    }
    const method = raw.method === "HEAD" ? "HEAD" : "GET";
    const expectedStatus =
      raw.expectedStatus === "2xx" ||
      (typeof raw.expectedStatus === "number" && raw.expectedStatus >= 100 && raw.expectedStatus <= 599)
        ? raw.expectedStatus
        : "2xx";

    const history = Array.isArray(raw.history)
      ? raw.history
          .filter(
            (h) =>
              h &&
              typeof h.checkedAt === "string" &&
              (h.status === "up" || h.status === "degraded" || h.status === "down")
          )
          .slice(0, MAX_HISTORY)
          .map((h) => ({
            id: typeof h.id === "string" ? h.id : createId(),
            checkedAt: h.checkedAt,
            status: h.status,
            statusCode: typeof h.statusCode === "number" ? h.statusCode : null,
            latencyMs: typeof h.latencyMs === "number" ? h.latencyMs : null,
            error: typeof h.error === "string" ? h.error : undefined,
          }))
      : [];

    return {
      id: typeof raw.id === "string" && raw.id ? raw.id : createId(),
      name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : raw.url.trim(),
      url: normalizeUrl(raw.url),
      method,
      expectedStatus,
      intervalSec: typeof raw.intervalSec === "number" && raw.intervalSec >= 5 ? Math.round(raw.intervalSec) : 30,
      timeoutMs: typeof raw.timeoutMs === "number" && raw.timeoutMs >= 1000 ? Math.round(raw.timeoutMs) : 8000,
      degradedThresholdMs:
        typeof raw.degradedThresholdMs === "number" && raw.degradedThresholdMs >= 100
          ? Math.round(raw.degradedThresholdMs)
          : 1500,
      paused: Boolean(raw.paused),
      createdAt: typeof raw.createdAt === "string" ? raw.createdAt : new Date().toISOString(),
      history,
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(MONITORS_KEY);
      if (!raw) {
        state.monitors = createDefaultMonitors();
        saveMonitors();
      } else {
        const parsed = JSON.parse(raw);
        state.monitors = Array.isArray(parsed)
          ? parsed.map(sanitizeMonitor).filter(Boolean)
          : createDefaultMonitors();
      }
    } catch {
      state.monitors = createDefaultMonitors();
    }

    try {
      const rawPoll = localStorage.getItem(AUTOPOLL_KEY);
      state.autoPoll = rawPoll === null ? true : rawPoll === "true";
    } catch {
      state.autoPoll = true;
    }
  }

  function saveMonitors() {
    try {
      localStorage.setItem(MONITORS_KEY, JSON.stringify(state.monitors));
    } catch {
      // Ignore storage errors
    }
  }

  function saveAutoPoll() {
    try {
      localStorage.setItem(AUTOPOLL_KEY, String(state.autoPoll));
    } catch {
      // Ignore storage errors
    }
  }

  function showBanner(text, tone = "info") {
    bannerTextEl.textContent = text;
    bannerEl.classList.remove("hidden", "error");
    if (tone === "error") bannerEl.classList.add("error");
  }

  function hideBanner() {
    bannerEl.classList.add("hidden");
  }

  function getLatestCheck(monitor) {
    return monitor.history.length > 0 ? monitor.history[0] : null;
  }

  function getUptimePercent(history) {
    if (!history.length) return null;
    const healthy = history.filter((h) => h.status !== "down").length;
    return Number(((healthy / history.length) * 100).toFixed(2));
  }

  function getAverageLatency(history) {
    const samples = history.map((h) => h.latencyMs).filter((v) => typeof v === "number");
    if (!samples.length) return null;
    return Math.round(samples.reduce((a, b) => a + b, 0) / samples.length);
  }

  function getPercentile(samples, p) {
    if (!samples.length) return null;
    const sorted = [...samples].sort((a, b) => a - b);
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
    return Math.round(sorted[idx]);
  }

  function formatRelativeTime(iso, nowMs) {
    const diffSec = Math.max(0, Math.floor((nowMs - new Date(iso).getTime()) / 1000));
    if (diffSec < 5) return "just now";
    if (diffSec < 60) return diffSec + "s ago";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return diffMin + "m ago";
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return diffHr + "h ago";
    return Math.floor(diffHr / 24) + "d ago";
  }

  function formatTime(iso) {
    return new Date(iso).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  }

  function formatShortTime(iso) {
    return new Date(iso).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function computeStats() {
    let upCount = 0;
    let degradedCount = 0;
    let downCount = 0;
    let pausedCount = 0;
    let totalChecks = 0;
    let healthyChecks = 0;
    let errorChecks = 0;
    const allLatencies = [];

    for (const m of state.monitors) {
      for (const h of m.history) {
        totalChecks++;
        if (h.status !== "down") healthyChecks++;
        else errorChecks++;
        if (typeof h.latencyMs === "number") allLatencies.push(h.latencyMs);
      }

      if (m.paused) {
        pausedCount++;
        continue;
      }
      const latest = getLatestCheck(m);
      if (!latest) continue;
      if (latest.status === "up") upCount++;
      else if (latest.status === "degraded") degradedCount++;
      else downCount++;
    }

    const chronological = state.monitors
      .flatMap((m) => m.history)
      .sort((a, b) => new Date(a.checkedAt).getTime() - new Date(b.checkedAt).getTime())
      .slice(-24);

    return {
      total: state.monitors.length,
      active: state.monitors.length - pausedCount,
      upCount,
      degradedCount,
      downCount,
      pausedCount,
      totalChecks,
      globalUptime: totalChecks > 0 ? Number(((healthyChecks / totalChecks) * 100).toFixed(3)) : null,
      errorRate: totalChecks > 0 ? Number(((errorChecks / totalChecks) * 100).toFixed(2)) : null,
      p95Latency: getPercentile(allLatencies, 95),
      avgLatency:
        allLatencies.length > 0
          ? Math.round(allLatencies.reduce((a, b) => a + b, 0) / allLatencies.length)
          : null,
      uptimeSeries: chronological.map((c) => (c.status === "up" ? 100 : c.status === "degraded" ? 96 : 60)),
      latencySeries: chronological.map((c) => c.latencyMs).filter((v) => typeof v === "number"),
      errorSeries: chronological.map((c) => (c.status === "down" ? 1 : 0)),
    };
  }

  function getIncidents() {
    const list = [];
    for (const m of state.monitors) {
      for (const h of m.history) {
        if (h.status === "down" || h.status === "degraded") {
          list.push({
            id: m.id + "-" + h.id,
            monitorId: m.id,
            monitorName: m.name,
            url: m.url,
            record: h,
          });
        }
      }
    }
    return list.sort((a, b) => new Date(b.record.checkedAt).getTime() - new Date(a.record.checkedAt).getTime());
  }

  async function runChecks(targets) {
    const eligible = targets.filter((m) => !state.inFlightIds.has(m.id));
    if (!eligible.length) return;

    for (const t of eligible) {
      state.inFlightIds.add(t.id);
      state.checkingIds.add(t.id);
    }
    updateTopControls();
    render();

    try {
      const response = await fetch("/api/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targets: eligible.map((m) => ({
            id: m.id,
            url: m.url,
            method: m.method,
            expectedStatus: m.expectedStatus,
            timeoutMs: m.timeoutMs,
            degradedThresholdMs: m.degradedThresholdMs,
          })),
        }),
      });

      if (!response.ok) {
        throw new Error("Check endpoint returned HTTP " + response.status);
      }

      const payload = await response.json();
      const map = new Map();
      for (const res of payload.results || []) {
        map.set(res.id, res);
      }

      state.monitors = state.monitors.map((m) => {
        const res = map.get(m.id);
        if (!res) return m;
        const record = {
          id: createId(),
          checkedAt: res.checkedAt,
          status: res.status,
          statusCode: res.statusCode,
          latencyMs: res.latencyMs,
          error: res.error || undefined,
        };
        return {
          ...m,
          history: [record, ...m.history].slice(0, MAX_HISTORY),
        };
      });

      state.lastUpdatedAt = Date.now();
      saveMonitors();
    } catch (err) {
      showBanner("Failed to execute checks: " + (err && err.message ? err.message : "Unknown error"), "error");
    } finally {
      for (const t of eligible) {
        state.inFlightIds.delete(t.id);
        state.checkingIds.delete(t.id);
      }
      updateTopControls();
      render();
    }
  }

  function renderSparkSvg(series, lineColor, gradId) {
    const w = 260;
    const h = 44;
    const values = series.length >= 2 ? series : [1, 1];
    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = Math.max(1e-6, max - min);

    const pts = values.map((v, idx) => {
      const x = (idx / (values.length - 1)) * w;
      const y = max === min ? h * 0.55 : 6 + (h - 12) - ((v - min) / range) * (h - 12);
      return { x: x.toFixed(1), y: y.toFixed(1) };
    });

    const line = pts.map((p, i) => (i === 0 ? "M" : "L") + " " + p.x + " " + p.y).join(" ");
    const area = line + " L " + w + " " + h + " L 0 " + h + " Z";

    return `
      <svg viewBox="0 0 ${w} ${h}" class="kpi-spark" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${lineColor}" stop-opacity="0.18" />
            <stop offset="100%" stop-color="${lineColor}" stop-opacity="0" />
          </linearGradient>
        </defs>
        <path d="${area}" fill="url(#${gradId})" />
        <path d="${line}" fill="none" stroke="${lineColor}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    `;
  }

  function buildChartBuckets() {
    const cfg = WINDOW_CONFIG[state.chartWindow] || WINDOW_CONFIG["1h"];
    const startMs = state.nowMs - cfg.durationMs;
    const bucketSize = cfg.durationMs / cfg.bucketCount;

    const allChecks = state.monitors.flatMap((m) =>
      m.history.map((h) => ({ ts: new Date(h.checkedAt).getTime(), latencyMs: h.latencyMs }))
    );

    const bucketSamples = Array.from({ length: cfg.bucketCount }, () => []);
    for (const c of allChecks) {
      if (c.ts < startMs || c.ts > state.nowMs) continue;
      const idx = Math.min(cfg.bucketCount - 1, Math.max(0, Math.floor((c.ts - startMs) / bucketSize)));
      if (typeof c.latencyMs === "number") bucketSamples[idx].push(c.latencyMs);
    }

    const populated = bucketSamples.filter((b) => b.length > 0).length;
    if (populated < 2) {
      const recent = allChecks.sort((a, b) => a.ts - b.ts).slice(-cfg.bucketCount);
      if (recent.length >= 2) {
        return recent.map((item) => ({
          label: formatShortTime(new Date(item.ts).toISOString()),
          avgLatency: item.latencyMs ?? 0,
          p95Latency: Math.round((item.latencyMs ?? 0) * 1.25),
          checksCount: 1,
        }));
      }
    }

    let lastAvg = 0;
    let lastP95 = 0;
    return bucketSamples.map((samples, idx) => {
      const bucketEnd = startMs + (idx + 1) * bucketSize;
      const label = idx === cfg.bucketCount - 1 ? "Now" : formatShortTime(new Date(bucketEnd).toISOString());
      if (!samples.length) {
        return { label, avgLatency: lastAvg, p95Latency: lastP95, checksCount: 0 };
      }
      const avg = Math.round(samples.reduce((a, b) => a + b, 0) / samples.length);
      const p95 = getPercentile(samples, 95) ?? avg;
      lastAvg = avg;
      lastP95 = p95;
      return { label, avgLatency: avg, p95Latency: p95, checksCount: samples.length };
    });
  }

  function renderChartCard() {
    const buckets = buildChartBuckets();
    const svgW = 680;
    const svgH = 210;
    const padLeft = 40;
    const padRight = 14;
    const padTop = 16;
    const padBottom = 28;
    const plotW = svgW - padLeft - padRight;
    const plotH = svgH - padTop - padBottom;

    const maxY = Math.max(100, ...buckets.map((b) => Math.max(b.avgLatency, b.p95Latency)));
    const roundedMax = Math.ceil(maxY / 50) * 50;

    const coords = buckets.map((b, idx) => {
      const x = buckets.length <= 1 ? padLeft + plotW / 2 : padLeft + (idx / (buckets.length - 1)) * plotW;
      const avgY = padTop + plotH - (b.avgLatency / roundedMax) * plotH;
      const p95Y = padTop + plotH - (b.p95Latency / roundedMax) * plotH;
      return { x: Number(x.toFixed(1)), avgY: Number(avgY.toFixed(1)), p95Y: Number(p95Y.toFixed(1)) };
    });

    const avgPath = coords.map((p, i) => (i === 0 ? "M" : "L") + " " + p.x + " " + p.avgY).join(" ");
    const avgArea = coords.length
      ? `${avgPath} L ${coords[coords.length - 1].x} ${padTop + plotH} L ${coords[0].x} ${padTop + plotH} Z`
      : "";
    const p95Path = coords.map((p, i) => (i === 0 ? "M" : "L") + " " + p.x + " " + p.p95Y).join(" ");

    const yTicks = [0, 0.25, 0.5, 0.75, 1]
      .map((r) => {
        const y = padTop + plotH - r * plotH;
        const val = Math.round(roundedMax * r);
        return `
          <line x1="${padLeft}" y1="${y}" x2="${svgW - padRight}" y2="${y}" stroke="#edf1ef" stroke-width="1" />
          <text x="${padLeft - 8}" y="${y + 3}" text-anchor="end" fill="#88938e" font-family="ui-monospace, monospace" font-size="10">${val}</text>
        `;
      })
      .join("");

    const step = Math.max(1, Math.floor(buckets.length / 5));
    const xLabels = buckets
      .map((b, idx) => {
        if (idx !== 0 && idx !== buckets.length - 1 && idx % step !== 0) return "";
        return `<text x="${coords[idx].x}" y="${svgH - 6}" text-anchor="middle" fill="#88938e" font-family="ui-monospace, monospace" font-size="10">${escapeHtml(b.label)}</text>`;
      })
      .join("");

    const colW = plotW / Math.max(1, coords.length);
    const hitCols = coords
      .map((p, idx) => {
        const b = buckets[idx];
        return `<rect class="chart-hit" data-idx="${idx}" data-label="${escapeHtml(b.label)}" data-avg="${b.avgLatency}" data-p95="${b.p95Latency}" data-count="${b.checksCount}" data-x="${p.x}" data-avgy="${p.avgY}" data-p95y="${p.p95Y}" x="${p.x - colW / 2}" y="${padTop}" width="${colW}" height="${plotH}" fill="transparent" />`;
      })
      .join("");

    return `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Checks &amp; latency</h2>
            <p class="card-sub">All active services · response time in milliseconds</p>
          </div>
          <div class="chart-controls">
            <div class="legend">
              <span class="legend-item"><span class="legend-line-solid"></span>Avg latency</span>
              <span class="legend-item"><span class="legend-line-dashed"></span>p95 latency</span>
            </div>
            <div class="segmented" data-chart-windows>
              ${["15m", "1h", "6h", "24h"]
                .map(
                  (k) =>
                    `<button type="button" data-window="${k}" class="${state.chartWindow === k ? "active" : ""}">${k}</button>`
                )
                .join("")}
            </div>
          </div>
        </div>

        <div class="chart-container" id="chart-container">
          <svg viewBox="0 0 ${svgW} ${svgH}" class="chart-svg" id="latency-chart-svg">
            <defs>
              <linearGradient id="chartGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#10915c" stop-opacity="0.12" />
                <stop offset="100%" stop-color="#10915c" stop-opacity="0" />
              </linearGradient>
            </defs>
            ${yTicks}
            <line id="chart-guide" x1="0" y1="${padTop}" x2="0" y2="${padTop + plotH}" stroke="#cbd5d0" stroke-width="1" class="hidden" />
            ${avgArea ? `<path d="${avgArea}" fill="url(#chartGrad)" />` : ""}
            ${p95Path ? `<path d="${p95Path}" fill="none" stroke="#3b4440" stroke-width="1.5" stroke-dasharray="3.5 3.5" stroke-linecap="round" />` : ""}
            ${avgPath ? `<path d="${avgPath}" fill="none" stroke="#10915c" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />` : ""}
            <circle id="chart-dot-avg" cx="0" cy="0" r="4.5" fill="#fff" stroke="#10915c" stroke-width="2.5" class="hidden" />
            <circle id="chart-dot-p95" cx="0" cy="0" r="3.5" fill="#fff" stroke="#3b4440" stroke-width="2" class="hidden" />
            ${xLabels}
            ${hitCols}
          </svg>
          <div id="chart-tooltip" class="chart-tooltip hidden"></div>
        </div>
      </div>
    `;
  }

  function renderUptimeTimelineCard() {
    const slots = 42;
    const rows = state.monitors
      .map((m) => {
        const uptime = getUptimePercent(m.history);
        const recent = m.history.slice(0, slots).reverse();
        const emptyCount = Math.max(0, slots - recent.length);

        const emptyBars = Array.from({ length: emptyCount })
          .map(() => `<span class="bar-slot bar-empty"></span>`)
          .join("");

        const filledBars = recent
          .map((r) => {
            const cls = r.status === "up" ? "bar-up" : r.status === "degraded" ? "bar-degraded" : "bar-down";
            const info = `${m.name} · ${formatTime(r.checkedAt)} · ${r.status.toUpperCase()}${
              r.latencyMs !== null ? " · " + r.latencyMs + "ms" : ""
            }`;
            return `<button type="button" class="bar-slot ${cls}" data-bar-info="${escapeHtml(info)}" aria-label="${escapeHtml(info)}"></button>`;
          })
          .join("");

        return `
          <div class="uptime-row">
            <button type="button" class="uptime-name" data-edit-id="${escapeHtml(m.id)}" title="${escapeHtml(m.url)}">${escapeHtml(m.name)}</button>
            <div class="bar-strip">${emptyBars}${filledBars}</div>
            <div class="uptime-pct">${uptime !== null ? uptime.toFixed(2) + "%" : "—"}</div>
          </div>
        `;
      })
      .join("");

    return `
      <div class="card">
        <div class="card-header">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <h2 class="card-title">Uptime · recent checks</h2>
            <span id="timeline-inspect-pill" class="inspect-pill hidden"></span>
          </div>
          <div class="legend">
            <span class="legend-item"><span class="legend-square" style="background:#19a96c"></span>Operational</span>
            <span class="legend-item"><span class="legend-square" style="background:#e79a23"></span>Degraded</span>
            <span class="legend-item"><span class="legend-square" style="background:#e14d43"></span>Outage</span>
          </div>
        </div>
        ${
          state.monitors.length === 0
            ? `<div class="empty-box">Add a service to view its segmented uptime history.</div>`
            : `<div class="uptime-rows" id="uptime-timeline-rows">${rows}</div>`
        }
      </div>
    `;
  }

  function renderStatusBadge(status, isChecking) {
    const map = {
      up: ["badge-up", "Operational"],
      degraded: ["badge-degraded", "Degraded"],
      down: ["badge-down", "Outage"],
      paused: ["badge-paused", "Paused"],
      pending: ["badge-pending", "Pending"],
    };
    const [cls, label] = map[status] || map.pending;
    return `<span class="status-badge ${cls}"><span class="status-dot dot-${status}"></span>${isChecking ? "Checking..." : label}</span>`;
  }

  function renderOverviewView(stats, incidents) {
    const updatedAgo = formatRelativeTime(new Date(state.lastUpdatedAt).toISOString(), state.nowMs);

    const servicesMini = state.monitors.length
      ? state.monitors
          .map((m) => {
            const latest = getLatestCheck(m);
            const isChecking = state.checkingIds.has(m.id);
            const dotCls = m.paused
              ? "dot-paused"
              : !latest
                ? "dot-pending"
                : latest.status === "up"
                  ? "dot-up"
                  : latest.status === "degraded"
                    ? "dot-degraded"
                    : "dot-down";
            const latencyLabel = m.paused
              ? "paused"
              : latest && latest.latencyMs !== null
                ? latest.latencyMs + "ms"
                : "—";

            return `
              <div class="service-mini-row">
                <button type="button" class="service-mini-name" data-edit-id="${escapeHtml(m.id)}">
                  <span class="status-dot ${dotCls}"></span>
                  <span>${escapeHtml(m.name)}</span>
                </button>
                <div class="service-mini-right">
                  <span class="mono" style="font-size:12px;color:#64706a">${latencyLabel}</span>
                  <button type="button" class="ping-btn" data-check-id="${escapeHtml(m.id)}" ${isChecking || m.paused ? "disabled" : ""}>Ping</button>
                </div>
              </div>
            `;
          })
          .join("")
      : `<div style="padding:20px 0;text-align:center;font-size:12px;color:#6b7570">No services configured.</div>`;

    const incidentsMini = incidents.length
      ? incidents
          .slice(0, 5)
          .map(
            (item) => `
          <div class="incident-mini-row">
            <div class="incident-mini-top">
              <div class="incident-mini-title">
                <span class="status-dot ${item.record.status === "down" ? "dot-down" : "dot-degraded"}"></span>
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(item.monitorName)}</span>
              </div>
              <span class="mono" style="font-size:11px;color:#8a948f">${formatRelativeTime(item.record.checkedAt, state.nowMs)}</span>
            </div>
            <p class="incident-mini-msg">${escapeHtml(item.record.error || "HTTP " + (item.record.statusCode ?? "ERR"))}</p>
          </div>`
          )
          .join("")
      : `<div class="empty-box" style="padding:18px 12px;font-size:12px">All checks healthy — no recent incidents recorded.</div>`;

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">System overview</h1>
          <p class="page-sub">Updated ${updatedAgo} · ${stats.total} service${stats.total === 1 ? "" : "s"} monitored · ${stats.totalChecks} total checks</p>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="card kpi-card">
          <div>
            <div class="kpi-top">
              <span class="kpi-label">Uptime</span>
              <span class="kpi-pill ${stats.downCount === 0 ? "emerald" : "rose"}">
                ${stats.downCount === 0 ? `↑ ${stats.upCount}/${stats.active} up` : `${stats.downCount} outage`}
              </span>
            </div>
            <div class="kpi-value-row">
              <span class="kpi-value">${stats.globalUptime !== null ? stats.globalUptime.toFixed(3) : "—"}</span>
              ${stats.globalUptime !== null ? `<span class="kpi-unit">%</span>` : ""}
            </div>
          </div>
          ${renderSparkSvg(stats.uptimeSeries, stats.downCount === 0 ? "#10915c" : "#e14d43", "kpiGrad1")}
        </div>

        <div class="card kpi-card">
          <div>
            <div class="kpi-top">
              <span class="kpi-label">p95 latency</span>
              <span class="kpi-pill emerald">${stats.avgLatency !== null ? `avg ${stats.avgLatency} ms` : "waiting"}</span>
            </div>
            <div class="kpi-value-row">
              <span class="kpi-value">${stats.p95Latency !== null ? stats.p95Latency : "—"}</span>
              ${stats.p95Latency !== null ? `<span class="kpi-unit">ms</span>` : ""}
            </div>
          </div>
          ${renderSparkSvg(stats.latencySeries, "#10915c", "kpiGrad2")}
        </div>

        <div class="card kpi-card">
          <div>
            <div class="kpi-top">
              <span class="kpi-label">Error rate</span>
              <span class="kpi-pill ${stats.errorRate && stats.errorRate > 0 ? "amber" : "emerald"}">
                ${!stats.errorRate ? "0 incidents" : `${incidents.length} alert${incidents.length === 1 ? "" : "s"}`}
              </span>
            </div>
            <div class="kpi-value-row">
              <span class="kpi-value">${stats.errorRate !== null ? stats.errorRate.toFixed(2) : "—"}</span>
              ${stats.errorRate !== null ? `<span class="kpi-unit">%</span>` : ""}
            </div>
          </div>
          ${renderSparkSvg(stats.errorSeries, stats.errorRate && stats.errorRate > 0 ? "#e14d43" : "#10915c", "kpiGrad3")}
        </div>
      </div>

      <div class="overview-grid">
        <div class="stack">
          ${renderChartCard()}
          ${renderUptimeTimelineCard()}
        </div>

        <div class="stack">
          <div class="card">
            <div class="card-header">
              <h2 class="card-title">Services</h2>
              <button type="button" class="link-btn" data-nav-jump="services">View all →</button>
            </div>
            <div class="summary-pills">
              <span class="summary-pill"><span class="status-dot dot-up"></span>${stats.upCount} Healthy</span>
              ${stats.degradedCount > 0 ? `<span class="summary-pill" style="color:var(--amber-text)"><span class="status-dot dot-degraded"></span>${stats.degradedCount} Degraded</span>` : ""}
              ${stats.downCount > 0 ? `<span class="summary-pill" style="color:var(--rose-text)"><span class="status-dot dot-down"></span>${stats.downCount} Down</span>` : ""}
            </div>
            <div>${servicesMini}</div>
          </div>

          <div class="card">
            <div class="card-header">
              <h2 class="card-title">Recent incidents</h2>
              <button type="button" class="link-btn" data-nav-jump="incidents">All (${incidents.length})</button>
            </div>
            <div>${incidentsMini}</div>
          </div>
        </div>
      </div>
    `;
  }

  function renderServicesView() {
    const q = state.searchQuery.trim().toLowerCase();
    const filtered = state.monitors.filter((m) => {
      if (q && !m.name.toLowerCase().includes(q) && !m.url.toLowerCase().includes(q)) return false;
      if (state.statusFilter === "all") return true;
      if (state.statusFilter === "paused") return m.paused;
      if (m.paused) return false;
      const latest = getLatestCheck(m);
      return latest && latest.status === state.statusFilter;
    });

    const filterButtons = [
      ["all", "All"],
      ["up", "Operational"],
      ["degraded", "Degraded"],
      ["down", "Outage"],
      ["paused", "Paused"],
    ]
      .map(
        ([k, label]) =>
          `<button type="button" data-filter="${k}" class="${state.statusFilter === k ? "active" : ""}">${label}</button>`
      )
      .join("");

    const cards = filtered.length
      ? filtered
          .map((m) => {
            const latest = getLatestCheck(m);
            const uptime = getUptimePercent(m.history);
            const avgLat = getAverageLatency(m.history);
            const isChecking = state.checkingIds.has(m.id);
            const isExpanded = state.expandedIds.has(m.id);
            const displayStatus = m.paused ? "paused" : latest ? latest.status : "pending";

            const slots = 36;
            const recent = m.history.slice(0, slots).reverse();
            const emptyBars = Array.from({ length: Math.max(0, slots - recent.length) })
              .map(() => `<span class="bar-slot bar-empty"></span>`)
              .join("");
            const filledBars = recent
              .map((r) => {
                const cls = r.status === "up" ? "bar-up" : r.status === "degraded" ? "bar-degraded" : "bar-down";
                const info = `${formatTime(r.checkedAt)} · ${r.status.toUpperCase()}${
                  r.statusCode !== null ? " · HTTP " + r.statusCode : ""
                }${r.latencyMs !== null ? " · " + r.latencyMs + "ms" : ""}`;
                return `<button type="button" class="bar-slot ${cls}" title="${escapeHtml(info)}"></button>`;
              })
              .join("");

            const logsHtml = isExpanded
              ? m.history.length === 0
                ? `<div class="empty-box" style="padding:18px">No check records yet. Click Check to run a probe.</div>`
                : `
                <div class="table-wrap">
                  <table>
                    <thead><tr><th>Time</th><th>Status</th><th>HTTP</th><th>Latency</th><th>Message</th></tr></thead>
                    <tbody class="mono">
                      ${m.history
                        .slice(0, 15)
                        .map(
                          (e) => `
                        <tr>
                          <td>${formatTime(e.checkedAt)}</td>
                          <td>${renderStatusBadge(e.status, false)}</td>
                          <td>${e.statusCode ?? "ERR"}</td>
                          <td>${e.latencyMs !== null ? e.latencyMs + " ms" : "—"}</td>
                          <td style="color:#6b7570">${escapeHtml(e.error || "OK")}</td>
                        </tr>`
                        )
                        .join("")}
                    </tbody>
                  </table>
                </div>`
              : "";

            return `
              <article class="card monitor-card">
                <div class="monitor-card-top">
                  <div class="monitor-info">
                    <div class="monitor-title-row">
                      <h3 class="monitor-title">${escapeHtml(m.name)}</h3>
                      ${renderStatusBadge(displayStatus, isChecking)}
                      <span class="meta-chip">${escapeHtml(m.method)}</span>
                      <span class="meta-chip">${m.intervalSec}s</span>
                      <span class="meta-chip">expect ${escapeHtml(String(m.expectedStatus))}</span>
                    </div>
                    <div class="monitor-url-row">
                      <a href="${escapeHtml(m.url)}" target="_blank" rel="noreferrer">${escapeHtml(m.url)}</a>
                      ${latest ? `<span>Checked ${formatRelativeTime(latest.checkedAt, state.nowMs)}</span>` : ""}
                    </div>
                  </div>

                  <div class="monitor-metrics-actions">
                    <div class="metric-pair">
                      <div>
                        <div class="metric-label">Uptime</div>
                        <div class="metric-val">${uptime !== null ? uptime.toFixed(2) + "%" : "—"}</div>
                      </div>
                      <div>
                        <div class="metric-label">Latency</div>
                        <div class="metric-val">${latest && latest.latencyMs !== null ? latest.latencyMs + "ms" : "—"}</div>
                        ${avgLat !== null ? `<div class="mono" style="font-size:10px;color:#8a948f">avg ${avgLat}ms</div>` : ""}
                      </div>
                    </div>

                    <div class="action-row">
                      <button type="button" class="btn-secondary" data-check-id="${escapeHtml(m.id)}" ${isChecking ? "disabled" : ""}>${isChecking ? "Checking..." : "Check"}</button>
                      <button type="button" class="btn-ghost" data-pause-id="${escapeHtml(m.id)}">${m.paused ? "Resume" : "Pause"}</button>
                      <button type="button" class="btn-ghost" data-logs-id="${escapeHtml(m.id)}">Logs (${m.history.length})</button>
                      <button type="button" class="btn-ghost" data-edit-id="${escapeHtml(m.id)}">Edit</button>
                      <button type="button" class="btn-danger-ghost" data-delete-id="${escapeHtml(m.id)}">Delete</button>
                    </div>
                  </div>
                </div>

                <div style="border-top:1px solid #eff3f1;padding-top:12px">
                  <div class="bar-strip">${emptyBars}${filledBars}</div>
                </div>

                ${latest && latest.error && !m.paused ? `<div class="error-box ${latest.status}">${escapeHtml(latest.error)}</div>` : ""}
                ${logsHtml}
              </article>
            `;
          })
          .join("")
      : `<div class="empty-box">${state.monitors.length === 0 ? "No monitors configured yet." : "No services match your filter."}</div>`;

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Services</h1>
          <p class="page-sub">Manage endpoints, probe intervals, and inspect check logs.</p>
        </div>
        <div class="segmented" style="background:#fff;padding:4px">${filterButtons}</div>
      </div>
      <div class="stack">${cards}</div>
    `;
  }

  function renderIncidentsView(incidents) {
    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Incidents</h1>
          <p class="page-sub">Recorded outages and degraded-latency probes from your browser session.</p>
        </div>
      </div>
      ${
        incidents.length === 0
          ? `<div class="empty-box">No incidents recorded. Every probe passed within thresholds.</div>`
          : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>Service</th><th>Severity</th><th>HTTP</th><th>Latency</th><th>Reason</th><th>Time</th></tr></thead>
              <tbody>
                ${incidents
                  .map(
                    (i) => `
                  <tr>
                    <td>
                      <div style="font-weight:600">${escapeHtml(i.monitorName)}</div>
                      <div class="mono" style="font-size:11px;color:#7c8681">${escapeHtml(i.url)}</div>
                    </td>
                    <td>${renderStatusBadge(i.record.status, false)}</td>
                    <td class="mono">${i.record.statusCode ?? "ERR"}</td>
                    <td class="mono">${i.record.latencyMs !== null ? i.record.latencyMs + "ms" : "—"}</td>
                    <td class="mono" style="color:#5d6863">${escapeHtml(i.record.error || "Failed check")}</td>
                    <td class="mono" style="color:#7c8681">${formatTime(i.record.checkedAt)}</td>
                  </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          </div>`
      }
    `;
  }

  function renderAlertsView() {
    const cards = state.monitors
      .map(
        (m) => `
      <div class="card" style="display:flex;align-items:center;justify-content:space-between;gap:12px">
        <div style="min-width:0">
          <div style="font-size:14px;font-weight:600">${escapeHtml(m.name)}</div>
          <div class="mono" style="font-size:12px;color:#6b7570;margin-top:4px">
            Expect ${escapeHtml(String(m.expectedStatus))} · Slow &gt; ${m.degradedThresholdMs}ms · Timeout ${m.timeoutMs}ms
          </div>
        </div>
        <button type="button" class="btn-secondary" data-edit-id="${escapeHtml(m.id)}">Configure</button>
      </div>`
      )
      .join("");

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Alert thresholds</h1>
          <p class="page-sub">Each service triggers degraded or outage states from its configured status and latency thresholds.</p>
        </div>
      </div>
      <div class="grid-2">${cards || `<div class="empty-box">No services configured.</div>`}</div>
    `;
  }

  function renderStatusPagesView(stats) {
    const updatedAgo = formatRelativeTime(new Date(state.lastUpdatedAt).toISOString(), state.nowMs);
    const label =
      stats.downCount > 0
        ? "Partial System Outage"
        : stats.degradedCount > 0
          ? "Degraded Performance"
          : "All Systems Operational";
    const dotCls = stats.downCount > 0 ? "dot-down" : stats.degradedCount > 0 ? "dot-degraded" : "dot-up";

    return `
      <div style="max-width:780px;margin:0 auto" class="stack">
        <div class="card" style="text-align:center;padding:28px 20px">
          <span class="status-badge ${stats.downCount > 0 ? "badge-down" : stats.degradedCount > 0 ? "badge-degraded" : "badge-up"}">
            <span class="status-dot ${dotCls}"></span>${label}
          </span>
          <h1 style="margin:12px 0 4px;font-size:20px">TphrcUptime Public Status Preview</h1>
          <p style="margin:0;font-size:12px;color:#6b7570">Live snapshot across ${stats.active} active endpoints · updated ${updatedAgo}</p>
        </div>
        ${renderUptimeTimelineCard()}
      </div>
    `;
  }

  function renderReportsView() {
    const rows = state.monitors
      .map((m) => {
        const uptime = getUptimePercent(m.history);
        const avg = getAverageLatency(m.history);
        const p95 = getPercentile(
          m.history.map((h) => h.latencyMs).filter((v) => typeof v === "number"),
          95
        );
        return `
          <tr>
            <td style="font-weight:600">${escapeHtml(m.name)}</td>
            <td class="mono">${m.history.length}</td>
            <td class="mono" style="font-weight:600;color:var(--emerald-text)">${uptime !== null ? uptime.toFixed(2) + "%" : "—"}</td>
            <td class="mono">${avg !== null ? avg + " ms" : "—"}</td>
            <td class="mono">${p95 !== null ? p95 + " ms" : "—"}</td>
          </tr>`;
      })
      .join("");

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Reports</h1>
          <p class="page-sub">Aggregated reliability and latency summary across all checks.</p>
        </div>
        <button type="button" class="btn-secondary" id="export-json-btn">Export JSON</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Service</th><th>Checks</th><th>Uptime</th><th>Avg latency</th><th>p95 latency</th></tr></thead>
          <tbody>${rows || `<tr><td colspan="5" style="text-align:center;color:#6b7570;padding:24px">No monitors available.</td></tr>`}</tbody>
        </table>
      </div>
    `;
  }

  function renderSettingsView() {
    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Settings</h1>
          <p class="page-sub">Configure client-side persistence, backup JSON files, and polling behavior.</p>
        </div>
      </div>
      <div class="settings-list">
        <div class="settings-row">
          <div>
            <div class="settings-title">Automatic background polling</div>
            <div class="settings-desc">Automatically probe active monitors according to their configured interval.</div>
          </div>
          <button type="button" id="settings-autopoll-btn" class="${state.autoPoll ? "btn-primary" : "btn-secondary"}">
            ${state.autoPoll ? "Enabled" : "Disabled"}
          </button>
        </div>
        <div class="settings-row">
          <div>
            <div class="settings-title">Backup &amp; Restore Configuration</div>
            <div class="settings-desc">Export or import your monitors and check history as JSON.</div>
          </div>
          <div style="display:flex;gap:8px">
            <button type="button" id="export-json-btn" class="btn-secondary">Export JSON</button>
            <button type="button" id="import-json-btn" class="btn-secondary">Import JSON</button>
          </div>
        </div>
        <div class="settings-row">
          <div>
            <div class="settings-title">History &amp; Defaults</div>
            <div class="settings-desc">Clear recorded check logs or restore starter monitors.</div>
          </div>
          <div style="display:flex;gap:8px">
            <button type="button" id="clear-history-btn" class="btn-secondary">Clear History</button>
            <button type="button" id="reset-defaults-btn" class="btn-danger-ghost">Reset Defaults</button>
          </div>
        </div>
      </div>
    `;
  }

  function updateTopControls() {
    autoPollBtn.classList.toggle("active", state.autoPoll);
    autoPollLabel.textContent = state.autoPoll ? "Live ON" : "Live OFF";
    checkAllBtn.disabled = state.checkingIds.size > 0;
    checkAllBtn.textContent = state.checkingIds.size > 0 ? `Probing (${state.checkingIds.size})` : "Check all";
  }

  function updateSidebarBadges(stats) {
    navServicesCount.textContent = String(stats.total);
    const activeIncidents = stats.downCount + stats.degradedCount;
    if (activeIncidents > 0) {
      navIncidentsCount.textContent = String(activeIncidents);
      navIncidentsCount.classList.remove("hidden");
    } else {
      navIncidentsCount.classList.add("hidden");
    }
    breadcrumbEl.textContent = NAV_TITLES[state.activeNav] || "Overview";
    document.querySelectorAll("[data-nav]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-nav") === state.activeNav);
    });
  }

  function bindDynamicEvents() {
    // Chart timeframe buttons
    document.querySelectorAll("[data-window]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.chartWindow = btn.getAttribute("data-window") || "1h";
        render();
      });
    });

    // Chart hover tooltip
    const chartContainer = document.getElementById("chart-container");
    const chartSvg = document.getElementById("latency-chart-svg");
    const tooltip = document.getElementById("chart-tooltip");
    const guide = document.getElementById("chart-guide");
    const dotAvg = document.getElementById("chart-dot-avg");
    const dotP95 = document.getElementById("chart-dot-p95");

    if (chartSvg && tooltip && guide && dotAvg && dotP95) {
      chartSvg.querySelectorAll(".chart-hit").forEach((rect) => {
        rect.addEventListener("mouseenter", () => {
          const x = rect.getAttribute("data-x");
          const avgY = rect.getAttribute("data-avgy");
          const p95Y = rect.getAttribute("data-p95y");
          const label = rect.getAttribute("data-label");
          const avg = rect.getAttribute("data-avg");
          const p95 = rect.getAttribute("data-p95");
          const count = Number(rect.getAttribute("data-count"));

          guide.setAttribute("x1", x);
          guide.setAttribute("x2", x);
          guide.classList.remove("hidden");

          dotAvg.setAttribute("cx", x);
          dotAvg.setAttribute("cy", avgY);
          dotAvg.classList.remove("hidden");

          dotP95.setAttribute("cx", x);
          dotP95.setAttribute("cy", p95Y);
          dotP95.classList.remove("hidden");

          const leftPct = Math.min(82, Math.max(18, (Number(x) / 680) * 100));
          tooltip.style.left = leftPct + "%";
          tooltip.innerHTML = `
            <div class="tooltip-time">${escapeHtml(label)} · ${count} probe${count === 1 ? "" : "s"}</div>
            <div class="tooltip-row"><span class="tooltip-key"><span class="tooltip-dot-green"></span>Avg latency</span><span class="mono"><strong>${escapeHtml(avg)} ms</strong></span></div>
            <div class="tooltip-row"><span class="tooltip-key"><span class="tooltip-dot-gray"></span>p95 latency</span><span class="mono"><strong>${escapeHtml(p95)} ms</strong></span></div>
          `;
          tooltip.classList.remove("hidden");
        });
      });

      if (chartContainer) {
        chartContainer.addEventListener("mouseleave", () => {
          tooltip.classList.add("hidden");
          guide.classList.add("hidden");
          dotAvg.classList.add("hidden");
          dotP95.classList.add("hidden");
        });
      }
    }

    // Timeline bar hover inspection
    const inspectPill = document.getElementById("timeline-inspect-pill");
    const timelineRows = document.getElementById("uptime-timeline-rows");
    if (inspectPill && timelineRows) {
      timelineRows.querySelectorAll("[data-bar-info]").forEach((bar) => {
        bar.addEventListener("mouseenter", () => {
          inspectPill.textContent = bar.getAttribute("data-bar-info");
          inspectPill.classList.remove("hidden");
        });
      });
      timelineRows.addEventListener("mouseleave", () => {
        inspectPill.classList.add("hidden");
      });
    }

    // Navigation shortcuts inside view
    viewRoot.querySelectorAll("[data-nav-jump]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeNav = btn.getAttribute("data-nav-jump");
        render();
      });
    });

    // Service filters
    viewRoot.querySelectorAll("[data-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.statusFilter = btn.getAttribute("data-filter") || "all";
        render();
      });
    });

    // Per-monitor action buttons
    viewRoot.querySelectorAll("[data-check-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-check-id");
        const target = state.monitors.find((m) => m.id === id);
        if (target) void runChecks([target]);
      });
    });

    viewRoot.querySelectorAll("[data-pause-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-pause-id");
        state.monitors = state.monitors.map((m) => (m.id === id ? { ...m, paused: !m.paused } : m));
        saveMonitors();
        render();
      });
    });

    viewRoot.querySelectorAll("[data-logs-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-logs-id");
        if (state.expandedIds.has(id)) state.expandedIds.delete(id);
        else state.expandedIds.add(id);
        render();
      });
    });

    viewRoot.querySelectorAll("[data-edit-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-edit-id");
        const target = state.monitors.find((m) => m.id === id);
        if (target) openModal(target);
      });
    });

    viewRoot.querySelectorAll("[data-delete-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-delete-id");
        state.monitors = state.monitors.filter((m) => m.id !== id);
        saveMonitors();
        render();
      });
    });

    // Settings / Reports buttons
    const exportBtn = document.getElementById("export-json-btn");
    if (exportBtn) {
      exportBtn.addEventListener("click", () => {
        const blob = new Blob([JSON.stringify(state.monitors, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "tphrcuptime-monitors-" + new Date().toISOString().slice(0, 10) + ".json";
        a.click();
        URL.revokeObjectURL(url);
      });
    }

    const importBtn = document.getElementById("import-json-btn");
    if (importBtn) {
      importBtn.addEventListener("click", () => importFileInput.click());
    }

    const settingsAutoPoll = document.getElementById("settings-autopoll-btn");
    if (settingsAutoPoll) {
      settingsAutoPoll.addEventListener("click", () => {
        state.autoPoll = !state.autoPoll;
        saveAutoPoll();
        updateTopControls();
        render();
      });
    }

    const clearHistoryBtn = document.getElementById("clear-history-btn");
    if (clearHistoryBtn) {
      clearHistoryBtn.addEventListener("click", () => {
        state.monitors = state.monitors.map((m) => ({ ...m, history: [] }));
        saveMonitors();
        showBanner("Cleared recorded check history for all services.");
        render();
      });
    }

    const resetDefaultsBtn = document.getElementById("reset-defaults-btn");
    if (resetDefaultsBtn) {
      resetDefaultsBtn.addEventListener("click", () => {
        state.monitors = createDefaultMonitors();
        saveMonitors();
        showBanner("Restored default starter monitors.");
        render();
        void runChecks(state.monitors);
      });
    }
  }

  function render() {
    const stats = computeStats();
    const incidents = getIncidents();
    updateSidebarBadges(stats);
    updateTopControls();

    let html = "";
    switch (state.activeNav) {
      case "services":
        html = renderServicesView();
        break;
      case "incidents":
        html = renderIncidentsView(incidents);
        break;
      case "alerts":
        html = renderAlertsView();
        break;
      case "status-pages":
        html = renderStatusPagesView(stats);
        break;
      case "reports":
        html = renderReportsView();
        break;
      case "settings":
        html = renderSettingsView();
        break;
      default:
        html = renderOverviewView(stats, incidents);
        break;
    }

    viewRoot.innerHTML = html;
    bindDynamicEvents();
  }

  function openModal(monitor) {
    state.editingId = monitor ? monitor.id : null;
    modalTitle.textContent = monitor ? "Edit service monitor" : "Add service monitor";
    modalSubmitBtn.textContent = monitor ? "Save changes" : "Add service";
    presetRow.classList.toggle("hidden", Boolean(monitor));

    fieldUrl.value = monitor ? monitor.url : "";
    fieldName.value = monitor ? monitor.name : "";
    fieldMethod.value = monitor ? monitor.method : "GET";
    fieldInterval.value = String(monitor ? monitor.intervalSec : 30);
    fieldDegraded.value = String(monitor ? monitor.degradedThresholdMs : 1500);
    fieldTimeout.value = String(monitor ? monitor.timeoutMs : 8000);

    if (monitor && monitor.expectedStatus !== "2xx") {
      fieldExpectedMode.value = "custom";
      fieldExpectedCode.value = String(monitor.expectedStatus);
      fieldExpectedCode.classList.remove("hidden");
    } else {
      fieldExpectedMode.value = "2xx";
      fieldExpectedCode.value = "200";
      fieldExpectedCode.classList.add("hidden");
    }

    modalError.classList.add("hidden");
    modal.classList.remove("hidden");
    fieldUrl.focus();
  }

  function closeModal() {
    modal.classList.add("hidden");
    state.editingId = null;
  }

  // Static Event Wiring
  document.querySelectorAll("[data-nav]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.activeNav = btn.getAttribute("data-nav") || "overview";
      sidebar.classList.remove("open");
      mobileBackdrop.classList.add("hidden");
      render();
    });
  });

  mobileMenuBtn.addEventListener("click", () => {
    sidebar.classList.add("open");
    mobileBackdrop.classList.remove("hidden");
  });

  mobileBackdrop.addEventListener("click", () => {
    sidebar.classList.remove("open");
    mobileBackdrop.classList.add("hidden");
  });

  searchInput.addEventListener("input", () => {
    state.searchQuery = searchInput.value;
    if (state.searchQuery.trim() && state.activeNav === "overview") {
      state.activeNav = "services";
    }
    render();
  });

  window.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      searchInput.focus();
    }
    if (event.key === "Escape" && !modal.classList.contains("hidden")) {
      closeModal();
    }
  });

  autoPollBtn.addEventListener("click", () => {
    state.autoPoll = !state.autoPoll;
    saveAutoPoll();
    updateTopControls();
  });

  checkAllBtn.addEventListener("click", () => {
    const active = state.monitors.filter((m) => !m.paused);
    if (!active.length) {
      showBanner("All services are currently paused.");
      return;
    }
    void runChecks(active);
  });

  addServiceBtn.addEventListener("click", () => openModal(null));
  modalCloseBtn.addEventListener("click", closeModal);
  modalCancelBtn.addEventListener("click", closeModal);
  bannerDismissBtn.addEventListener("click", hideBanner);

  fieldExpectedMode.addEventListener("change", () => {
    fieldExpectedCode.classList.toggle("hidden", fieldExpectedMode.value !== "custom");
  });

  presetRow.querySelectorAll(".preset-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      fieldName.value = chip.getAttribute("data-name") || "";
      fieldUrl.value = chip.getAttribute("data-url") || "";
      fieldMethod.value = chip.getAttribute("data-method") || "GET";
      modalError.classList.add("hidden");
    });
  });

  monitorForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const normalized = normalizeUrl(fieldUrl.value);
    if (!normalized || !isValidTargetUrl(normalized)) {
      modalError.textContent = "Enter a valid http://, https://, or relative /path URL.";
      modalError.classList.remove("hidden");
      return;
    }

    let expectedStatus = "2xx";
    if (fieldExpectedMode.value === "custom") {
      const code = Number(fieldExpectedCode.value);
      if (!Number.isInteger(code) || code < 100 || code > 599) {
        modalError.textContent = "Expected status code must be an integer between 100 and 599.";
        modalError.classList.remove("hidden");
        return;
      }
      expectedStatus = code;
    }

    const values = {
      name: fieldName.value.trim() || deriveMonitorName(normalized),
      url: normalized,
      method: fieldMethod.value === "HEAD" ? "HEAD" : "GET",
      expectedStatus,
      intervalSec: Number(fieldInterval.value) || 30,
      timeoutMs: Number(fieldTimeout.value) || 8000,
      degradedThresholdMs: Number(fieldDegraded.value) || 1500,
    };

    if (state.editingId) {
      const editId = state.editingId;
      state.monitors = state.monitors.map((m) => (m.id === editId ? { ...m, ...values } : m));
      saveMonitors();
      closeModal();
      render();
      const target = state.monitors.find((m) => m.id === editId);
      if (target && !target.paused) void runChecks([target]);
      return;
    }

    const created = {
      id: createId(),
      ...values,
      paused: false,
      createdAt: new Date().toISOString(),
      history: [],
    };
    state.monitors = [created, ...state.monitors];
    saveMonitors();
    closeModal();
    render();
    void runChecks([created]);
  });

  importFileInput.addEventListener("change", async (event) => {
    const file = event.target.files && event.target.files[0];
    event.target.value = "";
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (!Array.isArray(parsed)) throw new Error("Expected a JSON array of monitors.");
      const sanitized = parsed.map(sanitizeMonitor).filter(Boolean);
      if (!sanitized.length && parsed.length) throw new Error("No valid monitor entries found.");
      state.monitors = sanitized;
      saveMonitors();
      showBanner(`Imported ${sanitized.length} service(s) from ${file.name}.`);
      render();
      const active = sanitized.filter((m) => !m.paused);
      if (active.length) void runChecks(active);
    } catch (err) {
      showBanner("Import failed: " + (err && err.message ? err.message : "Invalid JSON"), "error");
    }
  });

  // Boot
  loadState();
  render();
  const initialActive = state.monitors.filter((m) => !m.paused);
  if (initialActive.length) {
    void runChecks(initialActive);
  }

  // 1-second ticker for due checks + lightweight 10-second relative timestamp refresh
  let tickCount = 0;
  window.setInterval(() => {
    state.nowMs = Date.now();
    tickCount++;
    if (state.autoPoll) {
      const due = state.monitors.filter((m) => {
        if (m.paused || state.inFlightIds.has(m.id)) return false;
        const latest = getLatestCheck(m);
        if (!latest) return true;
        return state.nowMs - new Date(latest.checkedAt).getTime() >= m.intervalSec * 1000;
      });
      if (due.length) void runChecks(due);
    }
    if (
      tickCount % 10 === 0 &&
      (state.activeNav === "overview" || state.activeNav === "services" || state.activeNav === "status-pages")
    ) {
      const tooltip = document.getElementById("chart-tooltip");
      const inspectPill = document.getElementById("timeline-inspect-pill");
      const hoveringChart = tooltip && !tooltip.classList.contains("hidden");
      const hoveringBar = inspectPill && !inspectPill.classList.contains("hidden");
      if (!hoveringChart && !hoveringBar) render();
    }
  }, 1000);
})();
