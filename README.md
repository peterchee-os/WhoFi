# WhoFi

Who is on the WiFi?

WhoFi is an open-source WiFi identity ledger for coworking spaces, hackathons, events, and guest networks. It helps operators understand which devices are on the network, who they likely belong to, whether they are a guest, registered member, staff device, company device, or known agent host, and how much bandwidth they consume.

The project is intentionally not a Fortune 100 NAC platform. It starts with visibility, progressive identity, and useful alerts before adding enforcement.

WhoFi is not passwordless WiFi onboarding in the MVP. It is passwordless-ready: it can observe and map devices on an existing network today, then later plug into captive portal, Passpoint, iPSK, RADIUS/EAP-TLS, or controller authorization flows when an operator wants access control.

WhoFi should distinguish between:

- `known_agent`: a registered machine/agent host with explicit identity evidence
- `automation_like`: a device whose network behavior looks scripted, bursty, or unusual
- `needs_review`: a device where the signal is not strong enough to classify

WiFi counters alone should not be treated as proof that a device is running AI.

## Core Idea

```text
network observations
-> device ledger
-> progressive profiles
-> guest/member/staff/company/agent context
-> optional coworking/property-system links
-> bandwidth and anomaly visibility
-> optional passwordless onboarding, captive portal, or enforcement
```

## Intended Users

- coworking operators
- flexible office operators
- event/hackathon hosts
- hackathon organizers
- meetup and workshop organizers
- IT teams managing Omada/UniFi/Meraki-style WiFi
- vendors that want to integrate Deskworks, OfficeRnD, Coworks, Yardi, Nexudus, Cobot, Spacebring, or similar systems

## Deployment Modes

WhoFi should support:

- local/demo mode for development, conference demos, and very small operators
- hosted/self-hosted production mode with a persistent database, scheduled collectors, alerts, and optional captive portal
- optional collector mode for networks where the WiFi controller is only reachable from inside the coworking LAN

The current demo app includes device review, company and VLAN match status, a Companies view, source switching for Demo / Omada / Meraki, local CSV roster import, notification settings, provider readiness, usage rollups by location/SSID/AP/company, selectable local snapshot audit history, and optional admin authentication for hosted/live-network use.

Demo devices use fictional companies so the company UI can be reviewed without a live controller. A private registry at `.whofi/company-network-registry.json` is how a deployment maps password-group names and VLANs to companies. See `config/company-network-registry.example.json`. The round "N" badge while `npm run dev` is running is the Next.js development indicator, not part of WhoFi.

## Local Roster Import

Settings includes a CSV/TSV roster importer for development and small-event workflows. Operators can paste rows with columns such as `name`, `email`, `company`, `profile_type`, and `status`, preview the parsed people/companies, then import those people into the active local profile roster. Imported profiles are stored in browser local state with the demo review state, appear in the Profiles tab, count toward the sidebar/profile mix, and can be assigned to devices in the inspector. The Profiles tab can filter Demo vs CSV profiles, export the imported CSV roster, and clear imported CSV profiles; clearing imported profiles also removes local device owner overrides that pointed at those CSV-only profiles. This is a local bridge toward tenant-scoped database-backed identity sync; it is not yet the final hosted identity-provider persistence layer.

Imported and demo profiles also feed local profile-link suggestions. When an unclaimed device hostname appears to match a known person, team, or organization, the ledger and inspector surface the suggested owner, the inspector offers an `Assign Suggested` action, and the Dashboard/Devices views show a Profile Suggestions queue with source filters plus visible-batch assign/ignore/export actions. Ignored false-positive suggestions persist in browser-local review state and can be restored. These suggestions are evidence for operator review, not automatic ownership claims.

The Profiles tab can also export current device owner bindings and import CSV/TSV bindings back into the local review state after a preview/confirm step. The preview shows matched rows and skipped rows before anything is written. Binding import matches devices by `device_id`, `mac`, or `hostname`, and profiles by `profile_id`, `profile_email`, or `profile_name`. This is meant for operator handoff and demo recovery; it is not a replacement for database-backed device/profile binding persistence.

Profiles also supports a JSON operator review package for moving browser-local review work between machines. `Export Package` includes imported CSV profiles, device owner bindings, device status/risk overrides, and ignored profile suggestions. `Import Package` previews importable and skipped rows before merging only valid package state into the current browser/device snapshot. This is a demo and handoff convenience, separate from server-backed snapshot history archives and future database persistence.

## Admin Gate

Demo mode is open by default. Hosted deployments that can reach live WiFi providers should set:

```text
WHOFI_REQUIRE_ADMIN_AUTH=true
WHOFI_ADMIN_PASSWORD=...
WHOFI_ADMIN_SESSION_SECRET=...
```

When enabled, the app shows an admin sign-in screen before exposing the dashboard. Sensitive provider, live snapshot, notification, and local snapshot-history routes also require the signed admin session. `WHOFI_LIVE_DEVICE_SOURCE_TOKEN` remains a separate per-request live snapshot token, useful for an extra operator-controlled gate around real client data.

## Snapshot History

