# TphrcUptime — ASP.NET Core MVC (.NET 10) Uptime Monitor (No Database)

A lightweight, database-free uptime monitor built with **ASP.NET Core MVC (`.NET 10`)** and a clean light-mode dashboard.

## Architecture

- **Controllers (`Controllers/`)**:
  - `HomeController`: Serves the Razor MVC shell (`Views/Home/Index.cshtml` + `Views/Shared/_Layout.cshtml`).
  - `HealthController` (`GET` / `HEAD /api/health`): Built-in health endpoint for instant local probing.
  - `CheckController` (`POST /api/check`): Concurrent server-side `HttpClient` probe endpoint.
- **Services & Models (`Services/`, `Models/`)**:
  - `UptimeProbeService`: Measures latency with `Stopwatch`, enforces timeouts, validates expected status codes, and classifies `up`, `degraded`, and `down`.
- **Frontend (`Views/`, `wwwroot/css/app.css`, `wwwroot/js/app.js`)**:
  - Zero database and zero frontend build step.
  - Monitor definitions and rolling probe history (last 45 checks per service) are stored in browser `localStorage`, with JSON export/import backup support.
  - Views: **Overview**, **Services**, **Incidents**, **Alerts**, **Status pages**, **Reports**, and **Settings**.

## Run Locally

```bash
dotnet run
```

Then open `http://localhost:5050` in your browser.

## Deploy to Azure App Service (Windows or Linux)

- **Target Runtime**: `.NET 10 (LTS/Current)` (`net10.0`)
- **Health Check Path**: Set Azure App Service **Health check** to `/api/health`
- **Reverse Proxy & Port Binding**:
  - `UseForwardedHeaders()` handles `X-Forwarded-Proto`, `X-Forwarded-For`, and `X-Forwarded-Host` from Azure's front-end proxy.
  - Automatically binds to `PORT` / `WEBSITES_PORT` on Linux App Service when `ASPNETCORE_URLS` is not set.
- **Publish & Zip Deploy**:

```bash
dotnet publish -c Release -o ./publish
```

Deploy the contents of `./publish` via Visual Studio, VS Code Azure App Service, or Azure CLI (`az webapp deploy`). No database connection strings or migrations are required.
