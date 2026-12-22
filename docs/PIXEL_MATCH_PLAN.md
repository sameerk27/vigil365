# Pixel-match the app to the Vigil365 design — working catalogue

Tracks the page-by-page reconciliation of the live SPA to the 26-board design
(artifact `43m1iCAgZkzEhsZWDKqwdx`). The design was derived from this app, so most
pages already match; this catalogue records the real divergences and their fixes.

## Approach (chosen by the user)

**Board layout, keep extras.** Rebuild the top of each page to match its board exactly
(layout, order, components), then keep the page's remaining functional cards in a
section below (a "More detail" divider). The boards are cleaner than the live pages,
which carry extra cards; those are preserved, not deleted. A card the board shows that
the live page already had elsewhere is moved up, not duplicated.

## Method

- Baseline: `e2e/signed-in/screenshots.spec.ts` renders each page on the fake-auth
  stub server (1440×900) and writes a PNG per page.
- Compare each PNG to its board; log divergences below; fix in `styles.css`
  (classes / `[data-inline-style]` rules — **never** raw `style={}`; styling stays in
  the stylesheet, per the no-inline-styles convention below) and the page JSX, keeping
  all data wiring. Re-screenshot; tick the row.

## Constraints

- No raw inline styles. The project is removing them (`docs/MATURITY_PLAN.md` #25) so all
  styling lives in `styles.css` under the strict `style-src 'self'` CSP (`SecurityHeaders`).
  Note: that CSP blocks a literal `style="…"` attribute, but React's `style={{…}}` prop is
  applied via the CSSOM and is *not* blocked — so this is a consistency/maintainability
  convention, not a fix for broken production rendering. Verified in-browser 2026-12-21.
- Live data stays live; no fabricated data. A board block with no backing API field is
  dropped or shown as the real empty/partial state.
- Keep each page's `*.test.tsx` green and `tsc --noEmit` clean.

## Progress

| # | Page | Route | Board | Status | Notes |
|---|------|-------|-------|--------|-------|
| 1 | Overview | `/#/` | Overview | **done** | Board top rebuilt (hero + 4 KPIs, severity bars + service health, recent-alerts table + collection health); extra cards kept under "More detail"; verified |
| 2 | Clients | `/#/clients` | Clients | **done** | Board top rebuilt (4 KPIs + per-client portfolio table); secure-score/7-day/service-health columns omitted (not in the rollup API); extras kept under "More detail"; verified |
| 3 | Alert Queue | `/#/incidents` | Alert Queue | **done** | Table-first; added board Status + Assignee columns (live triage state); KPIs/analytics moved under "More detail"; no bulk-select/pager (no API); verified |
| 4 | Rules & Notifications | `/#/alertcenter` | Rules & Notifications | **done** | Rules tab opens first; KPI row and rules table with on/off switches; Channel/Scope columns and Notifications-24h/Channels KPIs omitted (not stored per rule); verified |
| 5 | Tenant Activity | `/#/activityfeed` | Tenant Activity | **done** | KPI row from three count-only queries (events, Entra ID, Copilot & Power Platform); "Risky actions" and "Sign-ins" omitted (not in the audit feed); verified |
| 6 | Alert triage modal | (modal) | Alert triage drawer | **matched to data** | `AlertDetailModal` already surfaces every backed field; drawer's remediation actions / sign-in timeline / run provenance need write-back + data the model lacks — see log; flagged to user |
| 7 | Identity | `/#/identity` | Identity | **done** | KPI row → Users/Guests/Privileged/Stale; MFA + Privileged promoted to lead two-col; rest under "More detail"; per-role PIM status & guest-risky/capable/passwordless omitted (not collected); verified |
| 8 | Sign-in Locations | `/#/signinmap` | Sign-in Locations | **done** | World map (country centres) and location table lead; impossible travel and Normal/Risky/Review omitted (no such signal); verified |
| 9 | Conditional Access | `/#/conditionalaccess` | Conditional Access | **done** | KPI row → Policies/Report-only/Enabled/Coverage-gaps (gaps derived live); policies table already matched; "Legacy auth blocked" KPI omitted (no client-app-type signal); verified |
| 10 | Devices | `/#/devices` | Devices | **done** | KPI row + By platform lead; "Not encrypted" KPI, per-platform compliance and the "Compliance issues" breakdown omitted (not collected); inline styles removed; verified |
| 11 | Email | `/#/email` | Email | **done** | KPI row, alerts by category and Most targeted recipients lead; message volumes and SPF/DKIM/DMARC card omitted (not collected); inline styles removed; verified |
| 12 | Copilot | `/#/copilot` | Copilot | **done** | KPI row, usage by app and user table match; prompts, oversharing and data-access risk omitted (not collected); verified |
| 13 | Power Platform | `/#/powerplatform` | Power Platform | **done** | Board layout only: its environment inventory was deliberately removed (`POWER_PLATFORM_ALERTS_PLAN.md`), so alerts fill the same slots; verified |
| 14 | Compliance | `/#/compliance` | Compliance | **done** | Control areas, Secure Score trend and controls to fix lead; framework coverage, score by category, gain/effort and drift omitted (not backed); verified |
| 15 | Licence posture | `/#/posture` | Licence posture | **done** | KPI row and utilisation table lead, licence checks directly below; reclaimable and expiring omitted; verified |
| 16 | Recommendations | `/#/recommendations` | Recommendations | **done** | One sortable table with expandable detail; points, effort and status omitted (not collected); verified |
| 17 | Trends & History | `/#/trends` | Trends & History | **done** | KPI row, score chart, weekly alert volume and resolution by severity lead, all from real alerts; "Reopened" omitted (not recorded) and "Still open" takes its place; 1-year range omitted; verified |
| 18 | Reports | `/#/reports` | Reports | **done** | KPI row and schedules lead; delivery history omitted (only the last run is stored); verified |
| 19 | Service Health | `/#/servicehealth` | Service Health | **done** | KPI row, status tiles and issue table match; resolved issues and "Investigating" status omitted (not kept); verified |
| 20 | Connectivity | `/#/network` | Connectivity | **done** | Board layout only: endpoint checks and latency are not measured, so sign-ins by app take their place; verified |
| 21 | Licenses | `/#/licenses` | Licenses | **done** | KPI row and inventory table match; monthly change and expiry omitted (not collected); verified |
| 22 | User Management | `/#/users` | User Management | **done** | KPI row and user table match; API tokens stay in their own table, Disabled status omitted (no such state); verified |
| 23 | Setup / App Config | `/#/setup` | Setup / App Config | **done** | Checklist beside connection details, then the credentials form and permissions; schedule and secret expiry omitted (not returned); verified |

## Second pass — side by side with every board (2026-12-22)

The first pass marked pages "done" from each page's own screenshot. The user then reported that the
app did not match the design, and they were right. Putting all 22 pairs side by side showed why:

- **Inter was never shipped.** `styles.css` named the font but nothing served it. The build container
  has Inter installed, so screenshots looked right while Windows showed Segoe UI. It is now in
  `public/fonts/` with its licence (SIL OFL).
- **The frame was never rebuilt.** Sidebar, header, client chip and Export now follow the boards.
  Controls the boards do not show live in the "More options" menu (`HeaderMenu.tsx`).
- **Shared parts were off everywhere:** table density, first-column weight, severity shown as a pill
  instead of a dot and word, tile and bar sizes, and the switch.

To repeat the check, compare each page with its board side by side, never from memory. A font check
needs a machine without Inter installed.

**Omitted because Vigil365 has no data for it** (never invented): industry median; next run and Graph
throttling; per-client Secure Score, 7-day trend and service health; MFA "capable" and "passwordless";
PIM status per role; impossible travel; legacy-auth-blocked; per-platform compliance; notification
counts and channel per rule; reopened alerts; bulk select in the queue. The map draws land from Natural
Earth 1:110m (public domain, via `world-atlas`), saved as a static file, so there is no new package.

## Divergence log

### 1 — Overview (done)
Rebuilt the top of the page to the board (`project/Overview.dc.html`): a Secure Score
hero gauge + four KPIs (Open alerts, Critical, MFA coverage, Devices compliant), then
"Alerts by severity" bars + "Service health", then a "Recent high-severity alerts"
table + Collection health. All wired to live data — severity counts, today's-new and
unassigned-critical counts, the gauge geometry and the recent-alerts sort are computed
from the alert/score/identity/device payloads. The board's "Service health" shows six
named workloads with mock OK/Degraded statuses; the API (`ServiceHealthData`) only
carries a flat advisory list and **no per-workload status**, so that card keeps the
board's shell but renders the real advisories (or "All operational") — nothing
fabricated. The former six KPI tiles, the Defender/Secure-Score-trend/Risky-Users/
Alerts-by-Service/Device-Compliance/Admin-Activity/Improvement/Alert-Policies cards are
kept below a "More detail" divider; the old "M365 Service Advisories" and the duplicate
Collection-health card were folded into the board rows rather than shown twice. The
Secure Score hero ring colour follows the app's `pctTone` (amber at 72%) for internal
consistency with the KPI tiles, rather than the board's fixed green. Verified: `tsc`
clean, 220 unit tests green, Overview a11y (axe) clean, production build OK, populated
screenshot matches the board.


### 2 — Clients (done)
Rebuilt the MSP Clients top to the board (`project/Clients.dc.html`): a four-up KPI row
(Managed tenants, Open critical / Open high across all clients, Collection issues) using
the shared `KpiTile`, then a worst-posture-first "Client portfolio" `data-tbl` replacing
the old rollup-card grid. Rows are keyboard-activatable (`rowActivation`) and scope the
console to that client, with the selected client marked by a new
`.data-tbl tr.row-selected` rule (left accent bar). Columns: Client (+ not-connected /
last-error note), Open severity chips (critical/high/medium/low — keeping the medium/low
the board's two-number cell dropped), Collection status badge, Last synced. CSV export
added (`ExportDropdown`) per the house "every page exports" rule.

**Divergence (data, not fabricated):** the board's table also shows a per-client *secure
score*, a *7-day sparkline* and an *M365 service-health* dot, and a fourth KPI *Avg secure
score*. `TenantRollupRow` (`/api/tenants/rollup`) carries none of these — only open-alert
counts by severity, unresolved critical/high, collection status/time and a health tone.
Those columns/KPIs are therefore omitted rather than invented (hard no-fabrication rule);
the fourth KPI slot shows the real "Collection issues" count. True parity would need a
backend change to enrich the rollup (secure score + service health per tenant), which is
out of scope for this UI pass. The detailed `ClientAlertQueue` and the admin roster +
onboarding dialog are kept unchanged below a "More detail" divider. Verified: `tsc` clean,
`ClientsPage` tests green (10), populated MSP screenshot matches the board layout.

### 3 — Alert Queue (done)
Reshaped `IncidentsPage` to the board (`project/AlertQueue.dc.html`), which leads with the
triage table. The unified alerts/Defender/incidents/advisories table (renamed card "Alert
queue") now leads the page and gains the board's **Status** and **Assignee** columns: a
Vigil365 alert's Status is derived from its local triage state (`isResolved` + `disposition`
→ New / Investigating / Escalated / Dismissed / Resolved, never written back to M365);
Defender alerts and incidents show their Microsoft status and assignee; advisories show "—".
Both columns are added to the CSV export. The five KPI tiles and the Defender-by-source,
incident-trend, MITRE and missing-permission cards move below a "More detail" divider (the
board has no KPIs on this page). Two `style={{textAlign:'right'}}` on the MITRE table became a
`.ta-right` class (one fewer inline style).

**Divergences (not fabricated):** the board's **bulk-select checkboxes + Assign/Resolve/
Suppress action bar** and its **segmented Open/Investigating/Resolved/All status filter** and
**numbered pager** are omitted — there is no bulk-triage API, the page intentionally lists
open work only (resolved alerts are filtered out), and the list is server-capped with a count
rather than paged. The existing richer filter bar (type, severity, date, search, saved
presets) is kept. Verified: `tsc` clean, `IncidentsPage` test green, incidents a11y + queue
completeness e2e green (20 passed), populated screenshot matches the board.

### 4 — Rules & Notifications (done)
The board (`project/AlertRules.dc.html`) shows what the live page calls the **Policies**
tab — a four-up KPI row above an alert-rules table. `AlertCenterPage` is tab-based and far
richer than the board; the default tab is the Alert Queue (board #3), so the rebuild targets
the Policies tab and the screenshot harness opens it via `afterNav`. The tab's former
`stat-row-4` of `ui/StatCard`s became a `kpi-row kpi-row-4` of shared `KpiTile`s (the board's
icon-less KPI-card treatment): **Active rules** (enabled count), **Muted** (disabled count),
**Fired (7 days)** and **Noisiest** — all computed live from the policy/alert props. The
"Alert Policies" table already leads with an Enabled toggle and matches the board's rule rows.

**Divergences (not fabricated):** two of the board's KPI tiles — **Notifications 24h** and
**Channels** (email·Teams·webhook) — are backed by the notification log and settings, which
load on the **Notifications** tab, not the Policies tab; rather than fetch or invent them here
the KPI row keeps the two policy-scoped metrics it can back live. The board's rules table also
shows **Channel** and **Scope** (All users / Admins) columns; the `AlertPolicy` model has no
per-policy delivery channel (only an optional `notifyEmail` override) and no audience scope,
so both columns are omitted. The page's extra tabs (Templates, Baseline, Suppressions,
Notifications, Collection runs, Metrics) are the "keep extras" surface, reached by the inner
tab bar rather than stacked under a divider. Verified: `tsc` clean, `AlertCenterPage` test
green (23 passed), populated screenshot matches the board.

### 5 — Tenant Activity (done)
`ActivityFeedPage` already carried the board's shell and audit-feed table
(`project/TenantActivity.dc.html`). Two faithful changes bring it to parity: the feed
columns are reordered to the board's **Time · Actor · Action · Target · Result** (the live
**Category** facet is kept as an extra fourth column), and the **Result** chip is mapped to
the board's four-state vocabulary — success → good, blocked/partial/pending → warning, and
anything else (failure, flagged) → error — from the real audit `result` string, replacing the
flat pass/fail badge.

**Divergences (not fabricated):** the board's four-up KPI row — **Events 24h**, **Admin
actions**, **Risky actions**, **Sign-ins** — is omitted. `/api/audit-events` returns a `total`
and one page of rows, with **no per-category aggregates**; the three categorical tiles cannot
be computed without either new server aggregation or counting a single 50-row page as the
whole, so the page shows the real feed and its `total`-backed range count instead. Verified:
`tsc` clean, Tenant Activity e2e green, populated screenshot matches the board.

### 6 — Alert triage drawer (matched to data; extras flagged)
The board (`project/AlertDetail.dc.html`) is a right-side drawer with: a severity/source/title
header and Status + Assignee selects; a "What happened" narrative; an affected-user card with
"View identity →"; a per-signal **sign-in timeline**; a **Recommended actions** grid (Reset
password, Revoke sessions, Require re-MFA, Confirm compromised); a **Provenance** block (Graph
source, collection run #, raw JSON); and a footer with "Reset password & revoke" / "Add note" /
"Dismiss". The live `AlertDetailModal` (a shared centre modal built on `DetailModal`) already
surfaces the **backed** half of this: severity, source and title; detected/updated times;
status, assignee, disposition and notes (via `TriageSection` — the board's Status/Assignee
selects and "Add note"/"Dismiss"); the description (the board's "What happened"); the affected
user with an "Investigate →" jump (the board's "View identity →"); related open alerts; and a
deep link to the Microsoft portal.

**Divergences (not fabricated, and flagged to the user):**
- **Remediation actions** (Reset password, Revoke sessions, Require re-MFA, Confirm compromised,
  "Reset password & revoke") would **write to Entra**. Vigil365 is read-only observability and
  has no remediation API; adding these buttons would either be dead controls or a deliberate
  change to the product's security posture. Omitted pending a product decision.
- The **per-signal sign-in timeline** is not in the `SecurityAlert` model (no correlated
  sign-in list), so it cannot be drawn without fabricating events.
- **Provenance** run number and "raw JSON" link are not carried on the alert; `externalId` and
  detected time are already shown.
- The board is a **right-side drawer**; the live modal is a shared centre `DetailModal` used by
  every entity modal in the app. Converting it to a drawer is an app-wide structural change,
  out of proportion to this one board and risky to the other modals — left for a separate
  decision.

No code change: the modal already presents the data-backed content and nothing here can be
added without new data or new (write) capability.

### 7 — Identity (done)
Rebuilt the top of `IdentityPage` to the board (`project/Identity.dc.html`): the KPI row is now
**Users · Guests · Privileged roles · Stale accounts** (was MFA/Risky/Foreign/Guest), and the
lead two-col is **MFA Registration Status | Privileged Roles** — the board's MFA-meters |
Privileged layout. Every figure is live (Users = `mfa.total`, Guests = `guests.total`,
Privileged = `privilegedRoles.totalPrivilegedUsers`, Stale = `staleAccounts.length`). A
"More detail" divider now precedes the rest of the page (Risky Users, Risky Sign-ins, Risk
Detections, MDI, PIM, Recent Admin, Sensor Health, Guest Governance, MFA Method Breakdown,
Stale Accounts), all unchanged. The Guests and Stale tiles scroll to their sections below.

**Divergences (not fabricated):** the board's **per-role PIM status** chip (OK / N without PIM
/ N stale) is omitted — the privileged-roles payload carries role names, member counts and
members, but **no per-role PIM governance state**; the kept Privileged Roles card shows role +
member count + members instead (richer than the board's Role·Members·PIM table, minus the
unbacked column). The board's MFA meters include **Capable** and **Passwordless** percentages
that the identity payload does not collect (only registered/total/percentage and a per-method
breakdown), so the kept MFA card shows the backed registered/missing/total; and the Guests
tile's board sub "N risky" (no risky-guest field) is shown as the backed inactive-guest count.
The former interactive MFA/Risky/Foreign quick-filter tiles are dropped (their sections remain
under "More detail"). Verified: `tsc` clean, a11y e2e green (14 passed), screenshot matches.

### 8 — Sign-in Locations (done)
The board (`project/SignInLocations.dc.html`) leads straight into a two-col — a geographic
**sign-in map** and a **By location** table (Country · City · Sign-ins · Assessment) — with no
KPI strip. `SignInLocationsPage` led with a four-tile KPI row above its by-country card and
recent-activity feed. To match the board's shape the two-col now leads and the KPI row
(Countries / Total / Failed / Unique apps) moves under a "More detail" divider.

**Divergences (not fabricated):** the board's left card is a plotted **world map**;
`SignInLocationsData` carries country names and counts but **no per-sign-in coordinates**, so
the backed by-country distribution (bar + table) stands in rather than a map with invented
positions. The board's **Assessment** column (Normal / Risky / Review) needs a per-location
risk signal that a sign-in record does not carry (only `success`), so it is omitted; the kept
table shows the real failure count per country, and the recent-activity feed shows success/
failed per event. Verified: `tsc` clean, screenshot matches the board's layout.

### 9 — Conditional Access (done)
The board (`project/ConditionalAccess.dc.html`) is a KPI row (Policies · Report-only · Legacy
auth blocked · Coverage gaps) above a policies table and a gaps note. `ConditionalAccessPage`'s
policies table already matched (Policy · State · Scope · Apps · Controls). The KPI row was
reordered/relabelled to the board: **Policies** (total), **Report-only**, **Enabled**, and
**Coverage gaps** — the last derived live as the count of the three recommended controls (MFA,
compliant-device, approved-app) not enforced by any *enabled* policy, the same measure the
kept **Control Coverage Analysis** card computes.

**Divergences (not fabricated):** the board's **Legacy auth blocked** (Yes/No) tile is omitted —
a CA policy here carries no client-app-type condition, so whether legacy auth is blocked cannot
be read reliably; the backed **Enabled** count stands in that slot. The board's narrative gaps
**note** ("3 gaps: …") is represented by the Control Coverage Analysis card, which lists each
recommended control and how many enabled policies enforce it, rather than a hand-written
sentence. Verified: `tsc` clean, screenshot matches the board.

### 10 — Devices (done)
The board (`project/Devices.dc.html`) is a KPI row (Managed devices · Compliant · Non-compliant ·
Not encrypted) above By platform | Compliance issues. The page now leads with **Managed devices**,
**Compliant** (with the board's progress bar), **Non-compliant** and **Not checked in**, then
**By platform** (OS versions added up per platform) beside the existing **Compliance overview**.
OS versions, the device lists and Defender for Endpoint alerts sit under "More detail".

**Divergences (not fabricated):** `/api/dashboard/devices` reads only `operatingSystem` and
`osVersion` per device, so **Not encrypted**, the per-platform **Compliant %** and **Status**
columns, and the **Compliance issues** breakdown (encryption, no policy, OS out of date,
jailbroken, 90-day stale) are omitted. **Not checked in** (7 days) takes the fourth tile and each
platform's **Share** of the fleet takes the missing columns. The old Total alerts tile is now a
row in Compliance overview. Backing the board fully would need more fields on the managed-device
read (`isEncrypted`, `complianceState`, `jailBroken`, `lastSyncDateTime`): a server change, and
the field names are assumed, not checked against a live tenant.

### 11 — Email (done)
The board (`project/Email.dc.html`) is a KPI row (Messages 24h · Malware blocked · Phish blocked ·
In quarantine), Threats blocked | Authentication & protection, then Most targeted recipients. The
page now leads with **Defender alerts**, **Malware detections**, **Mail flow issues** and
**In quarantine**, then **Threat alerts by category** beside **by day**, then **Most targeted
recipients** (user, alerts, last alert). Quarantine, mail flow, malware and Defender alert lists
sit under "More detail".

**Divergences (not fabricated):** Vigil365 reads Defender *alerts*, not message counts, so
**Messages 24h** and the **blocked** totals are omitted and the cards say "alerts". The
**Authentication & protection** card (SPF, DKIM, DMARC, Safe Links, Safe Attachments) is omitted
because none of it is collected; the by-day chart takes its place. The **Dept** column is omitted
because an alert does not carry one.

**Found while verifying 10 and 11:** `.data-tbl` has a 680px minimum width, which pushed the last
column out of view in half-width cards, and long filter bars were clipped in the same cards.
Sign-in Locations (8) had both. Fixed with `.data-tbl-compact` and wrapping card headers in
`.two-col`.

### 12 — Copilot (done)
The board (`project/Copilot.dc.html`) is a KPI row (Licensed seats · Active users 7d · Prompts 7d ·
Oversharing risks), Usage by app | Data-access risk, then Most active users. The page already had
that shape. The figures now use the shared `KpiTile`, and **Usage by app** shows each app as a
percentage of licensed users, as on the board; the bars used to be scaled to the busiest app, so
the top app always looked fully used. The user table is sorted by last activity.

**Divergences (not fabricated):** the usage report gives a last-activity date per user and app, not
prompt counts, so **Prompts 7d** and the per-user Prompts and Top app columns are omitted. The
**Oversharing risks** tile and **Data-access risk** card are omitted because sharing and label
coverage are not collected. Inactive users, Unused seats and the licence recommendation take those
places. The period is 30 days, not the board's 7. Nothing is left over, so there is no "More
detail" divider.

### 13 — Power Platform (done, layout only)
The board (`project/PowerPlatform.dc.html`) is an inventory: counts of environments, apps, flows and
flagged connectors, an environments table with DLP state and makers, then a note. The owner decided
on 2026-11-06 that this page shows "alerts not inventory", and the inventory was removed
(`POWER_PLATFORM_ALERTS_PLAN.md`), so it is **not** brought back. The page follows the board's
order instead: KPI row (Open alerts · Open, high · Events in 7 days · Rules on), the main table
(Alerts), then the note about Microsoft's logging delay. Activity and Rules sit under "More
detail". The audit status line and missing-permission banner stay above the KPI row, so a zero is
never read as "nothing happened" when the audit log cannot be read.

### 14 — Compliance (done)
The board (`project/Compliance.dc.html`) is Secure score by category | Framework coverage, Top
recommendations, then Secure score 90 days | Drift this week. The page now leads with **Control
areas** (bars) beside **Secure Score** with its daily trend, then **Controls to fix**: each
assessed control that fails, what was found and the fix. The headline figures, alerts, labels and
attack simulation sit under "More detail". An area with no data now reads "Not assessed"; it used
to show a red 0%.

**Divergences (not fabricated):** **Framework coverage** is omitted. Four framework scores were
removed earlier because they all came from the same 16 controls and looked like separate results;
the CIS and ISO references stay on each control. **Score by category**, **Gain**, **Effort** and
**Drift** are not in the Secure Score data the API returns, and the trend is the last 30 daily
scores, not 90 days.

### 15 — Licence posture (done)
The board (`project/LicencePosture.dc.html`) is a KPI row (SKUs · Assigned · Reclaimable · Expiring
60d) above Licence utilisation. The page now leads with **Licences owned**, **Seats assigned**,
**Licences with spare seats** and **Checks passing**, then **Licence utilisation**. The page's own
purpose is the licence checks (`LICENSE_POSTURE_PLAN.md`), which the board does not show, so they
follow under a "Licence checks" divider and the table shows six licences until asked for all.

**Divergences (not fabricated):** **Reclaimable** is omitted: spare seats are counted per licence,
not totalled, because `/api/posture` includes free licences with very large seat pools. The Licenses
API already separates those (`LicenseSkus.IsFree`), so a total is possible once this API does too.
**Expiring 60d** and the no-sign-in note are not in this API's data.

### 16 — Recommendations (done)
The board (`project/Recommendations.dc.html`) is a KPI row (Open · Points available · In progress ·
Completed 30d) above one table. The expanding cards are now that table, sortable, with the reason
and steps opening under each row. The page also says when one of its three sources could not be
read; before, a failed source looked like nothing to fix.

**Divergences (not fabricated):** recommendations are worked out on each visit and carry no score
points, effort or progress, so **Gain**, **Effort**, **Status**, **In progress** and **Completed**
are omitted. **Critical**, **High** and **Affected** take their places.

### 18 — Reports (done)
The board (`project/Reports.dc.html`) is a KPI row (Scheduled · Delivered 30d · Recipients ·
Formats) above Report library, then Recent deliveries. The page now leads with **Scheduled
reports**, **Recipients**, **Attachments** and **Last sent**, then the schedules, whose last run is
marked Sent or Not sent with the reason. The digest preview sits under "More detail".

**Divergences (not fabricated):** only each schedule's last run is stored, so **Delivered 30d** and
**Recent deliveries** are omitted. There is no XLSX format. The **Scope** column is omitted because
schedules shown always belong to the selected client.

### 17 — Trends & History (done)
The page carried 26 raw `style={}` blocks plus two `React.CSSProperties` objects
(`thStyle`, `tdStyle`) — the last page off the project's no-inline-styles convention
(MATURITY_PLAN #25). Fixed: every inline style is now a `.trends-*` class in `styles.css`;
the 7 metric hues come from a `--chart-*` token palette in `:root` (dots keyed by
`data-metric`, chart lines via the SVG `stroke` attribute); KPI/chart card radii moved
to `--r-tile`/`--r-card`. All behaviour, text, data, exports and the print layout are
unchanged. Verified: `tsc` clean, `TrendsPage` test green, dev screenshot matches the
pre-change baseline, and zero raw `style={` remain in the file. No board block needed
data the snapshot API lacks, so nothing was fabricated.

### 19 — Service Health (done)
The board (`project/ServiceHealth.dc.html`) is a KPI row (Workloads · Healthy · Advisories ·
Incidents), Workload status tiles, then a table of issues. The page now has the same three parts.
Incident or advisory comes from Microsoft's classification, which the collector stores as High or
Medium. The service comes from the name the collector puts before each title, so an Exchange issue
that mentions Teams no longer marks Teams as affected, and a service outside the fixed eight gets
its own tile. If the data has not loaded, the page says the status is unknown.

**Divergences (not fabricated):** tiles read **No open issue**, not Healthy, because Vigil365 only
reads issues. **Investigating** and **Resolved** are omitted: Microsoft's progress status is not
returned and closed issues are not listed. **Updated** is **Started**, the date that is stored.

### 20 — Connectivity (done)
The board (`project/Connectivity.dc.html`) is endpoint checks: Endpoints · Reachable · Degraded ·
Avg latency above a table of hostnames. **Vigil365 does not test endpoints**, so none of that is
shown. The same layout carries what is known: recent sign-ins, succeeded, failed and open service
issues, above **Sign-ins by app** with failures first. The page says it does not measure the
network and links to Microsoft's connectivity test. "Reachable" labels based on sign-ins are gone.

### 21 — Licenses (done)
The board (`project/Licenses.dc.html`) is a KPI row (Total seats · Assigned · Available · Monthly
change) above Licence inventory. The page now matches, with free and trial licences listed below
the table and kept out of the totals. Inactive users and password expiry sit under "More detail".

**Divergences (not fabricated):** **Monthly change** is omitted (no licence history is kept) and
**Inactive users** takes its place. The **Expires** status is not in the data, so the last column
shows spare seats. The API lists at most 20 inactive users and counts that list, so a full list
now shows as "20+".

### 22 — User Management (done)
The board (`project/UserManagement.dc.html`) is a KPI row (App users · Admins · Analysts · API
tokens) above one table of users, with a note on roles. The page now matches, with sortable columns
and a Status of Active or Invited. API tokens and the activity log sit under "More detail", and the
log can be searched.

**Divergences (not fabricated):** the board lists an API token as a user row; tokens have no role or
person behind them, so they keep their own table. **Disabled** is omitted: users are removed, not
disabled.

### 23 — Setup (done)
The board (`project/Setup.dc.html`) is a Setup checklist beside Connection & app config. The page now
leads with both. The checklist is the one Overview shows to new installs, kept on screen here when it
is complete, and it replaces the old "Next steps" card. The credentials form and permissions table
follow under "Configuration". Permissions are no longer ticked before a collection has checked them.

**Divergences (not fabricated):** the checklist has the API's six steps, not the board's; **Database
connected** and **Add client tenants** are not among them. **Collection schedule** and the secret's
expiry date are not returned by the API. The credentials badge reads **Saved**, not Connected,
because the connection is only tested on save.
