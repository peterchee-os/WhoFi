---
title: WhoFi Meraki Connector and Company UI (Redmond iPSK to Company) - Plan
type: feat
date: 2026-12-07
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# WhoFi Meraki Connector and Company UI (Redmond iPSK to Company) - Plan

## Goal Capsule

- **Objective:** Operators can open WhoFi on a normal laptop screen and see, for every Redmond device, which Thinkspace company it belongs to, based on the Wi-Fi password the device used (Meraki identity PSK) and its VLAN. Random or private MAC addresses no longer block "who's on the network," and mismatches are flagged for review instead of hidden.
- **Means:** Extend the existing read-only Meraki scaffold in `lib/providers/meraki.ts` so it carries `pskGroup` and `vlan` into normalized observations, join them to a private company/VLAN registry, add `meraki` as a device source, and update the existing dashboard UI so company, VLAN and match status are visible, filterable and reviewable (KTD1–KTD10).
- **Authority:** Peter, 2026-12-07 (verbatim): "ok, make sure you're on the mac mini and check to see what is on /.openclaw/workspace-ava/whofi and then /ce-plan for the meraki connector", then "take another pass at the plan so it includes the UI." Peter's standing rule: he approves the plan before any build. The existing Tenant VLAN strategy, section 9 "WhoFi integration contract", is the design baseline. That document is a private site reference and is not part of this repo.
- **Stop conditions:** No code, commits, branches or pushes in this planning step. No Meraki API calls with real credentials. No network changes on Meraki, Aruba, MikroTik or Omada. No writes to Meraki (no iPSK, group policy or SSID changes). Nothing from the private overlay `.whofi/private-docs/` goes into git. Screenshots use demo or fixture data only.
- **Execution profile:** Six small PRs (see Implementation Units). Each merges only after Peter says go.
- **Completion owner:** A later `/ce-work` cloud agent builds it; Ava reviews and merges on Peter's go.

---

## Product Contract

### Summary

WhoFi already has a read-only Meraki client-list scaffold. It fetches `GET /networks/{networkId}/clients`, follows `Link` pagination, and normalizes each client into a `NetworkObservation`. But it drops the two fields that matter for the VLAN rollout: `pskGroup` (the identity PSK name the client authenticated with) and `vlan`. It is also not wired into the dashboard source switcher: `/api/devices` accepts only `demo`, `omada` and `omada-pp`.

Cisco documents that each client row can carry `pskGroup` (the iPSK **name**, never the passphrase) and `vlan`, and that the clients endpoint accepts `pskGroup` and `vlan` filters. Each identity PSK points to a `groupPolicyId`, and each group policy can set a custom `vlanTagging.vlanId`. So Redmond can map device, then iPSK name, then group policy, then VLAN, then company, without guessing from MAC or hostname.

The current UI (demo mode, screenshots taken 2026-12-07 at 1440x900) has a dark sidebar with Dashboard, Devices, Usage, Profiles, Alerts and Settings, four count cards, a Device Ledger table and a Device Inspector side panel. It has no notion of company or VLAN, and several layout problems get in the way of daily use.

### Problem Frame

- Newer phones and laptops randomize MAC addresses, so a MAC alone can't reliably say whose device it is.
- Today WhoFi suggests owners from hostname and roster matches. That is a guess, not an access record.
- The Redmond plan gives each company its own VLAN and its own Wi-Fi password on one shared member SSID (Meraki iPSK without RADIUS). Seattle will do the same with Omada PPSK. Once that is live, the password a device used is the dependable company signal.
- UI problems seen in the demo build:
  - The Device Ledger table has `min-width: 980px` (`.ledger-table` in `app/globals.css`) inside a grid column that is about 728px wide at 1440px (`.content-grid` is `minmax(0, 1.8fr) minmax(320px, 0.9fr)`). The Signal column and the eye-icon Inspect button are off-screen until you scroll sideways.
  - Clicking a row does nothing. Only the hidden eye button (`button[title=Inspect]`) calls `onSelectDevice`.
  - There are no Company or VLAN columns or filters; only a free-text search.
  - The source switch offers Demo / Omada / Omada CLI; no Meraki.
  - Settings shows the Cisco Meraki card as "shape ready" (`lib/integrations/catalog.ts` status `shape_ready`) with only a fake-shape Test, and no `liveTestPath`, even though an admin-gated live route exists.
  - Nothing surfaces unmapped devices or VLAN/password conflicts.
  - There is no favicon (no `public/` folder, so `/favicon.ico` returns 404). The round "N" badge in the sidebar is the Next.js dev indicator, which only appears under `next dev`.

### Requirements

