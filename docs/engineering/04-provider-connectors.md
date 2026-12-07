# Provider Connectors

Date: 2026-08-23

## Principle

WhoFi core should be provider-neutral. Omada and Yardi are initial connectors, not hardcoded assumptions.

Provider-neutral does not mean one vague generic integration. The durable shape is:

```text
generic connector contracts
+ exact vendor modules
+ normalized output types
```

Each serious provider should have its own module because auth, webhooks, pagination, rate limits, object names, test-connection behavior, and failure modes differ by vendor.

Recommended layout:

```text
lib/integrations/
  network/
    types.ts
    demo/
    omada/
    unifi/
    meraki/
  identity/
    types.ts
    csv/
    yardi/
    officernd/
    deskworks/
    coworks/
    nexudus/
```

The generic contract defines what WhoFi needs. The exact modules handle vendor reality.

## Integration Module Pattern

Each exact integration module should own:

- provider config schema
- auth/client setup
- API calls
- pagination and rate-limit behavior
- normalized output mapping
- test connection
- last test result/status
- webhook endpoint metadata, when supported
- redacted diagnostics
- provider-specific error normalization

Admin UI should follow the same pattern for each production integration:

- collapsed card by default
- enable/disable toggle
- config form
- masked secret inputs
- save action
- test connection action
- last tested timestamp
- last test result and redacted error
- read-only webhook URL/copy action, when relevant

Secrets must be write-only from the UI. The UI may show `saved`, `missing`, or last-four metadata, but never secret values.

Use integration type names with a category/provider convention:

```text
network_omada
network_unifi
network_meraki
identity_csv
property_management_yardi
property_management_officernd
property_management_deskworks
property_management_coworks
property_management_nexudus
```

## Network Provider Interface

Purpose:

Read client/session/bandwidth data and optionally authorize or block devices.

```ts
interface NetworkProvider {
  listSites(): Promise<NetworkSite[]>
  listAccessPoints(siteId: string): Promise<AccessPoint[]>
  listClients(siteId: string): Promise<NetworkClient[]>
  getClientUsage(input: UsageQuery): Promise<ClientUsage[]>
  listAuthEvents?(input: AuthEventQuery): Promise<NetworkAuthEvent[]>
  authorizeClient?(input: AuthorizeClientInput): Promise<AuthorizeClientResult>
  blockClient?(input: BlockClientInput): Promise<BlockClientResult>
}
```

Initial provider:

- Omada
- Cisco Meraki for Redmond

Future providers:

- UniFi
- Aruba/Ruckus via API or CSV
- generic CSV
- demo provider

## Identity Provider Interface

Purpose:

Resolve companies, people, memberships, contracts, passes, and events from coworking/property/customer systems.

```ts
interface IdentityProvider {
  listCompanies(input: SyncWindow): Promise<ExternalCompany[]>
  listPeople(input: SyncWindow): Promise<ExternalPerson[]>
  listMemberships?(input: SyncWindow): Promise<ExternalMembership[]>
  listContracts?(input: SyncWindow): Promise<ExternalContract[]>
  listEvents?(input: SyncWindow): Promise<ExternalEvent[]>
  getPersonByEmail?(email: string): Promise<ExternalPerson | null>
  subscribeWebhooks?(input: WebhookConfig): Promise<WebhookSubscription[]>
}
```

Initial provider:

- Yardi Kube

Conference-relevant providers:

- Deskworks
- OfficeRnD
- Coworks
- Nexudus
- Cobot
- Spacebring
- CSV/manual import

## Omada Connector

Responsibilities:

- list sites
- list access points
- list current clients
- collect client MAC, IP, hostname, SSID, AP name, AP/BSSID MAC, site, traffic counters, first/last seen when available
- collect authentication/accounting events later if Omada/RADIUS configuration exposes them
- optionally authorize captive portal clients
- optionally block/quarantine clients later

### Service Tier Decision

Use the existing **Essentials / Free** Omada organization first.

Omada's organization add flow exposes two paths:

- **Essentials / Free**: includes Omada Network management, site map, quick VLAN configuration, and enough dashboard/client telemetry for WhoFi's first read-only device ledger.
- **Standard / Licensed**: adds SSO login, richer security features, richer captive portal types, WLAN optimization, backup/restore/site migration, maps, and reports.

WhoFi should start on Essentials because the first product goal is visibility:

```text
current clients
-> MAC/IP/name/SSID/AP/site
-> traffic counters
-> unknown/known owner resolution
-> review and alert workflow
```

Do not require a Standard licensed Omada org for MVP. Treat Standard as a later option if an operator needs richer captive portals, licensed reporting, or security controls that Essentials does not expose.

Open spike questions:

- exact best API endpoint for current clients
- whether counters are cumulative or per-session
- whether cloud and hardware controller APIs differ enough to require subtypes
- how to handle rate limits and sessions

Current browser recon notes:

- Shared Chrome has an authenticated Omada Cloud tab for the Thinkspace organization.
- The visible console is the Omada Cloud Management Platform in the US East region.
- The active UI is the Essential Controller experience.
- The org manager showed Thinkspace as `Essentials`; the Add Organization modal showed `Essentials / Free` and `Standard / Licensed`.
- We did not create a new Omada organization. WhoFi should connect to the existing Thinkspace Essentials org first.
- The selected site in the UI was Seattle during recon.
- Client table columns visible in the UI: client name, IP address, authentication type, status, SSID, network, AP/port, download traffic, uptime, and actions.
- The Essential Controller API host discovered from browser storage was `https://use1-api-omada-essential-controller.tplinkcloud.com`.
- The console uses a controller/org path segment before `/api/v2`.
- Browser resource traces confirmed API paths such as `/api/v2/sites/{siteId}/site/workspace`, `/api/v2/sites/{siteId}/dashboard/activeSsids`, and OpenAPI dashboard routes such as `/openapi/v1/{controllerId}/sites/{siteId}/dashboard/active-clients`.
- Fresh Clients-table tracing showed the current Essentials client list route is `POST /openapi/v2/{controllerId}/sites/{siteId}/clients`.
- A saved browser HAR confirmed successful client-list requests use the web-console session convention:
  - no `Authorization: Bearer ...` header on the OpenAPI client request
  - `Csrf-Token` from the Omada login/session token
  - `User-Id` from `/{controllerId}/api/v2/current/user/init-info` when available
  - `X-Requested-With: XMLHttpRequest`
  - `Omada-Request-Source: web-local`
  - body fields: `filters.active=true`, empty `sorts`, `hideHealthUnsupported=true`, `page`, `pageSize`, and `scope=1`
- Earlier bundle recon showed a legacy/alternate current clients path under `/{controllerId}/api/v2/sites/{siteId}/insight/clients`; keep this as a fallback candidate only.
- Live shell probe with the 1Password credentials confirmed `/{controllerId}/api/v2/login` succeeds and returns an Omada token.
- Calling OpenAPI endpoints with an ordinary Bearer token returned Omada authorization failures (`401` / `-44116`). The connector should mimic the console's session headers rather than treating OpenAPI as a plain Bearer-token API.
- After matching the HAR convention, a private live test against the Seattle Essentials site returned current active client observations through WhoFi's normalized Omada route.
- Active-client rows distinguish the client MAC from the AP/BSSID MAC. When validating a known workstation that is "connected to" an AP, the visible Omada value may be the AP/BSSID (`apMac`) rather than the workstation's own client MAC. WhoFi verification anchors therefore support both `client` and `access_point` modes.
- Related actions exist for block/unblock/delete client and past connection/portal-auth history, but MVP should stay read-only.

Expected server-side config:

- `OMADA_SERVICE_TIER`: `essentials` for the free route; `standard` only when intentionally using a licensed org.
- `OMADA_API_BASE_URL`: Essential Controller API host, e.g. regional Omada Essential Controller API base URL.
- `OMADA_CLOUD_PORTAL_URL`: Omada Cloud browser portal origin used as the OpenAPI request origin/referer.
- `OMADA_CONTROLLER_ID`: the Omada controller/org id path segment used before `/api/v2`.
- `OMADA_SITE_ID`: selected site id, such as Seattle or Redmond once mapped.
- `OMADA_SITE_NAME`: optional display name for operator clarity.
- `OMADA_USERNAME` and `OMADA_PASSWORD`: server-side credentials or secret references for the TP-Link/Omada account.
- `WHOFI_ENABLE_LIVE_DEVICE_SOURCES`: must be `true` before live device snapshots return rows.
- `WHOFI_LIVE_DEVICE_SOURCE_TOKEN`: optional lightweight admin token required in `X-WhoFi-Live-Source-Token` for live snapshot requests.
- `WHOFI_VERIFICATION_ANCHOR_KIND`: optional smoke-test anchor mode, `client` or `access_point`.
- `WHOFI_VERIFICATION_CLIENT_MAC`: optional known client MAC or AP/BSSID MAC used only for presence checks.
- `WHOFI_VERIFICATION_CLIENT_LABEL`: optional display label for the smoke-test anchor.

