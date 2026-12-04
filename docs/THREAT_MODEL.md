# Vigil365 — Threat Model

A concise threat model covering trust boundaries, data flows, assets, and the
controls that protect them. Scope is the self-hosted deployment described in
`SECURITY.md`, in both editions: single-organisation, and MSP (one install serving many
client tenants; see "MSP edition" below).

## Assets

| Asset | Sensitivity |
|-------|-------------|
| Graph API credentials (tenant/client ID, client secret/cert) | **Critical** — grant read access to tenant security data |
| Per-client Graph credentials (MSP edition) | **Critical** — one set per client tenant |
| Data Protection key ring | **Critical** — decrypts every secret stored in the database |
| Collected M365 security data (alerts, risky users, devices, sign-ins) | High — reveals security posture |
| Notification secrets (SMTP password, webhook URLs) | High |
| User roles / access assignments | Medium |
| Audit trail | Medium — integrity matters for accountability |

## Trust boundaries

```
[ Operator's browser ] --HTTPS--> [ Reverse proxy / Kestrel TLS ]
                                          |
                                   [ Vigil365 API ]  --app-only token-->  [ Microsoft Graph ]
                                          |
                                   [ SQL database (in-tenant) ]
```

1. **Browser ↔ App** — authenticated user session; should always be HTTPS in
   production. Untrusted input crosses here. The browser talks only to Vigil365 and
   Microsoft sign-in: CSP `connect-src` is `'self'` and the sign-in authority, nothing else.
   Every Microsoft API is called by the server, never by the browser.
   The anonymous `/health` probe returns only `status` and `checkedAt` (and 200/503); the
   database size, version, failing-client count and collection times are shown to signed-in
   users only, and a database error is logged, never returned.