**Observation enrichment**

- R1. Normalized observations carry optional `observedVlan`, `credentialGroup` (the iPSK name / Omada PPSK entry name), `providerSiteId`, `providerNetworkId`, `apId` (stable AP serial or MAC) and `connectionType` (`wired` | `wireless`). Missing stays missing (undefined), never an empty string or zero.
- R2. Observations keep two times apart: `observedAt` (the provider's `lastSeen`) and `collectedAt` (when WhoFi fetched it).
- R3. Demo and Omada observations keep working unchanged; new fields are optional and additive.

**Company mapping**

- R4. A private, gitignored registry maps `(site, credentialGroup)` and `(site, vlan)` to a company key (Yardi company reference) with validity dates. The registry holds names and IDs only, never passphrases.
- R5. Each device gets a company attribution with a status: `match` (iPSK group and VLAN agree), `vlan_only`, `credential_only` (shown as "password group only"), `conflict` (iPSK group and VLAN point to different companies), `unmapped` (no registry entry), or `unknown` (provider reported neither).
- R6. A learned MAC or hostname never auto-assigns a company. Hostname-based suggestions stay separate, lower-confidence evidence.

**Connector fit**

- R7. `meraki` becomes a device source in `/api/devices` and `/api/sessions`, behind the same live-source gate (`WHOFI_ENABLE_LIVE_DEVICE_SOURCES`) and optional token (`WHOFI_LIVE_DEVICE_SOURCE_TOKEN`) as Omada, and behind admin auth when `WHOFI_REQUIRE_ADMIN_AUTH=true`.
- R8. The connector is read-only. It uses GET endpoints only and has no create, update or delete calls.
- R9. Rate limits are respected: 10 requests/second per Meraki organization (burst 30 in 2 s), shared with every other app on that org. On HTTP 429, honor `Retry-After`.

**Security and privacy**

- R10. The Meraki API key comes only from the environment (`MERAKI_API_KEY`), supplied from the 1Password vault "Shared with Grok Bot" at runtime. It is never in git, logs, responses, fixtures or the browser.
- R11. `GET .../identityPsks` returns each iPSK `passphrase` in clear text. The connector must not call it in the normal path. If a later unit needs iPSK metadata, it strips `passphrase` before anything is stored, logged or returned, and a test proves it.
- R12. No real MACs, IPs, company names or member data in git. Fixtures use documentation addresses (`192.0.2.0/24`), locally administered fake MACs (`02:xx:…`) and fictional companies ("Example Tenant A").

**UI**

- R13. **No side-scrolling at laptop widths.** At 1280px and 1440px viewport widths, the Device Ledger shows every column, including status and the inspect action, with no horizontal scrollbar on Dashboard or Devices. Below about 1040px the existing responsive rules may stack or hide lower-priority columns, but the row stays clickable.
- R14. **Row click opens details.** Clicking anywhere on a device row selects it and shows it in the Device Inspector. The row is keyboard reachable (Tab focus, Enter or Space selects), shows a visible focus ring, and carries `aria-selected`. Buttons inside the row keep their own action and don't double-fire.
- R15. **Company and VLAN in the list and inspector.** The ledger gains Company and VLAN columns and a match-status badge with these labels: Match, VLAN only, Password group only, Conflict, Unmapped, Unknown. The inspector shows company, VLAN, password group name (never the password), status, and a one-line reason (for example "Password group says Example Tenant A, VLAN says Example Tenant B").
- R16. **Filters.** Devices can be filtered by company, VLAN, network/SSID and match status, combined with the existing search. Filter state shows as removable chips with a "Clear filters" action, and the count line ("6 current clients") reflects the filtered count.
- R17. **Source switch.** The switch reads Demo / Omada / Meraki (the optional Printing Press bridge stays available but labeled "Omada (CLI)" and shown only when configured). When Meraki is chosen without keys, or the fetch fails, the ledger shows a clear empty or error state ("Meraki isn't set up: API key or network ID missing" or the redacted error) instead of a blank table, and nothing secret is shown.
- R18. **Settings shows real Meraki status.** The Cisco Meraki card shows Configured / Missing key / Missing network ID, the last successful fetch time and device count, and the last error (redacted). A "Test connection" button runs the read-only live check only when an admin clicks it; nothing calls Meraki on page load.
- R19. **Company review queue on the Dashboard.** Next to the existing Profile Suggestions, a "Company review" panel lists Unmapped and Conflict devices (and optionally VLAN only / Password group only), each with Inspect and Ignore actions and a count badge.
- R20. **Company view.** A view lists companies with device count, online count, total usage and status breakdown, and expands to that company's devices. It reuses the Usage tab's rollup panel pattern where it fits.
- R21. **Polish.** Add a favicon. Document that the "N" badge is the Next.js dev indicator, visible only under `next dev`, not part of the product.

### Scope Boundaries

- **In scope:** Redmond Meraki client observations, iPSK/VLAN enrichment, private registry join, `meraki` device source, the UI changes in R13–R21, fixtures and tests (unit and screenshot), docs.
- **Deferred:** Omada PPSK parity for Seattle (same normalized fields and the same UI, separate unit later); durable database persistence and RBAC; scheduled polling/collector jobs; drift alerts; any provisioning (VLAN-09/VLAN-10 in the VLAN strategy); editing the registry from the UI.
- **Out of scope:** Creating or changing iPSKs, group policies, SSIDs or VLANs on Meraki; switch or router changes; showing any Wi-Fi password in the UI.

---

## Planning Contract

### Current state (evidence)

Local copy inspected on the Mac mini: `~/Library/Mobile Documents/com~apple~CloudDocs/Documents/Codex/WhoFI` (iCloud Drive). `~/.openclaw/workspace-ava/whofi` does not exist, and neither does the handoff doc's expected path `~/.openclaw/workspace-dev-ava/WhoFi`. A separate demo clone on Grok Bot's box was used for the UI review.

| Item | State |
|---|---|
| Remote / branch | `origin` = `https://github.com/peterchee-os/WhoFi.git`, branch `main` |
| Commit | `3bd8483` "Align docs with current WhoFi workflow" (2026-08-23 23:17 PT); cloned 2026-09-25 |
| vs GitHub | GitHub `main` = `3bd8483`: same commit, not ahead or behind |
| Uncommitted | `M README.md`, `M docs/engineering/README.md` (VLAN strategy links), `?? docs/VLAN-strategy.md` (2026-09-25) |
| Gitignored | `.whofi/private-docs/VLAN-strategy-Redmond-private.md` (private overlay; not read into this plan) |
| `.env` | none; `.env.example` already lists the `MERAKI_*` names |
| Tests | `package.json` has `dev`, `build`, `lint` only; no test runner |

Existing Meraki code:

- `lib/providers/meraki.ts`: `MerakiClientSnapshot` types `vlan` and `pskGroup`, but `normalizeMerakiClientSnapshot` doesn't copy them. Env-based key, `Link` pagination, error redaction.
- `app/api/observations/meraki/shape/route.ts` (fake fixture) and `app/api/observations/meraki/test/route.ts` (admin-gated live test).
- `lib/providers/config-status.ts`: Meraki readiness from env names.
- `lib/device-snapshots.ts`: `DeviceSource = "demo" | "omada" | "omada-pp"`.
- `db/migrations/0001_initial.sql`: no VLAN or credential-group columns (DB not wired yet).

Existing UI code (all in `app/page.tsx`, about 5,500 lines, plus `app/globals.css`):

| Area | Where | Today |
|---|---|---|
| Source switch | `deviceSourceOptions` (around line 267), rendered in the header | Demo / Omada / Omada CLI; non-demo disabled unless live sources are on |
| Device Ledger | `DeviceLedger` | Columns Device, Owner, Network, Usage, Signal, Inspect; `.ledger-table { min-width: 980px }` inside `.table-scroll { overflow-x: auto }` |
| Inspector | `DeviceInspector` | Owner select, MAC, IP, SSID, AP, usage, last seen, Assign/Reviewed/Watch/Block |
| Dashboard | `DashboardView` | Ledger (compact, 6 rows) + side stack: Inspector, `ProfileSuggestionQueue`, `OwnerMix`, `AlertQueue`, `ActivityLog` |
| Usage | `UsageView`, `UsageRollupPanel` | Rollups by location, SSID, AP |
| Settings | `IntegrationCards` (catalog-driven, shape Test + optional Live), `NetworkProviderStatus` | Meraki card "shape ready", no `liveTestPath`; Network Config shows missing env names |
| Layout | `.content-grid` | `minmax(0, 1.8fr) minmax(320px, 0.9fr)`; breakpoints at 1040px and 720px |
| Favicon | none | `/favicon.ico` 404 |

### Key Technical Decisions

- KTD1. **Use the client list as the source of truth for "which password."** `GET /networks/{networkId}/clients` returns `pskGroup` (iPSK name) and `vlan` per client. This avoids the identityPsks endpoint, which returns passphrases (R11).
- KTD2. **Additive normalized fields.** Add optional fields to `NetworkObservation` (R1, R2) rather than a new type, so Omada and demo consumers are untouched.
- KTD3. **Private registry for company mapping.** A gitignored JSON file under `.whofi/` (default `.whofi/company-network-registry.json`), loaded server-side, maps credential group and VLAN to a company key. A public `config/company-network-registry.example.json` shows the shape with fictional entries.
- KTD4. **Explicit attribution status, no guessing.** Attribution is computed server-side and returned on each `Device` as `companyAttribution`; it is never an automatic owner assignment (R5, R6).
- KTD5. **Config endpoints are optional and cached.** Group policies and SSIDs change rarely; cache for hours, refresh on demand.
- KTD6. **On-demand fetch only.** Data is fetched when the operator loads the source or clicks Test. No background polling.
- KTD7. **Fix the ledger layout by removing the forced width, not by shrinking text.** Drop `min-width: 980px`, merge low-value columns, and let the device cell truncate with a tooltip. Target column set: Device (hostname + MAC/last seen), Company (company + match badge), Network (SSID + VLAN), Usage, Signal. The separate Inspect column goes away because the whole row opens the inspector; a small chevron in the row shows it's clickable. At narrower widths, Owner moves into the inspector (it stays there today too). This keeps the existing `content-grid` proportions.
- KTD8. **Row selection uses a real focusable row.** The `<tr>` gets `tabIndex={0}`, `aria-selected`, `onClick` and `onKeyDown` (Enter/Space), and nested buttons call `stopPropagation`. This is simpler and more accessible than wrapping cells in links.
- KTD9. **Demo data covers every match status.** Extend `lib/demo-data.ts` with fictional companies, VLANs and password groups so the UI can be built and screenshotted without Meraki. Demo mode keeps working without the registry (it ships its own fictional demo registry in code).
- KTD10. **Split new UI into components as it is touched.** `app/page.tsx` is large. New pieces (filters, company badge, company review panel, company view, Meraki status card) go in `components/` files instead of growing `page.tsx`, without a broad refactor of existing code.

### Meraki Dashboard API endpoints used (all GET)

| Endpoint | Purpose | Notes |
|---|---|---|
| `GET /networks/{networkId}/clients` | Client list with `pskGroup`, `vlan`, `ssid`, `recentDeviceConnection`, `lastSeen` | Paginated by `Link`; `perPage` 3–5000; timespan up to 31 days; updated at most every 5 min |
| `GET /networks/{networkId}/groupPolicies` | `groupPolicyId`, `name`, `vlanTagging.vlanId` | Optional cross-check; cache |
| `GET /networks/{networkId}/wireless/ssids` | Member SSID number and auth mode | Optional; setup/verification |
| `GET /networks/{networkId}/wireless/ssids/{number}/identityPsks` | iPSK `name`, `id`, `groupPolicyId` | **Returns `passphrase`.** Avoid; if ever used, strip it (R11) |
| `GET /organizations/{organizationId}/networks` | Confirm the Redmond network id | Optional |

Auth: header `X-Cisco-Meraki-API-Key` (already used) or `Authorization: Bearer`. Use a **read-only** Meraki dashboard admin's API key.

### Mapping flow

```mermaid
flowchart TB
  C[Meraki clients list] -->|pskGroup name| G[Password group]
  C -->|vlan| V[Observed VLAN]
  G --> R[(Private registry)]
  V --> R
  R --> A{Attribution}
  A -->|agree| M[Match]
  A -->|differ| X[Conflict]
  A -->|one side only| O[VLAN only / Password group only]
  A -->|no entry| U[Unmapped / Unknown]
  M --> UI[Ledger, Inspector, Company view]
  X --> Q[Dashboard Company review]
  U --> Q
```

Registry record (shape, fictional values):

```json
{
  "site": "redmond",
  "provider": "meraki",
  "credentialGroup": "example-tenant-a",
  "vlan": "120",
  "companyKey": "yardi-example-a",
  "companyDisplay": "Example Tenant A",
  "validFrom": "2026-12-01",
  "validTo": null
}
```

### UI layout sketch

```mermaid
flowchart TB
  H[Header: search, source switch Demo / Omada / Meraki, token, refresh, export]
  H --> K[Count cards: online, unknown, usage, review signals, + needs company review]
  K --> L[Device Ledger: Device, Company + badge, Network + VLAN, Usage, Signal; filter chips above]
  K --> S[Side stack: Inspector with company, VLAN, password group, reason; Company review; Profile Suggestions; Alerts]
```

### Assumptions

- Redmond MR44s support iPSK without RADIUS and the member SSID will use it. Not verified against the live dashboard.
- Whether client rows report `pskGroup` on the deployed firmware is unverified until a live read-only test with Peter's OK.
- Wired jacks per company sit on Aruba switches, which Meraki doesn't manage. Wired attribution would come from MikroTik DHCP/ARP later.
- Operators use laptops at 1280px or wider; phones are not a target for this work beyond not breaking.

### Risks

- **Passphrase exposure** through identityPsks. Mitigation: KTD1, R11, test.
- **Stale client data** (up to 5 min). Mitigation: show `collectedAt` and provider `lastSeen` (R2) in the inspector.
- **Registry drift.** Mitigation: Unmapped status, validity dates, Company review queue.
- **Shared rate limit.** Mitigation: KTD5, KTD6, admin-only Test, `Retry-After`.
- **Large `page.tsx` edits causing regressions.** Mitigation: KTD10, screenshot checks on every tab.
- **Public repo.** Mitigation: R12, secret scan before every PR.

---

## Implementation Units (later `/ce-work`, after Peter approves)

| PR | Units | What lands | Waits on |
|---|---|---|---|
| PR1 | U1, U2 | Data: VLAN/iPSK fields, test runner, Playwright screenshot harness | Peter's go |
| PR2 | U3 | UI fixes on today's data: no side-scroll, row click, favicon | PR1 merged (needs the screenshot harness) |
| PR3 | U4, U5, U6 | Registry, attribution, demo data, Company/VLAN columns, badges, inspector fields, filters | PR2 merged |
| PR4 | U7, U8 | Meraki source in the switch with empty/error states; Settings Meraki status + admin-only Test | PR3 merged |
| PR5 | U9, U10 | Dashboard Company review queue; Company view | PR3 merged (can run in parallel with PR4) |
| PR6 | U11 | Docs | PR4 and PR5 merged |

### PR1: Observation enrichment and test harness

### U1. Carry VLAN, iPSK group, site/network and AP identity into normalized observations

- **Requirements:** R1, R2, R3, R12.
- **Files:** `lib/providers/types.ts`, `lib/providers/meraki.ts`, `app/api/observations/meraki/shape/route.ts`, `tests/providers/meraki.test.ts`, `tests/fixtures/meraki/*.json`.
- **Approach:** Add optional `observedVlan`, `credentialGroup`, `providerSiteId`, `providerNetworkId`, `apId`, `connectionType`, `collectedAt` to `NetworkObservation`. In `normalizeMerakiClientSnapshot`, copy `vlan` → `observedVlan`, `pskGroup` → `credentialGroup`, `recentDeviceSerial ?? recentDeviceMac` → `apId`, `recentDeviceConnection` → `connectionType`. Keep `observedAt` from `lastSeen`; set `collectedAt` to fetch time.
- **Test scenarios:** both fields present; both missing (undefined, not ""); wired client; two pages via `Link`; 429 with `Retry-After` retried a bounded number of times; error body redaction.
- **Verification:** demo and Omada shape endpoints return the same output as before.

### U2. Test harness (unit and screenshot)

- **Requirements:** R12, R13.
- **Files:** `package.json` (scripts `test`, `test:ui`), `tests/`, `tests/ui/screenshots.spec.ts`, `playwright.config.ts`, `.gitignore` (ignore `test-results/` and screenshot output).
- **Approach:** Unit tests use Node's built-in test runner with mocked `fetch` and fixtures; no network. UI tests use `@playwright/test` (dev dependency) against `next dev` in demo mode with `WHOFI_REQUIRE_ADMIN_AUTH=false` and live sources off. The harness visits each tab at 1280x800 and 1440x900, saves full-page screenshots as CI artifacts (not committed), and asserts layout facts rather than pixel diffs (see Verification Contract).

### PR2: UI fixes on today's data

Waits on: PR1 merged.

### U3. No side-scroll, row click, favicon

- **Requirements:** R13, R14, R21.
- **Files:** `app/page.tsx` (`DeviceLedger`), `app/globals.css` (`.ledger-table`, `.device-table`, `.content-grid` breakpoints), `app/icon.svg` (Next.js app-router icon convention, which also serves the favicon), `tests/ui/ledger.spec.ts`.
- **Approach:** Remove `min-width: 980px` from `.ledger-table`. Rebalance column widths; truncate long hostnames and MACs with ellipsis and a `title` tooltip. Drop the separate Inspect column and make the row the click target (KTD8), with a small chevron icon in the last cell. Keep `.table-scroll` only as a fallback below 1040px. Add `app/icon.svg` with the existing teal "W" mark.
- **Test scenarios:** at 1280 and 1440, `table.scrollWidth <= wrapper.clientWidth` on Dashboard and Devices; clicking a row's hostname updates the inspector heading; Tab to a row then Enter selects it; Space selects it; clicking Assign or an inner button doesn't also change selection; `/favicon.ico` or the icon link returns 200; console has no errors on load.

### PR3: Company mapping in the list, inspector and filters

Waits on: PR2 merged.

### U4. Private company/VLAN registry loader

- **Requirements:** R4, R10, R12.
- **Files:** `lib/registry/company-network-registry.ts`, `config/company-network-registry.example.json`, `tests/registry/*.test.ts`.
- **Approach:** Load from `WHOFI_COMPANY_REGISTRY_PATH` (default `.whofi/company-network-registry.json`, already covered by the `.whofi/` gitignore). Validate shape; reject entries with fields named like `passphrase`, `psk` or `password`. Index by `(site, credentialGroup)` and `(site, vlan)`; honor `validFrom`/`validTo`.

### U5. Company attribution and demo data

- **Requirements:** R5, R6, R12.
- **Files:** `lib/attribution/company-attribution.ts`, `lib/device-ledger.ts`, `lib/types.ts` (`Device` gets optional `companyAttribution { status, companyKey?, companyDisplay?, vlan?, credentialGroup?, reason }`), `lib/demo-data.ts`, tests.
- **Approach:** Compute status per observation server-side from registry lookups. Never fall back to hostname. Extend demo devices with fictional companies (Example Tenant A, Example Tenant B), VLANs and password groups so the demo shows each of the six statuses at least once (KTD9).
- **Test scenarios:** all six statuses; expired registry entry ignored; two registry entries for one VLAN flagged as a registry error; demo snapshot contains every status.

### U6. Company and VLAN columns, badges, inspector fields, filters

- **Requirements:** R15, R16.
- **Files:** `components/CompanyBadge.tsx`, `components/DeviceFilters.tsx`, `app/page.tsx` (`DeviceLedger`, `DeviceInspector`, `DevicesView`, `DashboardView`), `app/globals.css`, `tests/ui/company.spec.ts`.
- **Approach:** Company column shows company name plus `CompanyBadge` (Match green, VLAN only and Password group only amber, Conflict red, Unmapped and Unknown grey; label text always visible, not color alone). Network column shows SSID with "VLAN 120" underneath. Inspector adds a "Company" block: company, VLAN, password group name, status badge, reason line, provider last seen vs fetched time. Filter bar above the ledger on Devices (and a compact version on Dashboard) with selects for Company, VLAN, Network/SSID and Status, shown as removable chips, combined with the existing search; the "N current clients" line shows the filtered count. Filters live in component state and the URL query string so a filtered view can be bookmarked.
- **Test scenarios:** each badge label renders for the matching demo device; filtering by Status=Conflict shows only conflict devices and updates the count; combining Company + SSID filters; Clear filters restores all rows; no horizontal scroll at 1280 and 1440 with the new columns; inspector shows the password group name and never a field called password.

### PR4: Meraki source and Settings status

Waits on: PR3 merged.

### U7. Meraki as a device source, with empty and error states

- **Requirements:** R7, R8, R9, R17.
- **Files:** `lib/device-ledger.ts` (`DeviceSource`), `lib/device-snapshots.ts`, `app/api/devices/route.ts`, `app/api/sessions/route.ts`, `app/page.tsx` (`deviceSourceOptions`, source switch, ledger empty state), `components/SourceEmptyState.tsx`.
- **Approach:** Add `meraki` next to `omada`, using `getMerakiClientFromEnv` and `listMerakiObservations`, behind the same live gate and token; `perPage` around 1000. Source switch labels: Demo / Omada / Meraki, plus "Omada (CLI)" only when `OMADA_PP_CLI_PATH` is configured. Each live button's tooltip explains why it's disabled (live sources off, missing key, missing network ID). If the API returns 409 (missing config) or 502 (fetch error), the ledger shows a `SourceEmptyState` with a plain message and a link to Settings, never a blank table and never the key.
- **Test scenarios:** gate off: Meraki button disabled with tooltip; gate on with no env: 409 renders "Meraki isn't set up: API key or network ID missing"; mocked 502 renders the redacted error; mocked success renders devices with company badges; the API key never appears in any response body (asserted in tests).

### U8. Settings: real Cisco Meraki status and admin-only Test

- **Requirements:** R9, R10, R18.
- **Files:** `lib/integrations/catalog.ts` (Meraki gets `liveTestPath: "/api/observations/meraki/test"`; status driven by config, not a fixed `shape_ready`), `lib/providers/config-status.ts` (add last fetch time, device count, last redacted error, kept in server memory), `app/page.tsx` (`IntegrationCards`, `NetworkProviderStatus`) or `components/MerakiStatusCard.tsx`, tests.
- **Approach:** Card shows one of Configured / Missing key / Missing network ID / Error, plus "Last fetch: 3m ago · 42 devices" or "Never fetched." "Test connection" calls the admin-gated live test route only on click; no request on page load. The fake-shape Test stays as "Test with sample data." Results show counts and status only, never MACs or IPs.
- **Test scenarios:** missing env shows Missing key; loading Settings makes zero calls to the live test route; clicking Test calls it once; error text is redacted; non-admin (when admin auth is on) gets the existing 401 handling.

### PR5: Company review and Company view

Waits on: PR3 merged. Can run alongside PR4.

### U9. Dashboard Company review queue

- **Requirements:** R19.
- **Files:** `components/CompanyReviewQueue.tsx`, `app/page.tsx` (`DashboardView` side stack, metrics), `lib/device-ledger.ts` (review list helper), `tests/ui/company-review.spec.ts`.
- **Approach:** Panel above Profile Suggestions titled "Company review", listing Conflict first, then Unmapped (VLAN only / Password group only behind a "Show partial matches" toggle). Each item: hostname, short reason, Inspect, Ignore. Ignored items persist in the same browser-local review state the app already uses until the database exists. Add a fifth count card, "Needs company review," or fold the count into Review signals (open question 9).
- **Test scenarios:** demo shows the conflict and unmapped devices; Inspect selects the device; Ignore removes it and survives reload; empty state reads "Every device matches a company."

### U10. Company view

- **Requirements:** R20.
- **Files:** `components/CompanyView.tsx`, `lib/session-rollups.ts` (add a by-company rollup next to location/SSID/AP), `app/page.tsx` (navigation item and view), `tests/ui/company-view.spec.ts`.
- **Approach:** New sidebar item "Companies" between Devices and Usage. Each row: company, devices, online, total usage bar (reusing `UsageRollupPanel` styling), and a status breakdown (for example "5 match · 1 conflict"). Expanding a row shows its devices; clicking one opens the inspector. Unmapped and Unknown appear as their own groups at the bottom. Also add "By company" to the Usage tab using the same rollup.
- **Test scenarios:** demo totals per company equal the sum of their devices; expanding shows the right devices; Unmapped group present; no horizontal scroll at 1280 and 1440.

### PR6: Docs

Waits on: PR4 and PR5 merged.

### U11. Update existing docs in place

- **Files:** `lib/providers/README.md`, `docs/engineering/04-provider-connectors.md` (Meraki section), `docs/engineering/05-deployment-and-config.md`, `docs/engineering/06-security-and-privacy.md`, `docs/engineering/11-current-handoff.md` (correct the stale local path), `README.md`, `.env.example` (new names only: `MERAKI_MEMBER_SSID_NUMBER`, `WHOFI_COMPANY_REGISTRY_PATH`).
- **Approach:** Document the iPSK-to-company mapping, the six statuses and what to do about each, the passphrase warning, the registry location, the live-test steps that need Peter's OK, and a note that the round "N" badge is the Next.js dev indicator shown only under `next dev`. Refresh README screenshots from demo data only.

---

## Verification Contract

| Check | Command / method | Applies to |
|---|---|---|
| Lint | `npm run lint` | every PR |
| Build | `npm run build` | every PR |
| Unit tests (fixtures, mocked fetch) | `npm test` | PR1, PR3, PR4, PR5 |
| UI screenshot run | `npm run test:ui`: every tab (Dashboard, Devices, Companies, Usage, Profiles, Alerts, Settings) at 1280x800 and 1440x900, full-page PNGs saved as artifacts | PR2 onward |
| Layout assertions | In the UI run: no horizontal scroll in the ledger (`scrollWidth <= clientWidth`); status column and row chevron visible in the viewport; no console errors; favicon 200 | PR2 onward |
| Behavior assertions | Row click and keyboard select; filters; empty/error states; admin-only Test makes no call on load | PR2–PR5 |
| Regression | Demo and Omada `/api/devices` outputs unchanged apart from new optional fields | PR1, PR3, PR4 |
| Secret scan | grep diff and screenshots' source data for keys, real MACs (`([0-9a-f]{2}:){5}`), private IPs, `passphrase` values | every PR |
| Live read-only smoke test | `/api/observations/meraki/test` with a read-only key, **only after Peter's OK** | after PR4 |

Screenshots are review aids attached to each PR, not committed golden images, so small style changes don't break the build.

---

## Definition of Done

- R1–R21 met or explicitly deferred.
- At 1280 and 1440 widths the ledger needs no side-scrolling, and a row click opens the inspector.
- `meraki` is in the source switch with clear empty and error states; Settings shows real Meraki status; Test runs only on admin click.
- Company, VLAN and match status are visible in list, inspector and Company view, filterable, and Conflict/Unmapped devices appear in the Dashboard review queue.
- Fixtures and demo data are fictional; secret scan clean; no private overlay content in git.
- Abandoned experimental code removed from the diff.
- Docs updated in place.
- Each PR merged only after Peter says go.

---

## Phased checklist

- [ ] Phase 0: Peter approves this plan and answers the open questions.
- [ ] PR1: U1 enrichment + U2 test and screenshot harness.
- [ ] PR2: U3 no side-scroll, row click, favicon.
- [ ] PR3: U4 registry + U5 attribution and demo data + U6 columns, badges, inspector, filters.
- [ ] PR4: U7 Meraki source with empty/error states + U8 Settings status and admin-only Test.
- [ ] PR5: U9 Company review queue + U10 Company view (parallel with PR4).
- [ ] PR6: U11 docs.
- [ ] Live read-only smoke test against Redmond Meraki, only with Peter's OK and a read-only key from 1Password.
- [ ] Later: Omada PPSK parity for Seattle (same UI); database persistence; scheduled collection; drift reports; registry editing in the UI.

---

## Open questions for Peter

1. **Folder:** `~/.openclaw/workspace-ava/whofi` doesn't exist. Work in the iCloud copy, or do a fresh clone into `~/.openclaw/workspace-ava/whofi` (recommended)?
2. **Uncommitted VLAN strategy:** commit `docs/VLAN-strategy.md` and the two README links with this work, leave them, or keep them out?
3. **Registry owner and location:** private `.whofi/` file (recommended), 1Password, or a private repo; and who updates it when companies move in or out?
4. **Meraki API key:** is there a read-only Meraki dashboard admin whose key can go in "Shared with Grok Bot"?
5. **Naming:** will iPSK names follow the VLAN strategy's `MB<MAILBOX_CODE>-<COMPANY_SHORT>-<ROLE>` pattern?
6. **Timing:** build now against fake data (recommended), or wait for the member-SSID pilot? PR2 (layout fixes) is useful either way.
7. **Seattle:** plan Omada PPSK parity now as a follow-on, or separately?
8. **Company names in the UI:** show the Yardi company name, a short name, or the mailbox code?
9. **Review count:** add a fifth count card "Needs company review," or fold it into the existing Review signals card?
10. **Who uses it:** front-desk staff as well as admins? If yes, should the Company view hide MACs and IPs for non-admins?
11. **Omada CLI button:** keep the "Omada (CLI)" option visible when configured, or hide it from the switch entirely and leave it in Settings?

---

## Sources

- WhoFi repo, commit `3bd8483`; `app/page.tsx`, `app/globals.css`, `lib/integrations/catalog.ts`; Tenant VLAN strategy section 9 (private reference, not in this repo).
- Demo-mode screenshots of every tab at 1440x900, taken 2026-12-07 on Grok Bot's box (not committed).
- [Cisco Meraki iPSK without RADIUS](https://documentation.meraki.com/Wireless/Design_and_Configure/Configuration_Guides/Encryption_and_Authentication/IPSK_Authentication_without_RADIUS): iPSK name per client via `pskGroup`.
- [Meraki API v1.34.0 changelog](https://developer.cisco.com/meraki/whats-new/v1-34-0/): `pskGroup` added to clients.
- [Meraki identityPsks API](https://developer.cisco.com/meraki/api-v1/get-network-wireless-ssid-identity-psks/): response includes `passphrase` and `groupPolicyId`.
- [Meraki API rate limits](https://developer.cisco.com/meraki/api-v1/rate-limit/): 10 req/s per organization, 429 with `Retry-After`.


## Approved answers (2026-12-07)

Peter approved the plan with these defaults:

- The company, VLAN, and iPSK registry lives in a gitignored file under `.whofi/` (default `.whofi/company-network-registry.json`). A committed example uses fictional data only.
- Build and test against fixtures and demo data. No live Meraki calls in this build.
- Omada PPSK parity for Seattle is a follow-on, not part of this build.
- iPSK names are expected to follow `MB<MAILBOX_CODE>-<COMPANY_SHORT>-<ROLE>`. Matching uses the registry, not name parsing.
- The UI shows the short company name.
- The company-review count folds into the existing Review signals card. There is no fifth card.
- MACs and IPs stay hidden in the Companies view unless an admin session is active.
- The Omada (CLI) option moves out of the source switch and into Settings.