Credential note:

- Thinkspace has a 1Password item named `Omada TPLink Cloud WIFI SEA`.
- That item also stores WhoFi-specific Omada metadata for the Essentials/free route.
- Do not commit values from that item. Use it only for private deployment env injection or local spike work.

## Cisco Meraki Connector

Meraki is a read-only network module. The client list is the source of truth for which identity PSK a device used.

Public Cisco Dashboard API notes:

- `GET /networks/{networkId}/clients` lists clients for a timespan and can include `pskGroup` (the identity PSK name, never the passphrase) and `vlan`.
- Cisco documents that this client data is updated at most once every five minutes.
- `GET /networks/{networkId}/wireless/ssids/{number}/identityPsks` returns each passphrase in clear text. WhoFi does not call it on the normal path. If a payload ever includes `passphrase`, the connector strips it before the value is stored or returned.
- The organization rate limit is 10 requests per second, with a burst of 30 in 2 seconds. HTTP 429 responses are retried a bounded number of times using `Retry-After`.

What a normalized observation carries:

- `observedVlan` from `vlan`
- `credentialGroup` from `pskGroup`
- `providerNetworkId` from `MERAKI_NETWORK_ID`
- `providerSiteId` from optional `MERAKI_SITE_ID`
- `apId` from the recent device serial, or its MAC when the serial is missing
- `connectionType` of `wired` or `wireless`
- `observedAt` from the provider `lastSeen`
- `collectedAt` from the time WhoFi fetched the row

Missing values stay missing. They are not stored as an empty string or zero.

Company join:

- A private registry maps `(site, credentialGroup)` and `(site, vlan)` to a company key. See `WHOFI_COMPANY_REGISTRY_PATH` and `config/company-network-registry.example.json`.
- Attribution is computed when the Meraki snapshot is built. Demo mode uses a fictional registry in code so the UI works without that file.
- Hostnames are not used as a company signal.

Operator flow:

- Choose Meraki in the source switch, or click Test connection in Settings.
- Nothing calls Meraki when the page loads.
- The live test is admin-gated and returns a device count only.
- A live device load uses `perPage=1000` and a one-day timespan. There is no background poller.

Current implementation state:

- normalizer and client live in `lib/providers/meraki.ts`
- shape endpoint: `/api/observations/meraki/shape`
- admin-gated live test: `/api/observations/meraki/test`
- device and session snapshots accept `source=meraki` behind the same live-source gate as Omada
- Settings shows Configured, Missing key, Missing network ID, or Error, plus the last successful fetch
- no production sync scheduler yet

## Yardi Kube Connector

Responsibilities:

- authenticate without exposing keys
- list companies
- list members/people
- list contracts where useful
- list properties/locations
- support modified-since sync where possible
- support webhooks where practical

Useful concepts:

- company id/name/status
- member id/name/email/company/property/status
- contract company/property/move-in/move-out/termination evidence
- property/location mapping

## OfficeRnD Connector

Responsibilities:

- authenticate using operator-scoped client credentials
- store only redacted credential metadata in app-readable config
- test connection without requiring a full sync
- list companies/accounts
- list members/people
- list memberships/plans/contracts when available
- map OfficeRnD locations/floors/resources to WhoFi locations where useful
- support webhook configuration and signing-secret status when available

Expected admin configuration:

- organization/subdomain
- client id
- client secret
- optional webhook signing secret
- enable/disable toggle
- test connection
- last test result/error/timestamp

OfficeRnD should be an exact integration module, not a generic coworking-system config blob.

## Deskworks Connector

Deskworks should be an exact module.

Public recon notes:

- Deskworks publishes integration categories for bookings, door access, mail, payments, printing, WiFi network, and automation.
- Deskworks specifically describes WiFi network integrations that can log member check-ins through network activity.
- Deskworks reporting pages describe member, occupancy, utilization, check-in, day-pass, plan, and revenue reporting.
- Public pages mention an open API, but a complete endpoint reference was not found during initial recon.

Responsibilities:

