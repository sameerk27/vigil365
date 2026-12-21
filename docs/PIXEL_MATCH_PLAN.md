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
| 4 | Rules & Notifications | `/#/alertcenter` | Alert Queue (rules) | pending | 6 residual inline styles |
| 5 | Tenant Activity | `/#/activityfeed` | Tenant Activity | pending | |
| 6 | Alert triage modal | (modal) | Alert triage drawer | pending | `AlertDetailModal` |
| 7 | Identity | `/#/identity` | Identity | pending | |
| 8 | Sign-in Locations | `/#/signinmap` | Sign-in Locations | pending | |
| 9 | Conditional Access | `/#/conditionalaccess` | Conditional Access | pending | |
| 10 | Devices | `/#/devices` | Devices | pending | 3 residual inline styles |
| 11 | Email | `/#/email` | Email | pending | |
| 12 | Copilot | `/#/copilot` | Copilot | pending | already on `ui/` |
| 13 | Power Platform | `/#/powerplatform` | Power Platform | pending | already on `ui/` |
| 14 | Compliance | `/#/compliance` | Compliance | pending | |
| 15 | Licence posture | `/#/posture` | Licence posture | pending | |
| 16 | Recommendations | `/#/recommendations` | Recommendations | pending | |
| 17 | Trends & History | `/#/trends` | Trends & History | **done** | 26 inline styles hoisted; `--chart-*` palette; zebra history table; verified |
| 18 | Reports | `/#/reports` | Reports | pending | |
| 19 | Service Health | `/#/servicehealth` | Service Health | pending | |
| 20 | Connectivity | `/#/network` | Connectivity | pending | |
| 21 | Licenses | `/#/licenses` | Licenses | pending | |
| 22 | User Management | `/#/users` | User Management | pending | |
| 23 | Setup / App Config | `/#/setup` | Setup / App Config | pending | |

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