Captured device snapshots append summaries and bounded full captures to a local audit file at:

```text
.whofi/snapshot-history.json
```

Snapshot review policy is stored separately at `.whofi/snapshot-review-policy.json`. Set `WHOFI_SNAPSHOT_HISTORY_PATH` and `WHOFI_SNAPSHOT_REVIEW_POLICY_PATH` to move those files; set `WHOFI_SNAPSHOT_CAPTURE_LIMIT` and `WHOFI_SNAPSHOT_HISTORY_LIMIT` to tune the bounded local retention limits. `POST /api/snapshot-history/capture?source=demo|omada|omada-pp` captures and stores a snapshot, `GET /api/snapshot-history` returns summaries plus retention limits, `PATCH /api/snapshot-history` with `action: "prune"` applies current retention limits immediately, `GET /api/snapshot-history/export?source=all|demo|omada|omada-pp` returns a filtered JSON archive with entries, captures, review policy, review queue, and trends, `POST /api/snapshot-history/import?dryRun=true` validates an archive and returns importable/skipped/duplicate counts without writing, `POST /api/snapshot-history/import` merges a confirmed JSON archive into the bounded local audit store, `GET /api/snapshot-history/trends?source=all|demo|omada|omada-pp` returns timeline metrics, `GET /api/snapshot-history/trends/report?source=all|demo|omada|omada-pp` returns a filtered Markdown trend report, `GET/PATCH/DELETE /api/snapshot-history/review-policy` loads, saves, and resets queue thresholds, `GET /api/snapshot-history/review-queue` returns open capture reviews plus workload counts, `GET /api/snapshot-history/review-queue/report?source=all|demo|omada|omada-pp&severity=all|warning|watch` returns a filtered Markdown queue report, `PATCH /api/snapshot-history/review-queue` bulk-updates reviewed state for selected queue items, `GET /api/snapshot-history?include=captures` includes recent full captures, `GET /api/snapshot-history/{id}?compareTo={baseline_id}` returns one capture plus its delta from either the previous same-source capture or an explicit same-source baseline, `GET /api/snapshot-history/{id}/report` returns a Markdown audit report, `PATCH /api/snapshot-history/{id}` saves a review note and reviewed state, and `DELETE /api/snapshot-history/{id}` removes one stored capture. The Usage tab can filter history by source, show local retention counts, prune local history to current limits, show snapshot trend metrics, export/import source-filtered JSON archives with a required dry-run preview and confirm step, tune/export/import/reset review policy thresholds, filter the review queue by source/severity, bulk-mark visible queue items reviewed, inspect/export/delete/annotate stored captures, choose same-source comparison baselines, review open captures, download Markdown trend, queue, and capture reports, replay a stored capture into the current dashboard, and show saved totals, rollups, top devices, comparison deltas, new/missing device movement, and generated review-signal hints. This is a development/demo bridge toward database-backed, tenant-scoped observation and session persistence; `.whofi/` is ignored by git.

When `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `WHOFI_DEVICE_KEY_SECRET` are set, WhoFi stores shared review state, the company registry, snapshot history, and the snapshot review policy in Supabase. The browser talks to `GET/PUT /api/review-state` instead of keeping that review state only in `localStorage`. Without those variables, demo mode and the `.whofi/` files behave as before. See `db/README.md` for the migration files. Peter applies them to Supabase; this repo does not.

## Repository Principle

This repo must be safe to publish.

Do not commit:

- API keys
- OAuth client secrets
- WiFi controller credentials
- real MAC addresses
- real customer/member/person data
- real internal IP addresses
- private deployment config

Real deployments should inject secrets through environment variables or a private deployment overlay.

## Development

```text
npm install
npm test
npm run lint
npm run build
npm run dev
```

`npm test` runs fixture tests with mocked network calls. `npm run test:ui` runs Playwright against demo mode. Do not put API keys, real MAC addresses, real IP addresses, or real company names in fixtures or screenshots.

## Engineering Docs

Start here:

- [Engineering Overview](docs/engineering/README.md)
- [Product Principles](docs/engineering/01-product-principles.md)
- [System Architecture](docs/engineering/02-system-architecture.md)
- [Data Model](docs/engineering/03-data-model.md)
- [Provider Connectors](docs/engineering/04-provider-connectors.md)
- [Deployment And Config](docs/engineering/05-deployment-and-config.md)
- [Security And Privacy](docs/engineering/06-security-and-privacy.md)
- [MVP Roadmap](docs/engineering/07-mvp-roadmap.md)
- [Prior Art And Competitive Open Source](docs/engineering/08-prior-art.md)
- [Automation And AI-Like Usage Detection](docs/engineering/09-automation-and-ai-detection.md)
- [Notifications](docs/engineering/10-notifications.md)
- [Database](db/README.md)

## Keywords

```text
wifi identity
guest wifi
captive portal
coworking wifi
hackathon wifi
event wifi
drop-in wifi
device ledger
bandwidth tracking
burst detection
automation detection
bot detection
AI agent tracking
agent identity
machine identity
progressive identity
Omada
UniFi
Yardi
OfficeRnD
Deskworks
Coworks
```
