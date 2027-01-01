# Personal Dashboard

<p align="center">
  <a href="https://github.com/rhosiqs/personal-dashboard/tags"><img src="https://img.shields.io/github/v/tag/rhosiqs/personal-dashboard?sort=semver&amp;label=version" alt="Latest version"></a>
  <a href="https://github.com/rhosiqs/personal-dashboard/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-16a34a" alt="MIT license"></a>
</p>

A single-user, self-hosted dashboard: React frontend and a small Node (Fastify) API in one Docker container, reached over Tailscale. Every piece of data is stored as JSON files on the server under `/data`; the browser stores nothing.

Modules: Clock, Calendar (read-only, secret iCal URLs), Month, Tasks (TickTick, two-way), Quick links, Sticky notes, Project status, Journal, Timer, Stopwatch, Notebook. An MCP endpoint lets AI agents on the tailnet use notes, notebook, journal, tasks, quick links and projects.

- How it looks: [`DESIGN.md`](DESIGN.md).

## Preview

The screenshots use made-up sample data.

![Dashboard, light theme](docs/screenshots/dashboard-light.png)

![Dashboard, dark theme](docs/screenshots/dashboard-dark.png)

<p align="center"><img src="docs/screenshots/dashboard-phone.png" alt="Dashboard on a phone" width="320"></p>

## Requirements

| Needed | Why |
| --- | --- |
| **A server you run yourself** (required) | An always-on Linux machine (a home server, NAS, mini PC or VPS). The dashboard and every piece of its data live there; there is no hosted version. |
| **Tailscale** (required) | Installed on the server and on every device that opens the dashboard. The dashboard is published only to your tailnet with `tailscale serve`; it is not built to face the public internet, and the MCP endpoint refuses anything that does not come from a Tailscale address. |
| **Docker with Compose** (required) | The app runs as one container built from this repository (`docker compose up -d --build`). |
| A current browser | Desktop, tablet or phone. The browser stores nothing; all state is on the server. |
| A TickTick account (optional) | Only for the Tasks and Focus widgets. |
| One or more iCal feed addresses (optional) | Only for the Calendar and Month widgets and the Clock's "Next" line. |

Everything else (Clock, World clock, Timer, Stopwatch, Sticky notes, Notebook, Journal, Project status, Quick links, Server status) works with no outside service.

## Third-party services