- authenticate using operator-scoped API credentials when available
- list members/people
- list companies/accounts
- list plans/memberships or usage allowances when available
- list locations/resources where useful
- ingest check-ins or usage records if exposed
- map WiFi/network check-in concepts into WhoFi identity evidence
- support CSV/manual fallback if API access requires vendor enablement

Expected admin configuration:

- API base URL or tenant/org identifier, if applicable
- API key/client credentials, write-only
- enable/disable toggle
- test connection
- last test result/error/timestamp

Deskworks is especially interesting for WhoFi because its product language already connects WiFi activity, check-ins, usage tracking, and billing.

Current implementation state:

- exact normalizer module exists at `lib/integrations/identity/deskworks`
- demo-safe shape endpoint exists at `/api/profiles/deskworks/shape`
- Settings integration card can test the normalized output shape
- no live Deskworks API client, credentials, or production sync yet

## Nexudus Connector

Nexudus should be an exact module.

Public recon notes:

- Nexudus has developer resources for REST API, Public API, Marketplaces API, Environment API, Access Control, Network Bridge, CLI, and SDK.
- Nexudus REST API is described as covering locations, customers, bookings, billing, and related resources.
- Nexudus add-ons use registered application credentials.
- For WiFi entitlement checks, an MVP can either sync members/customers periodically or make a real-time eligibility call during captive portal login.

Responsibilities:

- authenticate through a registered Nexudus app/add-on
- list customers/people
- list companies/teams where available
- list locations
- list plans/memberships/contracts
- list bookings if useful for event/day-pass entitlement
- support real-time member eligibility lookup by email or identifier
- optionally use Network Bridge or access-control concepts later if they help local-controller deployment

Expected admin configuration:

- app key/client id
- app secret/client secret, write-only
- account/location scope
- enable/disable toggle
- test connection
- last test result/error/timestamp

Nexudus is likely one of the cleaner exact modules because the public developer surface is broad and API-first.

Current implementation state:

- exact normalizer module exists at `lib/integrations/identity/nexudus`
- demo-safe shape endpoint exists at `/api/profiles/nexudus/shape`
- Settings integration card can test the normalized output shape
- no live Nexudus API client, credentials, or production sync yet

## Coworks Connector

Coworks should follow the same exact-module pattern as OfficeRnD, Yardi, Deskworks, and Nexudus:

- named module per vendor
- provider-specific config fields
- provider-specific API client
- provider-specific test connection
- shared normalized output types

The shared output is generic; the module implementation is not.

## CSV / Manual Provider

Required for MVP and demos.

Responsibilities:

- import companies
- import people
- import event attendee rosters
- import hackathon attendee rosters
- import hackathon teams/projects
- import device assignments

This is important because many coworking operators and hackathon organizers will not have a clean API on day one.

Current implementation state:

- exact normalizer module exists at `lib/integrations/identity/csv`
- demo-safe shape endpoint exists at `/api/profiles/csv/shape`
- preview endpoint exists at `/api/profiles/csv/preview`
- Settings can preview pasted CSV/TSV rosters, then import parsed people into the browser-local active profile roster
- Profiles can export/clear imported CSV profiles and preview/import device owner bindings for local handoff workflows
- parser supports comma-delimited and tab-delimited input with quoted fields
- no server-persisted production import job yet

## Demo Provider

Required for GWA and local quickstart.

Should provide fake:

- network sites
- access points
- client observations
- guests
- hackathon attendees
- hackathon teams
- event organizers
- companies
- staff devices
- agent hosts
- bandwidth patterns
- alerts

## RADIUS / Certificate Identity Provider

Optional future connector for stronger known-agent identity. This is not required for the coworking/hackathon MVP, but the interface should leave room for it.

Responsibilities:

- ingest authentication success/failure events
- normalize RADIUS usernames or machine identities
- store certificate fingerprint metadata when configured
- map agent/staff/machine identities to devices and profiles
- support revocation/quarantine events where the network provider allows it

This connector should strengthen `known_agent` evidence. It should not be required for ordinary guest WiFi, event WiFi, or passive Omada visibility.

## Connector Output Types

Provider output should normalize into generic shapes:

- `ExternalCompany`
- `ExternalPerson`
- `ExternalMembership`
- `ExternalContract`
- `ExternalEvent`
- `NetworkSite`
- `AccessPoint`
- `NetworkClient`
- `ClientUsage`

Every external record should include:

- provider id
- stable external id
- display name
- status
- raw payload
- last modified if available
