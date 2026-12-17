# TphrcUptime — ASP.NET 10 Uptime Monitor (No Database)

A lightweight, database-free uptime monitor built with **ASP.NET Core 10 (.NET 10)** Minimal APIs and a clean light-mode dashboard served directly from `wwwroot/`.

## Architecture

- **Backend (`Program.cs`, `Services/UptimeProbeService.cs`)**:
  - `GET` / `HEAD /api/health`: Built-in health endpoint for instant local probing.
  - `POST /api/check`: Concurrent server-side `HttpClient` probe engine (measures latency with `Stopwatch`, handles timeouts, validates expected status codes, and distinguishes `up`, `degraded`, and `down`).
- **Frontend (`wwwroot/index.html`, `wwwroot/css/app.css`, `wwwroot/js/app.js`)**:
  - Zero database and zero frontend build step.
  - Monitor definitions and rolling probe history (last 45 checks per service) are stored in browser `localStorage`, with JSON export/import backup support.
  - Views: **Overview** (KPI sparklines, interactive dual-series latency chart with hover tooltip, segmented uptime bars, services & recent incidents), **Services**, **Incidents**, **Alerts**, **Status pages**, **Reports**, and **Settings**.

## Run Locally

```bash
dotnet run
```

Then open `http://localhost:5050` in your browser.
