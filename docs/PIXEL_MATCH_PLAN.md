# Pixel-match the app to the Vigil365 design — working catalogue

Tracks the page-by-page reconciliation of the live SPA to the 26-board design
(artifact `43m1iCAgZkzEhsZWDKqwdx`). The design was derived from this app, so most
pages already match; this catalogue records the real divergences and their fixes.

## Method

- Baseline: `e2e/signed-in/screenshots.spec.ts` renders each page on the fake-auth
  stub server (1440×900) and writes a PNG per page.
- Compare each PNG to its board; log divergences below; fix in `styles.css`
  (classes / `[data-inline-style]` rules — **never** raw `style={}`, CSP blocks it)
  and the page JSX, keeping all data wiring. Re-screenshot; tick the row.

## Constraints

- CSP is `style-src 'self'` (Program.cs → SecurityHeaders): inline `style=` does not
  apply in production. All styling lives in `styles.css`.
- Live data stays live; no fabricated data. A board block with no backing API field is
  dropped or shown as the real empty/partial state.
- Keep each page's `*.test.tsx` green and `tsc --noEmit` clean.

## Progress

| # | Page | Route | Board | Status | Notes |
|---|------|-------|-------|--------|-------|
| 1 | Overview | `/#/` | Overview | pending | 3 residual inline styles |
| 2 | Clients | `/#/clients` | Clients | pending | |
| 3 | Alert Queue | `/#/incidents` | Alert Queue | pending | |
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

### 17 — Trends & History (done)
The page carried 26 raw `style={}` blocks plus two `React.CSSProperties` objects
(`thStyle`, `tdStyle`) that do not apply under the production CSP, so the page rendered
unstyled in prod. Fixed: every inline style is now a `.trends-*` class in `styles.css`;
the 7 metric hues come from a `--chart-*` token palette in `:root` (dots keyed by
`data-metric`, chart lines via the SVG `stroke` attribute, both CSP-safe); KPI/chart
card radii moved to `--r-tile`/`--r-card`. All behaviour, text, data, exports and the
print layout are unchanged. Verified: `tsc` clean, `TrendsPage` test green, dev
screenshot matches the pre-change baseline (now also correct under the prod CSP),
and zero raw `style={` remain in the file. No board block needed data the snapshot
API lacks, so nothing was fabricated.
