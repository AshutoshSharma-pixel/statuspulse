# StatusPulse

**Uptime monitoring with automatic incidents, built with the MERN stack.**

StatusPulse watches your websites and APIs. It checks each one on a schedule, opens an incident automatically when a service keeps failing, closes it when the service recovers, and shows uptime, response times and mean time to resolve on a dashboard. Each user also gets a public status page to share with their own customers.

> **Problem it solves:** small teams often find out their service is down from a customer, not from a tool. Commercial monitors are expensive or heavy. StatusPulse is a small, self-hosted alternative that covers the essentials: detect, record, resolve, report.

## Screenshots

_Rendered from the real React UI with seeded demo data (including one simulated outage), so every state is visible at once._

**Dashboard**

![Dashboard](docs/dashboard.png)

**Monitor detail** (response-time chart, failed checks in red, incident history)

![Monitor detail](docs/monitor-detail.png)

**Incidents** (opened and resolved automatically)

![Incidents](docs/incidents.png)

**Public status page** (never shows URLs or emails)

![Public status page](docs/status-page.png)

## Features

**Monitoring**
- Add HTTP(S) monitors with a custom interval (10 seconds to 1 hour), expected status code, method (GET or HEAD) and timeout.
- Background scheduler checks every due monitor in parallel.
- "Check now", pause/resume, edit and delete (deleting also removes the monitor's checks and incidents).

**Incidents**
- An incident opens automatically after N consecutive failures (default 2), which avoids false alarms from one-off blips.
- The incident resolves automatically on the first successful check, and its duration is recorded.
- A database constraint guarantees at most one open incident per monitor, even under concurrent checks.

**Insights**
- Uptime % and average response time per monitor (24h and 7d).
- Overview: services up, 24h uptime, open incidents, 30-day incident count and mean time to resolve (MTTR).
- Response-time chart with failed checks highlighted.

**Sharing**
- Public status page per user at `/status/<slug>`. It shows status, 7-day uptime and recent incidents, and never exposes monitored URLs or error details.

**Security and quality**
- JWT authentication, bcrypt password hashing, Helmet headers, rate limiting on auth routes, request size limit.
- SSRF protection: monitors cannot target localhost, private networks or cloud metadata addresses unless explicitly enabled. Redirects are followed manually and every hop is re-checked, so a public URL cannot redirect the server to an internal address.
- Input validation on every route (express-validator) and a central error handler with consistent JSON errors.
- Every monitor, check and incident is scoped to its owner. Accessing another user's resource returns 404.
- Raw check history expires automatically after 30 days (MongoDB TTL index).

## Tech stack

| Layer | Technology |
|---|---|
| Database | MongoDB with Mongoose |
| Backend | Node.js 20+, Express 4, JWT, express-validator |
| Frontend | React 18, Vite, React Router, Recharts, Axios |
| Testing | Jest, Supertest, mongodb-memory-server |
| DevOps | Docker, Docker Compose, GitHub Actions |

## Architecture

```
 Browser (React SPA)
        |  /api/*  (JWT in Authorization header)
        v
 Express API ------------------------------+
   routes -> validation -> controllers      |
                  |                         |
                  v                         v
            services/monitorService   services/scheduler
            (record result, open/     (every 5s: find due monitors,
             resolve incidents)        claim each one, run checks)
                  |                         |
                  +----------+--------------+
                             v
                  services/checker  --HTTP-->  monitored sites
                             |
                             v
                  MongoDB: users, monitors, checks, incidents
```

**How a check flows**
1. The scheduler wakes every 5 seconds and finds monitors where `nextCheckAt <= now`.
2. It *claims* each monitor with a conditional update that moves `nextCheckAt` forward. If two server instances see the same monitor, only one update matches, so the check runs once.
3. Checks run in the background without blocking the next tick, so one slow or hanging site cannot delay the others. `checker` sends the request with a timeout and returns `{ ok, statusCode, responseMs, error }`. It never throws.
4. `monitorService.recordResult` atomically updates the monitor, stores the check, and opens or resolves an incident.

**Data model**

| Collection | Purpose | Notable indexes |
|---|---|---|
| `users` | Accounts and public status slug | unique email, unique slug |
| `monitors` | What to check, plus current state | `(active, nextCheckAt)` for the scheduler |
| `checks` | One row per check (high volume) | `(monitor, createdAt)`, TTL on `createdAt` |
| `incidents` | Outage records with duration | unique partial index on `monitor` where `status = open` |

**Project structure**

```
statuspulse/
  server/
    src/
      config/        environment config
      models/        Mongoose schemas
      routes/        route definitions and validation rules
      controllers/   request handlers
      services/      checker, monitorService, scheduler, statsService
      middleware/    auth, validation, error handling
      utils/         ApiError, asyncHandler, SSRF protection
    tests/           Jest + Supertest tests
    scripts/         demo target service
  client/
    src/
      pages/         Dashboard, MonitorDetail, Incidents, PublicStatus, Login, Register
      components/    Layout, MonitorForm, StatCard, StatusBadge
      api/           axios client and formatters
      context/       AuthContext
      hooks/         usePolling
  docker-compose.yml
  .github/workflows/ci.yml
```

## Setup and installation

**Prerequisites:** Node.js 20 or newer, and MongoDB running locally (or use Docker, below).

```bash
git clone <your-repo-url>
cd statuspulse
npm run install:all          # installs server and client dependencies

cp server/.env.example server/.env
# edit server/.env: set JWT_SECRET to a long random string
```

## Running the application

**Option 1: local development** (two terminals)

```bash
npm run dev:server           # API on http://localhost:5001
npm run dev:client           # app on http://localhost:5173
```

**Option 2: Docker** (runs MongoDB, API and client together)

```bash
JWT_SECRET=$(openssl rand -hex 32) docker compose up --build
# open http://localhost:8080
```

**Try it with a fake failing service**

```bash
npm run demo:target          # starts http://localhost:4001
```
1. Register, then add a monitor for `http://localhost:4001/health` with a 10 second interval. (Needs `ALLOW_PRIVATE_TARGETS=true`, which is the default in `.env.example`.)
2. Wait for it to turn **Up**.
3. Open `http://localhost:4001/toggle` in a browser to break the service. After two failed checks an incident opens.
4. Open the same URL again to fix it. The incident resolves and its duration appears.

## API reference

All routes are under `/api`. Routes marked with a lock need `Authorization: Bearer <token>`.

| Method | Route | Description |
|---|---|---|
| POST | `/auth/register` | Create account, returns token |
| POST | `/auth/login` | Log in, returns token |
| GET | `/auth/me` 🔒 | Current user |
| GET | `/monitors` 🔒 | List monitors with 24h uptime |
| POST | `/monitors` 🔒 | Create monitor |
| GET | `/monitors/:id` 🔒 | Monitor with 24h and 7d stats |
| PATCH | `/monitors/:id` 🔒 | Update monitor (also pause/resume via `active`) |
| DELETE | `/monitors/:id` 🔒 | Delete monitor, its checks and incidents |
| POST | `/monitors/:id/check` 🔒 | Run a check now |
| GET | `/monitors/:id/checks` 🔒 | Recent checks (`?limit=`) |
| GET | `/incidents` 🔒 | List incidents (`?status=open\|resolved&monitor=<id>`) |
| GET | `/stats/overview` 🔒 | Dashboard summary and MTTR |
| GET | `/public/status/:slug` | Public status page data |
| GET | `/health` | Liveness check |

Errors use one shape: `{ "error": { "message": "...", "details": [{ "field": "...", "message": "..." }] } }`.

## Testing

```bash
npm test
```

The server tests start an in-memory MongoDB, so no database setup is needed. They cover:
- Registration, login, token handling and ownership rules.
- Monitor CRUD, validation, per-user limits and SSRF protection.
- The checker against a real local HTTP server: success, wrong status, timeout, unreachable host, redirects, redirect loops and redirects to private addresses.
- Scheduler logic with the database mocked (claiming, lost races, failing checks, graceful stop).
- Incident lifecycle: threshold, single open incident under concurrency, resolve with duration, reopen after recovery.
- The scheduler: due and paused monitors, double-tick race, and a full down, incident, recovery, resolved scenario.
- Stats: uptime %, open incidents and MTTR calculated from known data.
- Public status page: no URL or email leakage.

CI (GitHub Actions) runs the server tests and builds the client on every push.

## Design decisions

- **Failure threshold:** one failed request is often a network blip. Requiring consecutive failures trades a few seconds of detection time for far fewer false incidents.
- **Atomic updates and a unique partial index:** checks run concurrently, so state changes use `$inc` and conditional updates, and the database itself enforces one open incident per monitor instead of relying on application code alone.
- **Claim-then-check scheduling:** moving `nextCheckAt` before running the check makes the scheduler safe to run on more than one instance.
- **`app.js` separate from `server.js`:** the Express app can be imported by tests without opening a port.
- **TTL index on checks:** monitoring data grows quickly, so old rows delete themselves.
- **404 instead of 403 for other users' resources:** it does not confirm that an ID exists.

## Known limitations

- The dashboard refreshes by **polling every 10 seconds**, not WebSockets, so updates are not instant.
- **No notifications** (email, Slack, webhooks) when an incident opens. This is the most natural next feature.
- The SSRF check inspects the hostname only. A public domain that resolves to a private IP (DNS rebinding) is not blocked.
- The JWT is stored in `localStorage`, which is exposed to any XSS bug. An httpOnly cookie would be safer. There are also no refresh tokens or password reset.
- Pausing a monitor that has an open incident leaves the incident open until the monitor is resumed and recovers.
- Only HTTP(S) checks are supported (no TCP, ping or keyword matching), and checks run from a single location.
- There are no frontend tests; the UI was checked manually and by a production build.

## AI development experience (Code0)

I ran the [Code0 VS Code extension](https://marketplace.visualstudio.com/items?itemName=frigga.code0) on the finished StatusPulse repository to test my understanding of the code and look for weak spots. For each task: what I asked, what I checked myself in the code, and the outcome. I did not take its output on trust; I compared it against the source and the tests.

### 1. How the scheduler picks monitors
**Asked:** How does the application decide when a monitor needs to be checked, and how does the scheduler handle multiple monitors?
**Checked myself:** I read `scheduler.js` and followed how monitors are selected, claimed and sent for checking.
**Outcome:** It clarified the scheduling flow, in particular how the conditional database update stops two scheduler instances from checking the same monitor.

### 2. Incident lifecycle
**Asked:** How does a failed check eventually create an incident, and what happens when the monitor starts working again?
**Checked myself:** I followed the logic in `monitorService.js` and how it uses the `Incident` model.
**Outcome:** A clearer picture of how consecutive failures open an incident and how the first successful check resolves it.

### 3. URL security
**Asked:** Are there any security issues in how user-provided URLs are validated and checked?
**Checked myself:** I reviewed `urlSafety.js` and `checker.js`, especially the validation and redirect handling.
**Outcome:** It made me examine how private addresses and redirects are handled, and why every redirect destination has to be checked, not only the first URL.

### 4. Impact of changing a monitor's interval
**Asked:** If a user changes a monitor's checking interval, what other parts of the application could be affected?
**Checked myself:** I traced how `nextCheckAt` is calculated and updated, and how the scheduler uses it to select monitors.
**Outcome:** It showed the link between monitor updates and scheduled checks, and why changing an interval must also reset the next check time. I had hit exactly this bug when a monitor edited to 10 seconds kept waiting on its old schedule; it is now fixed with a regression test.

### 5. Edge cases in monitoring and incidents
**Asked:** Can you review the monitoring and incident-handling logic and identify potential edge cases?
**Checked myself:** I went through the relevant service files and compared its suggestions against the existing implementation and tests.
**Outcome:** Another perspective on edge cases in the monitoring flow, and on scenarios that should be covered by automated tests.

## License

MIT