2. **App ↔ Microsoft Graph** — outbound, app-only OAuth2; read-only scopes except
   `AttackSimulation.ReadWrite.All` (no read-only variant exists; the app only reads).
   The only POST starts a Purview audit search (optional `AuditLogsQuery.Read.All`),
   enforced by an allow-list in the Graph client and a test. It goes only to
   `/security/auditLog/queries`, which creates a search job and changes nothing in the
   tenant. There are three searches per tenant, all to that path with that permission:
   Copilot Studio by operation name, Power Platform by record type, and Power Platform
   admin changes by operation name (Graph's record type list has no member for them). Optional
   `InformationProtectionPolicy.Read.All` reads sensitivity label names and settings only
   (no labelled content).
3. **App ↔ Database** — trusted, same-network; transport-encrypted.
4. **App ↔ SMTP/webhooks** — outbound notifications; secrets decrypted in memory
   only at send time.

## Data flows

- The background collector pulls current-state security data from Graph every
  ~15 minutes and persists it to SQL. A read Graph returns only in part is never stored or
  shown as complete: alerts are not resolved from it, the tenant audit log saves nothing and
  retries, trend values it feeds are left empty, and the dashboard card says so.
- The browser SPA reads that data through the API.
- The Purview audit collector (hourly by default) starts the three audit searches above
  and, on a later run, pages their records into `AuditEvents`; activity rules alert on them.
  The Power Platform page shows those events and alerts from Vigil365's own API. It has no
  Microsoft sign-in of its own and Vigil365's app has no Power Platform API access.
- Privileged/mutating actions (acknowledge, snooze, settings, user management)
  are authenticated and, where applicable, role-gated server-side.
- Licence posture (`/api/posture`, `/api/posture/report.html`) reads licences and
  configuration from Graph with GETs only. It writes nothing to the database. The result is held
  in server memory for 5 minutes, keyed by tenant id so one client's posture is never served to
  another. Any signed-in
  user (Viewer and up) can read it and download the client report, which names Conditional
  Access policies and the tenant's licences. Every tenant value in the report is HTML-encoded,
  and the MSP's brand colour is accepted only as `#RRGGBB`.

## MSP edition

One install serves many client tenants. What keeps them apart:

- **Onboarding by admin consent.** The MSP starts onboarding in Vigil365, which builds the
  Microsoft admin-consent link. Its `state` is signed with Data Protection and carries a
  one-time nonce. The `/consented` landing page accepts the reply only for that client
  record, only once, and only if the consenting tenant matches the one recorded for the
  client. A refusal is recorded on the client; a replayed link changes nothing.
- **Per-client credentials.** Graph calls for a client use that client's credentials,
  resolved per request (`TenantGraphCredentials`) and stored encrypted with Data Protection.
- **Data isolation.** Every client-scoped table carries a tenant id. Reads go through a global
  query filter and writes through a SaveChanges guard, both keyed on the request's tenant, so a
  query or write with no tenant throws rather than reaching every client's rows. The only
  cross-tenant path is an explicit `CrossTenant<T>()` call. Isolation is tested on real SQL
  Server and PostgreSQL.
- **Choosing a client.** The browser sends the chosen client in `X-Vigil-Tenant`. The server
  checks the signed-in user may select it, and answers "not found", "inactive" and "not yours"
  the same way so a caller cannot probe for clients.
- **Rollups.** The all-clients views (`/api/tenants/rollup`, `/api/tenants/alerts`) cover only
  the clients the signed-in user may see.
- **API tokens.** A token restricted to one client is pinned to it and may not ask for another.
  An install-wide token must name the client in `X-Vigil-Tenant` on every request. Deactivating
  a client stops its tokens.
- **Anonymous health.** `/health` reports a count of failing clients to signed-in users only,
  and never a client's name.

## Threats & mitigations (STRIDE-aligned)

| Threat | Mitigation |
|--------|-----------|
| **Spoofing** — unauthorised access to the dashboard | Entra ID sign-in with tokens validated by the server and pinned to the install's sign-in tenant; roles enforced server-side; network isolation |
| **Tampering** — modifying data/config | Server-side authorization; read-only Graph (no tenant writes); append-only audit trail |
| **Repudiation** — denying an action | Audit entries capture actor identity from the validated token, and the client IP: behind a reverse proxy, `X-Forwarded-For` is believed only from proxies listed in `ForwardedHeaders:KnownProxies`/`KnownNetworks` (loopback by default), so a caller cannot forge it |
| **Information disclosure** — leaking secrets or data | A Graph page link is followed only over HTTPS to the configured Graph host, so the token is never sent elsewhere; secrets in the database encrypted with ASP.NET Core Data Protection (key ring protected by file permissions); config file with the Graph secret readable only by Administrators and the service; SMTP password and credentials never returned by the API; generic error messages; data stays in-tenant; HTTPS in production |
| **Denial of service** | Self-hosted/internal exposure limits blast radius; Graph 429/503/504 retried a bounded number of times, with each wait capped at two minutes |
| **Elevation of privilege** | Role policies enforced on the server, not just hidden in the UI; last-admin lockout guards |

## Out of scope / assumptions

- The host OS, SQL Server, and network are administered and patched by the operator.
- The Entra app registration is correctly configured with least-privilege
  permissions (read-only except `AttackSimulation.ReadWrite.All`), and is not enrolled
  as a Power Platform management application.
- Vigil365 is **not** a SIEM and does not ingest raw logs; visibility is bounded
  by what Microsoft Graph exposes.
- Physical security and tenant-admin trust are assumed.

## Residual risks

- A compromised Graph credential exposes read access to tenant security data, and
  can create attack simulations (in MSP mode, in every consenting client's tenant) —
  hence credential storage in a vault and rotation are operator responsibilities.
- Copilot and Power Platform alerts depend on Microsoft's audit log. Records can take up
  to 24 hours to arrive, and that Graph returns Power Platform admin records when asked by
  operation name is not yet checked on a live tenant. A missing record means a missed
  alert, not wrong data.
- The Data Protection key ring is protected by file permissions only. Anyone who can read
  both the key folder and the database can decrypt the stored secrets; back the keys up
  separately from the database and restrict both.