| Service | How it connects | What the dashboard can do | What you set up |
| --- | --- | --- | --- |
| **Calendars (iCal)** | The server downloads each calendar's iCal (`.ics`) address over `https://` (`webcal://` is accepted and fetched as `https://`), caches it for 10 minutes, and expands recurring events. Any service that gives an iCal address works, for example Google Calendar's *Secret address in iCal format*. | **Read only.** Events appear in Calendar, Month and the Clock's next-event line; nothing is ever written back. | Paste each address in Settings → Calendar sources (Test, then Save). The addresses are stored server-side in `data/secrets.json` and never sent back to the browser. |
| **TickTick** | The official [TickTick Open API](https://developer.ticktick.com/docs#/openapi) with OAuth 2.0 (scope `tasks:read tasks:write`), called from the server only. | **Read and write tasks** in the Tasks widget: list, create, edit, complete, reopen, delete and move between lists. **Read focus time** (Pomo and stopwatch sessions) in the Focus widget. | Create an app at developer.ticktick.com → Manage Apps to get a **client ID** and **client secret**, and set its OAuth **redirect URL** to `<dashboard URL>/api/ticktick/auth/callback`. Enter the ID and secret in Settings → TickTick, then Connect TickTick to sign in. |

The Focus widget uses the same TickTick connection and token as Tasks (the Open API's `GET /open/v1/focus`); there is no separate or unofficial login. TickTick documents that endpoint only briefly, so the dashboard works out focused time from each session's start, end and pause times. See [TickTick: where the build differs](#ticktick-where-the-build-differs-from-the-specs-assumptions) for the other gaps in the Open API.

Quick links fetch a page's title and icon from the page itself, only when you add the link or press Fetch.

## Run it on the server

Needs Docker with Compose, and Tailscale on the host.

```sh
git clone https://github.com/rhosiqs/personal-dashboard
cd personal-dashboard
cp .env.example .env        # only PUBLIC_URL is needed; keys go in Settings (see below)
mkdir -p data && sudo chown 1000:1000 data
docker compose up -d --build
```

The container listens on `127.0.0.1:8787` only. Publish it to your tailnet (not the internet):

```sh
tailscale serve --bg --https=443 http://127.0.0.1:8787
tailscale serve status       # shows https://<machine>.<tailnet>.ts.net; use it as PUBLIC_URL
```

Do not use `tailscale funnel`. To stop publishing: `tailscale serve --https=443 off`.

Update: `git pull && docker compose up -d --build`. The data in `./data` is untouched. Health: `curl http://127.0.0.1:8787/api/health`.

The Server status widget reads the host through three read-only mounts in `docker-compose.yml` (`/proc`, `/sys`, `/`). Fan speeds appear only if the motherboard's sensor driver is loaded on the host (`sudo sensors-detect` from `lm-sensors`, then check `ls /sys/class/hwmon/*/fan*_input`). Wide widgets show every part at once (CPU, memory, each disk, each network link, fans), each with its own one-minute graph; small widgets show one live strip instead. Click any part for its details: larger graphs and every reading, and for CPU and memory a process list like `htop`'s (PID, user, CPU %, memory, CPU time, name) that can be sorted and filtered. The list is read-only, shows process names but never command lines (arguments can hold passwords), and is read every 2 seconds only while a CPU or memory detail is open. Anyone who can open the dashboard can see it, so set a dashboard password if others share your tailnet. The data is sampled once a second and kept only in memory; polling stops while the widget is off screen. A GPU line appears only where the driver publishes its load in sysfs (`/sys/class/drm/card*/device/gpu_busy_percent`, AMD); Intel and NVIDIA GPUs do not, so they are not shown.

### After a reboot

The dashboard starts again by itself: the Compose service has `restart: unless-stopped`, so Docker restarts it at boot as long as Docker itself starts at boot. Check that once:

```sh
systemctl is-enabled docker   # must print "enabled"
```

If it prints `disabled`, run `sudo systemctl enable docker` (a host change, so it is left to you). `tailscale serve --bg` settings are kept by tailscaled across reboots. To test: `sudo reboot`, then `curl http://127.0.0.1:8787/api/health` and open the tailnet URL. A container stopped by hand with `docker compose stop` stays stopped after a reboot (that is what `unless-stopped` means); `docker compose up -d` brings it back.

The container runs as uid 1000 with a read-only root filesystem; `./data` must be writable by uid 1000.

### Configuration

All variables are listed in [`.env.example`](.env.example). `.env` is git-ignored.

| Variable | Meaning |
| --- | --- |
| `PUBLIC_URL` | The tailnet URL the browser uses; builds the TickTick redirect |
| `TICKTICK_CLIENT_ID`, `TICKTICK_CLIENT_SECRET`, `TICKTICK_REDIRECT_URI` | Optional first-boot seed for the TickTick app; normally entered in Settings → TickTick instead |
| `ICAL_URLS` | Optional first-boot seed `Label\|URL,Label\|URL` |
| `LOGIN_PASSWORD` | Optional; turns on the password gate on first boot, only the hash is kept |
| `TZ`, `PORT`, `BIND`, `DATA_DIR` | Defaults `Asia/Taipei`, `8787`, `0.0.0.0` in the container, `/data` |

### Keys and where they go

Only `PUBLIC_URL` belongs in `.env`. Every key and secret below is entered in the dashboard's Settings and stored server-side in `data/secrets.json` (mode 600); none of them is ever sent back to the browser.

| What | Where you get it | Where it goes |
| --- | --- | --- |
| `PUBLIC_URL` | `tailscale serve status` (the `https://<machine>.<tailnet>.ts.net` address) | `.env` |
| TickTick client ID and client secret | developer.ticktick.com → Manage Apps → your app | Settings → TickTick → App credentials |
| TickTick redirect URL | Prefilled in Settings as `<dashboard URL>/api/ticktick/auth/callback`; paste the same text into the app's OAuth redirect URL on developer.ticktick.com | Settings → TickTick → App credentials, and the TickTick developer app |
| TickTick access token | Created by Settings → TickTick → Connect TickTick (OAuth sign-in) | Saved automatically |
| Google Calendar secret iCal address, one per calendar | Google Calendar on the web → Settings → your calendar → Integrate calendar → Secret address in iCal format | Settings → Calendar sources → Add source (Test, then Save) |
| Dashboard password (optional) | You choose it | Settings → Security → Require a password |

The `TICKTICK_*`, `ICAL_URLS` and `LOGIN_PASSWORD` variables in `.env.example` are optional first-boot seeds for the same values; placeholder values are ignored.

### First-time setup

1. **TickTick**: at developer.ticktick.com → Manage Apps, create an app. In the dashboard open Settings → TickTick, enter the client ID and secret, copy the redirect URL shown there into the TickTick app's OAuth redirect URL exactly, save, then Connect TickTick.
2. **Google calendars**: Google Calendar on the web → Settings → your calendar → Integrate calendar → copy **Secret address in iCal format**. In the dashboard: Settings → Calendar sources → Add source, paste, Test, Save source. Treat that address like a password. A school account may have this turned off by its admin.
3. Optional: Settings → Security → Require a password.

### Backup

Settings → Backup → Export downloads one JSON file with every setting, all data **and all secrets** (calendar URLs, TickTick credentials and token, login hash). Keep it private. Import validates the file, shows a preview, asks for confirmation, writes a safety snapshot to `data/backups/`, then replaces everything. Restore last snapshot undoes an import.

### MCP endpoint (AI agents)

`POST <dashboard URL>/mcp` is a [Model Context Protocol](https://modelcontextprotocol.io) server (Streamable HTTP, JSON responses, no sessions). It gives an agent 28 tools to read and change sticky notes, Notebook files, Journal entries, TickTick tasks, Quick links and Project status. Both protocol eras are served: `2026-07-28` (no handshake, version in every request) and `2025-03-26` to `2025-11-25` (`initialize` handshake).

- **Turn it on:** Settings → MCP → Create token. The token (`pdmcp_…`) is shown once; only its SHA-256 is stored in `data/secrets.json`. New token replaces it; Turn off deletes it and the endpoint refuses everything.
- **Connect an agent:** send `Authorization: Bearer <token>`. Claude Code: `claude mcp add --transport http dashboard https://<machine>.<tailnet>.ts.net:<port>/mcp --header "Authorization: Bearer <token>"`. Settings shows this line with your URL and token filled in.
- **Tailnet only.** The endpoint answers only requests from Tailscale addresses (`100.64.0.0/10`, `fd7a:115c:a1e0::/48`) or loopback. Behind `tailscale serve` (or the Docker gateway) the client is the right-most `X-Forwarded-For` entry, which the proxy adds itself. In Docker, a direct call to `127.0.0.1:8787/mcp` from the host arrives from the Docker gateway without that header and is refused on purpose: agents on the server use the tailnet URL too. Requests with `Tailscale-Funnel-Request` (Tailscale Funnel) are refused even with a valid token. This relies on the container port staying on `127.0.0.1` as in `docker-compose.yml`: do not publish `8787` on other interfaces.
- The dashboard's own password login does not apply to `/mcp`; the token does. Ten wrong tokens in a row lock the endpoint for a minute.
- Writes go through the same files and revision numbers as the dashboard, so an open dashboard sees an agent's change as "Updated on another device" if both edit the same document at the same moment. Update tools replace a text field as a whole: an agent appends by reading first.

## TickTick: where the build differs from the spec's assumptions

Checked against TickTick's Open API documentation at build time:

- **No refresh token is documented.** The server stores one and uses it if TickTick ever returns one; otherwise, when calls start answering 401, the Tasks widget and Settings show **Reconnect TickTick**.
- **No move endpoint is documented.** Moving a task to another list first tries `projectId` on the update call; if TickTick ignores it, the server re-creates the task in the target list and deletes the original (the task gets a new id).
- **Inbox** is read through `GET /project/inbox/data`; its real id is taken from that response.
- **Matrix rules**: the Open API does not expose the user's Eisenhower Matrix settings. The defaults (High → Urgent & Important, Medium → Not Urgent & Important, Low → Urgent & Not Important, None → Not Urgent & Not Important) are **unverified**; compare them with the Matrix in the TickTick app and adjust Settings → TickTick → Matrix rules.

## Development

Node 20+ is required. `.npmrc` sets `legacy-peer-deps` (npm 10 otherwise fails on vitest peer dependencies).

```sh
npm install
npm run dev          # API on 127.0.0.1:8787 (data in ./data), Vite on :5173 with /api proxied
npm run lint
npm run typecheck
npm test             # unit and API tests (vitest)
npm run build        # web to apps/web/dist, server bundle to apps/server/dist
npm run e2e          # Playwright smoke test against the built app; PW_CHANNEL=chrome uses installed Chrome
```

The smoke test uses every module, reloads, and checks that localStorage, sessionStorage, IndexedDB and cookies are empty.

Notebook open tabs are view state shared by all devices; the last device to change them wins.

## License

[MIT](LICENSE) © 2026 Rhosiqs
