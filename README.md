# NETRIX — Network Intelligence & Advanced Diagnostics Platform

**NETRIX** is a desktop/web network observability application for Windows. It measures Wi-Fi signal, gateway and internet latency, packet loss, jitter, nearby-channel congestion, LAN devices and internet throughput using real operating-system/network measurements — and stores everything in a local SQLite database.

> **Honesty rule:** NETRIX never invents numbers. Every displayed value comes from `netsh`, `ping`, `arp`, `route` or an actual HTTP transfer. Anything Windows will not provide is labelled **Unavailable**.

## Features

| Area | What it does |
|---|---|
| **Overview** | Live SSID/BSSID/band/channel/radio standard, RSSI, link rates, gateway/DNS status, explained 0–100 Health Score, latest speed test |
| **Network Health** | Continuous gateway vs internet pinging, latency charts, jitter & packet-loss calculation, outage log, ad-hoc ping |
| **Connected Devices** | Authorised-subnet ICMP sweep merged with ARP cache, reverse-DNS, MAC vendor identification, first/last-seen history, unreachable tracking, new-device alerts |
| **Topology** | Interactive SVG map (gateway ↔ devices, inferred links), zoom/pan/fit, click-to-inspect |
| **Wi-Fi Analytics** | RSSI history, average & fluctuation (σ), channel distribution from real `netsh wlan show networks` scans, saved-SSID comparison |
| **Speed Test** | Real 10 MB download / 5 MB upload transfer + latency/jitter probes against `speed.cloudflare.com`, with history and % change vs previous run |
| **Smart Alerts** | Weak signal, high latency, packet loss, outages, instability, new devices — deduplicated per incident, notification centre with severity |
| **Security Audit** | Adapter-reported encryption (WPA2/WPA3/open/WEP), gateway/DNS reachability, newly seen devices — with an explicit scope disclaimer |
| **Historical Reports** | Daily/weekly/monthly aggregates, CSV and PDF export, configurable retention |
| **Diagnostic Assistant** | Local rule-based assistant that answers only from collected measurements (no data leaves the machine; no LLM key required) |
| **Settings** | Monitoring interval, interface selection, alert thresholds, theme, notifications, auto-discovery, retention |

## Architecture

```
NETRIX/
├── frontend/            Vite + React + TypeScript + Tailwind + Recharts + Framer Motion + Lucide
│   └── src/
│       ├── lib.ts           API client + types (Unavailable-aware)
│       ├── components/ui.tsx  Cards, gauges, badges
│       └── pages/           pages1 (Overview/Health/Devices/Topology)
│                            pages2 (Wi-Fi/Speed/Security/History/Settings/Assistant)
├── backend/             Node + Express + TypeScript (SSE live stream)
│   └── src/
│       ├── net/parsers.ts   Pure, unit-tested parsing & calculations (netsh/ping/ARP/route, jitter, loss, health score)
│       ├── net/windows.ts   OS measurement layer (execFile netsh/ping/arp/route, subnet sweep)
│       ├── services/        Monitor loop, speed test, security audit, assistant, PDF writer
│       ├── db.ts            SQLite via Node's built-in `node:sqlite` (schema, dedup, retention)
│       └── app.ts           REST + SSE API, static frontend serving
├── electron/main.cjs    Desktop shell: spawns backend, loads packaged UI
└── tests/               Vitest suite (parsers, calculations, DB, API) — mocks live only here
```

**Data flow:** backend monitor tick (default every 5 s) → Wi-Fi snapshot + gateway ping + internet ping + DNS check → health score → SQLite sample + alert evaluation → SSE push to the React dashboard. Device discovery runs on demand and every 5 minutes.

**Health Score (0–100):** weighted mean of the *available* components — Wi-Fi signal 25, gateway latency 20, internet latency 20, packet loss 20, jitter 15. Unavailable components are excluded and named in the UI; if nothing is available the score is shown as Unavailable.

**Speed test methodology:** latency/jitter from 5 HTTPS probes, throughput from timed transfers to Cloudflare's public `__down`/`__up` endpoints (the same endpoints used by the Cloudflare speed test). Results vary with CDN routing and server load; the UI states this.

**Discovery limits:** sweeps only the primary interface's own subnet with bounded concurrency (24), merges the ARP cache, reverse-resolves names, and distinguishes detected vs currently unreachable devices. It does **not** claim an exact router client count, and topology links are inferred, not verified.

## Prerequisites

- Windows 10/11 (measurement commands are Windows-native; parsing tests run anywhere)
- Node.js ≥ 22 (uses the built-in `node:sqlite` module — no native npm builds)

## Install & run (dev)

```bat
cd NETRIX
npm run install:all

:: terminal 1 — backend (default http://127.0.0.1:25841)
npm --prefix backend run dev

:: terminal 2 — frontend (http://127.0.0.1:25840, proxies /api to the backend)
npm --prefix frontend run dev
```

Open http://127.0.0.1:25840.

## Production build & desktop app

```bat
npm run build            :: backend/dist + frontend/dist; backend serves the UI on PORT
npm start                :: node backend/dist/index.js  (PORT env, default 25841)

npm run electron         :: desktop dev (set NETRIX_DEV_URL=http://127.0.0.1:25840 for HMR)
npm run dist:win         :: Windows NSIS installer via electron-builder → release/
```

## Environment variables

See `.env.example`: `HOST`, `PORT`, `NETRIX_EXTERNAL_HOST` (default `8.8.8.8`), `NETRIX_DATA_DIR`, `NETRIX_DB_PATH`, `NETRIX_DEV_URL` (Electron only). No API keys are needed — the assistant is local.

## Tests

```bat
npm test   :: Vitest — parsers, jitter/loss/health calculations, DB dedup/outages,
            :: API (settings clamp, assistant, CSV/PDF export, security), subnet & vendor logic
```

## Troubleshooting

- **“Unavailable” Wi-Fi fields** — `netsh wlan show interfaces` returned no connection or the adapter/driver does not expose RSSI. NETRIX shows this rather than estimating.
- **Channel scan empty** — some drivers/Windows settings block `netsh wlan show networks mode=bssid` (location permission). Reported as Unavailable with an explanatory note.
- **No devices found** — ensure you are on the LAN you want to scan; discovery is deliberately restricted to your own subnet. Try *Rescan* on the Devices page.
- **Speed test failure** — the Cloudflare endpoints were unreachable (offline/DNS). The error is shown; no replacement values are invented.

## License

MIT — see `LICENSE` if present; otherwise all rights reserved by the author for portfolio use.
