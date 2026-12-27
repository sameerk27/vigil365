# Changelog

All notable changes to Vigil365 are recorded here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and
versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html). The
version lives in exactly two places — the API's `<Version>` and the client's
`package.json` — kept in step by `scripts/set-version.ps1` and enforced in CI by
`scripts/check-version.ps1`.

## [Unreleased]

## [1.3.1] — 2026-12-27

### Changed
- **MSP edition: Teams alerts and daily digests now say which client they are about.** The client's name
  is in the alert card's title and in a new "Client" field, and in the digest title (Teams and email), so
  clients that share a channel can be told apart. The single-tenant edition is unchanged.

### Security
- **Notification History no longer shows webhook addresses in full.** It kept the first 120 characters
  of each Teams, Slack or generic webhook URL, and Analysts could read them although only Admins should.
  It now keeps the server name only, and hides the rest of addresses saved by earlier versions. If people
  with the Analyst role should not have had a webhook URL, create a new one and save it in the settings.
- **Webhook addresses no longer appear in the server logs.** Each Teams, Slack or generic webhook message
  logged the address it was sent to, without the part after "?". Log files from earlier versions still
  hold these addresses: delete them, or create new webhooks if others can read your logs.

## [1.3.0] — 2026-12-23

### Changed
- **The app now looks like the design on every PC.** The design uses the Inter typeface, but the app
  never included it, so Windows showed Segoe UI and every page looked different from its board. Inter
  is now part of the app, and no font is downloaded from the internet.
- **New sidebar and header.** Both now match the design, with one Export button in the header. Run
  collection, refresh, pause, row spacing, UTC time and page help moved into the "More options" (⋯) menu.
- **Closer match on every page.** Tables, headline tiles, severity marks, bars and switches share the
  design's sizes and colours. Percentages now use the design's limits: green from 70%, amber from 55%,
  red below that.
- **Sign-in Locations has a world map** beside the list of countries. Each dot sits at the centre of a
  country, not at a city. The map is part of the app and contacts no other service.
- **Trends shows how alerts are handled:** weekly alert volume, mean time to resolve, and resolve time
  by severity against the period before. It counts the newest 500 alerts, and says so when that limit
  cuts the history short.
- **Rules & Notifications opens on the rules.** "Policies" is now called "Rules", and each rule has an
  on/off switch. Triggered alerts are on the next tab.
- **Tenant Activity has headline counts** for the last 24 hours.
- **Dates are in British order everywhere** (22 Dec, 14:07).
- **Vigil365 now runs on .NET 10.** Microsoft stopped security updates for .NET 8 on
  10 November 2026; .NET 10 is supported until November 2028. The server's packages move
  with it (EF Core and Npgsql 10, Microsoft.Identity.Web 4.18, Azure.Identity 1.21), and the
  Setup wizard's SQL Server driver now matches the one the server uses.
- Building from source needs the .NET 10 SDK and Node.js 22 or later. `global.json` pins the
  SDK, and CI uses the same file.
- **The Docker image no longer runs as root.** It runs as the base image's unprivileged
  `app` user, and its dependencies install with `npm ci` from the lock file.
- **Overview rebuilt to the design.** The top of the dashboard now follows the Vigil365 design
  board: a Secure Score gauge with four headline KPIs (open alerts, critical, MFA coverage,
  device compliance), an "alerts by severity" breakdown beside a service-health summary, and a
  recent high-severity alerts table beside collection health. The remaining cards (Defender
  alerts, the Secure Score trend, risky users, alerts by service, device compliance detail,
  admin activity, improvement actions and alert policies) are kept below a "More detail" divider.
  All figures are live; no card was removed. Service health reflects the real Microsoft advisories.
- **Alert Queue rebuilt to the design.** The alerts triage table now leads the page and shows
  a Status and an Assignee for every row — a Vigil365 alert's status reflects its triage
  progress (New, Investigating, Escalated, Dismissed, Resolved), and Defender alerts and
  incidents show their Microsoft status and owner. Both columns are included in the CSV export.
  The headline counts and the Defender, incident-trend and MITRE panels move below a "More
  detail" divider. (Bulk select-and-resolve and a numbered pager from the design are not
  included — the queue acts on one alert at a time and lists open work.)
- **User Management and Setup follow the design.** User Management leads with user, role and token
  counts over a sortable list that shows who hasn't signed in yet; the activity log can be searched.
  Setup leads with the checklist beside the connection details.
- **The M365 Health and Licenses pages follow the design.** Service Health leads with a tile per
  service and one table of open issues. Connectivity leads with sign-ins by app, failures first.
  Licenses leads with seat totals and a sortable inventory. (Endpoint latency, licence expiry and
  monthly change from the boards are not shown because Vigil365 does not collect them.)
- **The Posture pages follow the design.** Compliance leads with control areas, the Secure Score
  trend and a table of controls to fix. Licence posture leads with licence use, then its checks.
  Recommendations is now one sortable table, with the reason and steps under each row. Reports
  leads with its schedules and shows whether the last run was sent. (Framework percentages, score
  points, reclaimable seats and delivery history from the boards are not shown because Vigil365
  has no reliable data for them.)
- **Copilot and Power Platform follow the design layout.** Both lead with the shared headline
  figures. Copilot's usage by app is now a percentage of licensed users; before, the bars were
  scaled to the busiest app, which made it look fully adopted. Power Platform shows its alerts
  first, with activity and rules under "More detail". (The board's Copilot prompt counts and
  data-access risk are not shown because Vigil365 does not collect them. Its Power Platform
  environment list is not shown because the page covers alerts, not inventory.)
- **Email rebuilt to the design.** The page now leads with Defender alerts, malware detections,
  mail flow issues and quarantine, then threat alerts by category and by day, then the most
  targeted recipients with their last alert and a CSV export. The detailed lists are kept under a
  "More detail" divider. (The board's message volumes, blocked totals and SPF/DKIM/DMARC card are
  not shown because Vigil365 does not collect them.)
- **Devices rebuilt to the design.** The page now leads with managed devices, compliant,
  non-compliant and not checked in, then devices by platform (with CSV export) beside the
  compliance overview. OS versions, device lists and Defender for Endpoint alerts are kept under
  "More detail". (The board's encryption figure, per-platform compliance and compliance-issue
  breakdown are not shown because Vigil365 does not collect them.)
- **Conditional Access rebuilt to the design.** The headline figures now read Policies,
  Report-only, Enabled and Coverage gaps — the last counting the recommended controls (MFA,
  compliant device, approved app) that no enabled policy enforces — above the policies table.
  (The board's "legacy auth blocked" figure is not shown: a policy record does not say whether
  it targets legacy authentication, so it cannot be determined reliably.)
- **Sign-in Locations follows the design layout.** The by-country and recent-activity cards now
  lead the page, matching the board, with the headline counts moved under a "More detail"
  divider. (The board's world map and its per-location risk assessment are not shown — Vigil365
  collects sign-in counts by country, not map coordinates or a per-location risk score — so the
  by-country distribution and real failure counts stand in their place.)
- **Identity rebuilt to the design.** The page now leads with the design board's four headline
  figures — users, guests, privileged roles and stale accounts — above MFA registration and the
  privileged-roles breakdown, with everything else (risky users and sign-ins, risk detections,
  Defender for Identity, PIM, admin activity, sensor health, guest governance, stale accounts)
  kept under a "More detail" divider. Every figure is live. (Per-role PIM status and the board's
  "capable"/"passwordless" MFA bars are not shown — Vigil365 does not collect them.)
- **Tenant Activity matched to the design.** The audit feed now follows the design board's
  column order (time, actor, action, target, result) and its result labels carry the full
  status vocabulary — success, blocked, partial and flagged each read in their own colour
  rather than a flat pass/fail. The event category stays as an extra column. (The board's
  headline event counts are not shown: the audit feed is returned a page at a time with no
  per-category totals, so showing them would mean either a server change or a misleading count
  of one page.)
- **Rules & Notifications rebuilt to the design.** The alert-rules view (the Policies tab) now
  leads with the design board's four headline figures — active rules, muted rules, rules fired
  in the last seven days, and the noisiest rule — above the alert-rules table, all computed live
  from your policies. (The board's "notifications in 24h" and "channels" figures live on the
  Notifications tab and are not duplicated here; per-rule delivery channel and audience-scope
  columns are not shown because a rule does not yet carry either.)
- **Clients rebuilt to the design.** The MSP Clients page now leads with the design board's
  layout: four headline figures (managed tenants, open critical and open high across all
  clients, and clients needing attention) above a worst-posture-first client portfolio table
  (open alerts by severity, collection status and last sync per client), with the selected
  client highlighted and one click to scope the whole console to it. The portfolio now exports
  to CSV. Every figure is live; the cross-client alert queue, the client roster and onboarding
  are kept below a "More detail" divider. Per-client secure score and service-health columns
  from the board are not shown because the rollup does not yet collect them.
- **Trends & History moved onto the design system.** It was the last page still carrying raw
  inline `style` attributes, which the project is removing so styling lives entirely in the
  stylesheet under the strict `style-src 'self'` content-security-policy. Every inline style is
  now a stylesheet class; the seven metric hues come from a shared `--chart-*` token palette; the
  history table reads as a zebra data grid. No change to the figures, exports or behaviour.

### Fixed
- **One bad row no longer loses a whole collection.** A repeated or over-long alert from Microsoft could stop the
  entire run being saved, and leave it showing as "Started". Each source is now saved on its own, and one that
  can't be saved is named as failed.
- **Defender alerts and incidents are listed and counted once.** The Alert Queue and its badge added Microsoft's
  live list to the copies already collected, and malware alerts were stored twice, which raised Overview totals
  and could set off rules early. Totals may drop after the next collection. If you triaged the extra
  "Defender alert" copy of a malware alert, that copy is closed; its notes stay on it.
- **Alerts in a digest that fails to send are no longer lost.** The digest is tried again each hour that day, then
  at the next digest, and still covers the same alerts (up to 30 days). The daily MSP digest is retried too.
- **Government and other sovereign-cloud addresses entered in Setup survive a restart.**
- **Reopening an alert clears who resolved it and when,** so it no longer counts towards the time to resolve.
- The Licence posture checks, Tenant Activity and Activity Log tables fit a laptop screen when names are long.
- **Alerts can be triaged and given notes again.** The app redraws every second, and each redraw moved the
  cursor to the popup's Close button, which shut dropdowns and stopped typing. This affected every details
  popup. A saved disposition or owner now also shows in the queue straight away, and a typed owner has an
  Assign button.
- **Editing a rule shows its real severity.** The form showed Critical for most rules. Editing also no longer
  resets the re-notify delay, leaves an old threshold in the description, or loses your edits if the save fails.
- **Rules offer only metrics that work.** "Expired licence count", and "MFA missing" for spike rules, could never
  fire. The sign-in and admin-role templates counted every open alert; they now watch what they say. The insider
  risk template is gone, as there is no such metric, and "Email Threat Surge" is now "High-Severity Surge".
  Rules already made from these templates are unchanged: check them, or delete and re-apply.
- **An import or export of rules can be cancelled.** Escape used to go ahead with it.
- Failed snoozes, note loads, clipboard copies and user changes now say so.
- **Open alerts no longer go missing.** The app loaded the newest 200 alerts, resolved ones included, so
  recently resolved alerts could push open ones out of the Alert Queue, Overview and badges. It now loads
  open alerts on their own (up to 1,000, and says so past that). Overview's severity counts cover them all.
- **Overview no longer says "100%" compliant when no devices are enrolled.**
- **Identity's "Users without MFA" listed people who had registered.** It now lists only those who haven't.
- **Setup lists every Graph permission,** marks the optional ones, and shows the ones that are missing.
  It used to check only those the collector uses.
- **The Alert Queue lists each Microsoft service issue once** instead of two or three times, keeps Status,
  Assignee and Detected on screen on a laptop, and sorts by any column.
- **Sidebar badges count open items.** They used to count what was new since your last visit, resolved
  alerts included, and cleared when you opened the page. The M365 Health badge is readable again.
- Overview fits narrow windows, and its setup checklist lists only the steps still to do.
- The Activity Log shows 25 entries at a time and hides routine clean-up unless you ask for it.
- Licences show product names, such as "Microsoft 365 E5", with Microsoft's code beneath.
- **The account menu no longer slides off the right of the screen** on a laptop-width window once a
  collection has run. The "Last run" chip and search box give way instead.
- **Setup works with a certificate.** Saving used to demand a client secret even when a certificate
  was in use. A failed read no longer shows as "Not configured" either.
- **The setup checklist no longer ticks permissions before the first collection.**
- **Service Health no longer blames the wrong service.** It now goes by the service Microsoft
  names, not words in the title, and shows services outside its fixed list when they have an issue.
- **Service Health and Connectivity no longer say all is well when the data hasn't loaded.**
- **Licenses shows "20+" when its inactive or password lists are full.** They stop at 20 users, and
  the page used to give that as the exact count.
- **Compliance no longer scores an area 0% when it has no data for it.** It now says "Not assessed".
- **Recommendations says when a source could not be read.** A failed Conditional Access or sharing
  check used to look like nothing to fix.
- **Sign-in Locations no longer cuts off its controls.** Export, Clear and saved filters on the
  recent activity card, and the Failures column by country, ran past the edge of their cards.
- **Email: selecting a targeted user now shows their alerts.** The search did not look at the
  recipient, so it usually found nothing. The page also now says when Defender data is missing or
  incomplete.
- The source compiles on every .NET SDK feature band. Two calls built with the 8.0.1xx SDK
  (as packaged by Linux distributions) failed with "the call is ambiguous".
- **Graph reads ride out brief Microsoft outages.** A read that gets 503 or 504 is now retried
  with a short back-off, as a throttled (429) read already was, and single-page reads retry too.
  A `Retry-After` given as a date is honoured, and no single wait is longer than two minutes.
- A page link in a Graph response is only followed if it points back to Graph over HTTPS; any
  other link ends the read and the section says it is incomplete.
- Stopping the service during a collection no longer saves the pages read so far as if they
  were the whole list.
- **No more silent gaps in the tenant audit log.** If only part of the directory audit log came
  back, the part that did was saved and the rest was skipped for good. Now nothing is saved,
  Collection Health says why, and the next run reads the same window again.
- **A failed Secure Score or MFA read no longer records 0%.** The trend point is left empty:
  Trends shows "Not read" and skips it on the chart, the CSV leaves the cell blank, baseline
  drift and the weekly digest say "Not read", and anomaly policies ignore it. Before, a single
  failed read plotted as a collapse to 0% and could raise an alert.
- MFA coverage on Trends now leaves guests out, as the MFA registration alerts always have, and
  is only calculated from a complete read of the registration report.
- **The audit log export keeps the newest entries.** An export is capped at 100,000 rows; when the
  log was longer, it held the oldest ones and left out recent activity without saying so. It now
  holds the newest 100,000 in chain order, and the page says how many were left out.
- **Cards say when Microsoft Graph returned only part of their data.** A card built from a list
  Graph stopped part-way through now carries a note, and a notice at the top of the dashboard
  names every card affected. Before, a short list was shown as if it were complete.
- **Identity and Devices no longer hide what they could not read.** Guest accounts, MFA methods,
  stale accounts and recent admin activity each say when they could not be read and why, and a
  privileged role whose members could not be read says so instead of showing 0 members.
- **The Devices total is never made up.** When the managed-device count could not be read, the
  server reported 120 devices and worked out a compliance rate from that. The total is now
  "not read" on Devices, Overview and Compliance, and no compliance rate is shown.
- The Secure Score card reads only the 30 most recent scores instead of paging through the whole
  score history.
- **Vigil365 honours "reduce motion".** When the operating system asks for less motion, page
  fades, slides and pulses end at once; the spinner and loading bar still move.

### Security
- Updated a .NET cryptography library that the Microsoft sign-in packages bring in, to clear a
  high-severity advisory (GHSA-jhxf-6qff-p2jg).
- The page's Content Security Policy no longer allows WebSocket connections (`wss:`) to any host.
  Nothing in Vigil365 uses them; the browser may now connect only to Vigil365 and Microsoft
  sign-in.
- **`/health` tells an anonymous caller only `status` and `checkedAt`.** It used to give anyone
  who could reach the server the database size, the version, the number of failing clients,
  collection times, and the database driver's own error message, which can name the server and
  login. Signed-in users still see the detail, and the database error is now logged rather than
  returned.
- **Build-time dependencies patched.** `vite` 6.4.5 → 6.4.6 (fixes the dev-server RCE advisory
  GHSA-p4f5-76q4-ffq7) and `semver` 6.3.1 → 6.3.2 (fixes the ReDoS advisory GHSA-rfgr-cjwv-66j6).
  Both are patch bumps within the existing version ranges; the shipped application is unchanged.

### Upgrade notes
- **Installed with the Setup wizard:** run the new Setup. It carries its own runtime, so
  nothing else needs installing.
- **Installed with `install.ps1` or `enterprise-install.ps1`/`.sh`:** install the .NET 10 SDK
  (or the ASP.NET Core 10 runtime) on the server before running the script again. The
  published app no longer starts on .NET 8.
- **Docker:** rebuild the image. If your key ring and log volumes were created by an earlier
  image, they belong to root and the new image cannot write to them. Hand them to the `app`
  user once before starting (`docker compose run --rm --user root --entrypoint chown app -R 1654:1654 /keys /app/logs`),
  or the server cannot save new encryption keys.
- **Monitoring:** probes that act on the `/health` status code (200, or 503 when the database is
  unreachable) or on its `status` field keep working unchanged, Docker's included. A monitor
  that read the detail (`checks.database.sizeBytes` and the rest) without signing in now gets
  only the status; use `/api/siem/health` with a `health:read` API token for collection and
  notification health.
- **Database change:** one migration, applied automatically at startup, lets the Secure Score
  and MFA coverage columns of trend snapshots and the baseline hold no value. Existing rows are
  kept as they are; a 0% recorded by an earlier version after a failed read stays in the history.

## [1.2.0] — 2026-11-09

> **The MSP edition is a preview in this release.** It is covered by automated tests but has not
> been through the full walkthrough in `docs/MSP_V12_PLAN.md` §6 on a real client tenant. The
> Single organisation edition is the supported path.

### Added
- **Copilot agent and Power Platform alerts.** Vigil365 now reads Copilot Studio agent,
  Power Automate, Power Apps and Power Platform admin activity from the Microsoft Purview
  audit log (`PurviewAuditCollector`) and alerts on it through 19 new built-in rules in two
  categories, Copilot agents and Power Platform. They cover:
  - agent authentication changed, shared, published or given a new action
  - a flow created or edited with a high-risk connector, or shared outside the organisation
  - consent bypass turned on for an app, and third-party apps allowed
  - Power Platform DLP policy and environment changes

  Noisy rules (agent created, app published) ship off. The high-risk connector list is
  `Graph:PowerPlatformHighRiskConnectors` (default `HTTP*`, `FTP*`, `SFTP*`, Gmail, Dropbox).
- New optional permission `AuditLogsQuery.Read.All` (read-only). Without it these rules stay
  idle and Rules & Notifications says so; no client is marked as partly connected. Tenants
  that already consented must consent again to get it.
- The audit search runs hourly (`Graph:PurviewAuditIntervalMinutes`, 0 turns it off) and
  re-reads the previous 24 hours (`Graph:PurviewAuditOverlapMinutes`, default 1440), because
  Microsoft says audit records can reach the log up to 24 hours after the action. A record
  that arrives later than that is never read. Purview events count toward an activity rule's window from when Vigil365
  collected them.
- A flow shared with someone who isn't a guest needs the organisation's verified domains to
  tell whether it went outside. If they can't be read in full, that batch of audit records
  is read again on the next run rather than stored as internal, and Rules & Notifications
  says why. When Microsoft refuses the audit search, its own reason is shown next to the
  permission to check.
- Tenant Activity filters by source: Entra ID, Copilot agents, Power Automate, Power Apps,
  Power Platform admin.
- **Copilot usage page.** Shows who holds a Microsoft 365 Copilot licence, who used it in the
  last 28 days and in which apps, and how many paid seats do nothing, with a recommendation
  to reassign idle licences. It reads Microsoft's Copilot usage report (Graph beta) and the
  tenant's licences with the existing `Reports.Read.All` and `Directory.Read.All`; no new
  permission. A banner explains when the tenant hides user names in usage reports. It uses
  28-day windows: Microsoft's v2 Copilot reports reject 30 days (MC1423101). If the report
  stops part-way, the page says so and how many users it covers. If the licences can't be
  read, seat numbers show as unknown with the reason, not "no Copilot licence". Users sort by
  name, last activity or status.
- **Power Platform alerts page.** The Power Platform page shows alerts and activity for
  Copilot Studio agents, Power Automate, Power Apps and Power Platform admin changes, from
  the Purview audit log Vigil365 already reads. No sign-in popup. It has:
  - the audit search status, and what to grant when the permission is missing
  - tiles for open alerts, open high alerts, events in the last 7 days and rules on
  - open alerts in the Copilot agents and Power Platform categories; each opens in the
    Alert Center to acknowledge, resolve, snooze or assign
  - activity for the last 7, 30 or 90 days, with a "Would alert" badge when an enabled rule
    matches it
  - the rules, with a link to edit them in the Alert Center
  Each table has search, filters, sort and CSV export. `GET /api/audit-events` takes
  `source=purviewAudit` for every Purview product at once.
- **Power Platform admin change alerts.** A third audit search asks for Power Platform admin
  operations by name, because Graph's record type list has no member for them. New rules
  (on by default): Power Platform DLP policy deleted, connector policy changed, sharing
  limits or environment group rules changed, environment security group changed, an admin
  took System Administrator in an environment, environment copied, environment restored,
  Customer Lockbox request, and app conditional access changed. "DLP policy created" and
  "Environment group changed" ship off.
- **Bulk deletion alerts.** "Many flows deleted" and "Many apps deleted" fire on 5 or more
  in an hour, counted across everyone, by when the deletions happened.
- Existing installs receive these 13 rules once, when Vigil365 next starts. A rule you
  delete stays deleted, unless you delete all 13: then they all come back on the next
  start. To stop them, switch them off instead. Nothing else to do.
- **Licence posture page** (Posture → Licence posture). For each check it says whether the
  tenant's licences include the feature, and if they do, whether it is set up to a minimum:
  Pass, Fail, paid for but not used, needs another licence, or Unknown with the reason. The
  checks are Conditional Access MFA, legacy authentication, Security Defaults, MFA
  registration, high-risk users and sign-ins, Intune compliance, SharePoint sharing and attack
  simulation. Failures come first. A check opens with why it matters, the minimum and how to
  fix it. The page has search, filters, sort, CSV export, and a client report as one HTML
  file. It reads Graph in parallel and keeps the result in memory for 5 minutes per
  tenant, so the client report matches the page. "Read again" reads afresh. Nothing is written
  to the database. A read that couldn't get the licences isn't kept. Safe Links and preset policies
  stay Unknown until Exchange Online PowerShell is connected (a later phase).
  - A Conditional Access policy counts only if it covers all users, all resources and every
    sign-in. A policy limited to some apps, locations, platforms or client apps, or to risky
    sign-ins, doesn't count, and nor does one that accepts a compliant device instead of
    MFA. Excluded accounts don't fail a policy; they are listed for review, because emergency
    access accounts should be excluded.
  - A failed or part-read Graph call makes a check Unknown, never "off". That includes the
    licence list: when only some of it comes back, every check is Unknown rather than
    "needs another licence".
- New optional permission `InformationProtectionPolicy.Read.All` (read-only) for the Compliance
  page's Purview sensitivity labels card. The card's Graph call was already there, but this
  permission was missing from the list Vigil365 requests. If the card says the permission is
  missing, grant admin consent again; nothing else depends on it.
- **PostgreSQL support.** Vigil365 now runs on SQL Server *or* PostgreSQL 14+,
  selected by a new `Database:Provider` setting (`SqlServer`, the default, or
  `Postgres`). The connection string stays in `ConnectionStrings:DefaultConnection`.
  Existing installs need no config change. `docker-compose.postgres.yml` is the
  Postgres flavour of the one-command deployment. This is the foundation for the
  MSP edition, where SQL Express's 10 GB ceiling is reached within a few dozen
  client tenants — see `docs/MSP_EDITION_PLAN.md`.
- `scripts/check-migrations.ps1`, run in CI: fails the build if either engine's
  migration set has drifted from the model, since every model change now needs a
  migration per engine.
- Model-level provider tests (`DatabaseProviderTests`) covering provider
  selection, per-engine column/index spellings, `DateTimeOffset` →
  `timestamptz` mapping, and migration attribution — none need a live database.
- Real-database parity suite (`Relational/`): Testcontainers starts SQL Server
  and PostgreSQL and runs the same assertions on both — migrations from empty,
  identity keys, fixed-key singleton rows, the filtered unique index, unbounded
  text, `DateTimeOffset` precision, retention pruning, the size query, and seed
  idempotency. Skips without Docker; CI requires it.

- **Tenant isolation (MSP foundation).** Every row now belongs to a tenant
  (`ClientTenants` table; `TenantId` on tenant-scoped tables). Reads are confined
  to the current tenant by an EF global query filter and writes are stamped and
  guarded in `SaveChanges`; with no tenant selected, scoped data access fails
  closed. Single-tenant installs are migrated into a seeded default tenant
  automatically and behave exactly as before. Admins can pre-select a tenant with
  the `X-Vigil-Tenant` header. Background workers run once per active tenant with
  per-tenant failure isolation. Verified by an isolation suite on real SQL Server
  and PostgreSQL, and by source guards (every entity classified; no
  `IgnoreQueryFilters` outside the one seam; no `Find` on tenant data).
  Uniqueness of Graph alert/audit ids is now per tenant.
- **Per-tenant Graph credentials and onboarding API** (MSP). Each tenant may hold
  its own app-registration credentials (`PUT /api/tenants/{id}/credentials`, secret
  protected at rest, never returned). `GET …/consent-url` produces the admin-consent
  link for a client's Global Administrator; `POST …/test` verifies the connection,
  records the client's Entra tenant id and consent time, and rejects credentials
  that belong to another organisation. Install-wide credentials keep working for
  the tenant they belong to, so single-tenant installs are unaffected. The
  collector runs per tenant and records each tenant's last collection status.
- **MSP staff scoping and client UI.** Non-Admin users see only the client tenants
  assigned to them (User Management → Clients column). A header tenant switcher
  scopes the whole dashboard to one client; the new **Clients** section shows a
  worst-first rollup of every permitted client's open alerts and collection health,
  and gives Admins the roster plus a guided onboarding dialog (add client → store
  credentials → generate the admin-consent link → test the connection).
- **Per-client alerting (MSP).** Route each client's alerts to the MSP, the client, or
  both (`/api/notification-routing`), switch an install-wide policy off or change its
  threshold for one client (`…/tenant-override`), create client-only policies
  ("This client only" when drafting), and get a daily MSP digest email of every
  client's open alerts and collection health, worst first. SIEM API tokens can be
  restricted to one client or select one with `X-Vigil-Tenant`.
- **One-go client onboarding (MSP).** Add a client, then click *Sign in as global
  admin & consent* — a popup opens Microsoft admin consent, the client's Global
  Administrator approves once (which provisions the app in their tenant), and Vigil365
  catches the callback on a new anonymous `/consented` landing page, records the Entra
  tenant id + consent time, and auto-runs the connection test. The consent `state` is
  signed and time-boxed (`ConsentState`). Clients consent to one shared
  multi-tenant MSP app (the installer's MSP mode creates it, or `register-app.ps1
  -MultiTenant`), so per-client credentials are optional. The onboarding dialog
  checks that app registration first and says exactly what would make consent fail.
- **Edition mode.** `Edition:Mode` = `Single` (default) or `Msp`. Single-organisation
  installs show no MSP screens and cannot add a second client. Sign-in is pinned to the
  install's own Entra tenant, so a client's users can never sign in to the dashboard.
- **MSP "Choose a client" screen** instead of errors when several clients are visible
  and none is chosen; the active client is named in the header, every toast and every
  CSV export filename.
- **One Graph permission list** (`graph-permissions.json`) shared by the installer, the
  API and `register-app.ps1`, with `docs/graph-permissions.md` generated from it. A
  copy-link fallback remains for admins who can't sign in in the popup.
- **MSP hardening.** Certificate authentication per client; parallel, staggered
  collection with per-client exponential backoff; `/health` database-size headroom
  warning (SQL Express ceiling); white-label brand name and colour on each client's
  reports; per-client routing and policy-override forms in the UI; and
  `docs/MSP_DATA_PROCESSING.md` for DPA reviews.
- **Installer: MSP mode and PostgreSQL.** Setup asks Single organisation or MSP. MSP
  mode makes the app registration multi-tenant with the `/consented` redirect, grants
  `Application.Read.All` in the MSP's own tenant for the readiness check, and needs a
  full SQL Server edition or PostgreSQL (it refuses SQL Server Express, with the
  reason). Re-running Setup over a Single install and choosing MSP converts it: same
  app registration, existing data becomes the first client. `deploy.ps1` /
  `enterprise-install` take `-Mode` and `-DatabaseProvider`.
- **Cross-client alert queue.** The Clients page lists open alerts across every client
  you may see, worst first, with a client filter. Acknowledge or resolve in place (the
  message names the client), or open an alert to switch to its client.
- **API tokens screen.** User Management → API tokens: create (shown once), list and
  revoke SIEM tokens; in MSP mode restrict a token to one client.
- **Database size warning** banner for Admins when `/health` reports `sizeWarning`.
- **MSP audit log** is one list across clients for MSP Admins, with a Client column.
- **Onboarding error states:** popup blocked, consent declined (Microsoft's error),
  window closed early and timeout are each explained inline in the dialog.
- **Tests:** component tests (React Testing Library), signed-in Playwright journeys
  through a test-only auth seam (CI asserts it is absent from the release bundle),
  and axe accessibility checks over the rendered MSP screens.

### Changed
- The cross-client alert queue (MSP) says when it shows only the most severe 500 of more
  open alerts. `GET /api/tenants/alerts` now returns `{ items, total }` instead of a bare list.
- Sortable column headers are one shared component (Rules & Notifications, Licence posture,
  Copilot usage).
- **Permission errors name the permission.** When Microsoft refuses access, 15 dashboard
  sections now say which permission to grant (for example `SecurityAlert.Read.All` on the
  Defender alert lists) instead of a general "missing an application permission". The cards on
  the Compliance, Devices, Email and Identity pages now show the real reason a section failed;
  they used to show a fixed "Needs…" message, one with a permission name that does not exist.
- Alert lists on the Compliance, Devices, Email and Identity pages look and behave the same:
  severity badges use the app-wide colours, times are relative with the exact time on hover,
  and rows open with Enter or Space as well as a click. The Defender for Endpoint and Defender
  for Identity alert details show classification, threat and recommended actions when
  Microsoft provides them.
- Sorting by severity ignores capitalisation everywhere.
- Internal: Microsoft JSON is read through one set of tolerant readers, and Graph-backed
  dashboard sections share one error path (`audits/CODE_DUPLICATION_AUDIT.md`).
- Switching client keeps the page you are on (in-page filters still reset).
- Non-Admins see per-client policy overrides read-only, Analysts see per-client
  routing read-only (Viewers are told it needs the Analyst role), and Viewers no
  longer see policy Edit/Delete buttons the server would refuse.
- Muted text colours darkened to meet WCAG AA contrast; every settings, policy and
  onboarding field now has a programmatic label.
- The in-app "register the MSP app" endpoint was removed; the installer owns app
  registration, and the Clients page shows an MSP app readiness check instead.
- **Upgrade note:** 1.2 database migrations are one-way. Take a backup first; going
  back to 1.1 means restoring it (see `docs/OPERATIONS_RUNBOOK.md`).
- The pre-migration legacy-schema rescue in startup now runs only on SQL Server,
  which is the only engine that can have such a database.
- The Metrics tab's database-size figure is queried per engine
  (`sys.database_files` / `pg_database_size`).

### Removed
- **Power Platform inventory (in-browser read).** Development builds of this release read
  Microsoft's Power Platform inventory in the browser, with the viewer's own sign-in. It
  couldn't alert: Microsoft lets only a signed-in person read it, so it ran only while
  someone had the page open. The Power Platform alerts page replaces it. With it go the
  sign-in popup, the delegated scopes, the "Register the Power Platform API" step, the owner
  look-up, `GET /api/power-platform/settings`, `POST /api/power-platform/inventory/evaluate`
  and the settings `Graph:PowerPlatformApiBaseUrl`, `Graph:PowerPlatformMaxEnvironments` and
  `Graph:PowerPlatformWideSharingUsers`. If an admin consented to the delegated Power
  Platform scopes (`ResourceQuery.Resources.Read`, `PowerApps.Apps.Read`, and
  `Application.ReadWrite.All` for the register step), they can remove that consent under
  Enterprise applications. Nothing else to do.

### Fixed
- **Devices and Email show open items only.** Resolved rows were still listed, so a device that
  had been fixed stayed on the non-compliant list and old mail flow issues counted as active.
- **Overview no longer says "Couldn't load" while Secure Score is still loading,** and its
  advisory count now matches Service Health.
- Network, Recommendations and Users gain search, filters and CSV export.
- Opening the Clients page on a Single edition install now explains why, instead of a blank page.
- **MFA coverage no longer counts people who have left.** Anyone who dropped out of Microsoft's
  report stayed counted as registered, which inflated the figure. Guests are left out too, so
  Overview and Posture now agree.
- **High and Critical alert tiles on Incidents count open alerts only.** They said "unresolved"
  but included resolved ones. The list on that page now shows open alerts only.
- **Guest Governance no longer says P1/P2 is needed when you have it.** A guest who had never
  signed in triggered the message by mistake.
- **A tenant with no managed devices no longer reads as all compliant.**
- The MFA breakdown shows "Authenticator app code" instead of `softwareOneTimePasscode`.
- **Device compliance no longer counts compliant devices as non-compliant.** Microsoft ignored
  the old filter on some tenants, so compliant devices opened alerts. Vigil365 now asks for
  non-compliant devices only and drops anything else. Devices in the `error` or `conflict` state
  no longer raise this alert.
- **Licences leave out free and self-service plans.** They are no longer counted as purchased
  or as waste. A bought licence with more than 10,000 seats stays counted, however little it
  is used.
- **Guests are grouped by their own domain,** not your tenant's, and the active count no longer
  equals the total when sign-in activity is available.
- **Conditional Access names what a policy really targets:** groups, roles, guests, user actions
  and authentication contexts, plus authentication strength and session controls. A policy that
  targets nobody now says "No users".
- **PIM rows name the person or app** instead of "Unknown".
- **Vigil365 now starts after a reboot when its database is on the same server.** SQL Server
  Express starts a couple of minutes after boot, and Vigil365 started first, waited for its
  database, and was left stopped by Windows. The Setup wizard and `enterprise-install.ps1` now
  make the Vigil365 service wait for a SQL Server or PostgreSQL service on the same computer.
  Existing installs: run Setup again, or run `sc config Vigil365 depend= MSSQL$SQLEXPRESS`
  (your instance's service name) in an administrator prompt.
- **A surprise in Microsoft's data no longer breaks a whole dashboard section.** A missing
  severity used to crash the Compliance, Devices and Identity alert lists; it now shows as
  "unknown". A field of an unexpected type is left blank instead of turning the section into
  an error.
- A page request you abandon is no longer logged as a dashboard error.
- The Email page's "Top targeted users" card now reads the kinds of evidence Microsoft actually
  sends (mailbox, message recipient, user). It looked for a field that does not exist, so it was
  always empty.
- **Insider Risk no longer fails every time.** It filtered on a source value Microsoft does not
  have. It now picks Insider Risk alerts from the newest 200 Defender alerts and says so when
  older ones may be missing.
- Audit-log hash chain failed verification on PostgreSQL (`timestamptz` keeps
  microseconds, .NET keeps 100 ns ticks); timestamps are truncated at write.
- Toasts and confirm dialogs were invisible on the Choose-a-client screen.
- A user whose only client was picked by the server never had it recorded, so
  per-client controls stayed hidden.
- A failed client rollup showed "No clients yet" instead of an error; the client
  routing card rendered nothing on failure.
- The onboarding consent poll kept running after the dialog closed.

### Security (pre-release QA review)
A senior-QA review of the MSP edition found and fixed, each with a regression test:
- **Forgeable consent state.** `/consented` accepted a hand-made, unsigned `state`,
  so anyone could mark a client as consented and stop its collection. The state is
  now signed with its own Data Protection purpose, expires after 30 minutes, works
  once, and `tenant` must be a tenant id that no other client already has.
- **Wrong tenant's data under a client.** A client added without an Entra id fell
  back to the install's credentials — the MSP's own tenant — so the MSP's data was
  collected, shown and alerted on as that client's. Such a client is now not
  connected until its admin consents.
- **One-go onboarding never collected.** A client consented to the shared MSP app had
  its credentials blanked; it now authenticates with the shared app in its own tenant.
- **Scheduled reports leaked across clients.** Schedules had no client and were sent
  with the first tenant's digest. In MSP mode they now belong to the selected client.
- Unassigned staff got the only active client by default; Analysts could change
  install-wide policies in MSP mode; a client's Teams webhook URL was returned to
  Analysts; a client-restricted SIEM token kept working after its client was
  deactivated; purging a client deleted its audit entries and broke the hash chain;
  audit entries took the selected client instead of the one acted on.

### Fixed (pre-release QA review)
- Backend: a client whose Graph access was fully broken was recorded as healthy;
  collected alerts that left Graph's feed never resolved; alerts stayed open after
  their policy was raised, disabled or deleted; per-policy and per-client notify
  addresses were ignored; client-only routing emailed the MSP; concurrent
  evaluations raised duplicates; entity suppression muted whole alerts; retention
  broke the audit chain; the cross-client queue dropped older critical alerts; the
  digest frequency was never saved; the tenant list counted auto-resolved alerts as
  open; parallel collections raced on the metrics counters.
- Client: a stale client selection locked the user out; deactivating the selected
  client showed the next client's data under the old name; failed loads looked like
  "nothing configured" or "all clear" (and Save could wipe real notification
  settings); "Open in client" and "Investigate" links did not open the alert;
  acting on a stale queue row reopened resolved alerts; re-activating a client
  erased its branding; the threshold override saved on every keystroke; controls
  were shown to roles the server refuses; toasts named the wrong client.
- Installer and deployment: the Docker image did not build; the service could not
  create its log folder; the Graph secret was written to a world-readable file;
  re-running Setup dropped operator settings and could adopt another server's app
  registration; `enterprise-install.sh`/`.ps1` produced services that could not
  start; `register-app.ps1` reported success on failure; docs contradicted the code.

### Fixed (final QA acceptance)
- A client added with its Entra tenant id typed in counted as consented: it was
  collected every cycle before its admin approved, failed (AADSTS700016), backed off
  and showed as failing. The shared MSP app is now used only once consent is
  recorded; until then the client is waiting for consent, as documented.
- Saving the onboarding dialog could erase the Entra id consent had recorded (when
  the auto-test failed, or the dialog was opened from a roster row older than an
  emailed-link consent), silently disconnecting the client. A blank id now keeps a
  consent-recorded one, and the dialog shows the recorded id.
- An Admin could give a client the MSP's own tenant through `POST`/`PUT
  /api/tenants`, collecting it twice under two names: the Default client has it
  with no id recorded. Refused with 409.
- Viewers got a 403 error card, with a Retry that could not work, for client
  routing on the Notifications tab; they are told it needs the Analyst role.
- Installer and scripts now have regression tests: the setup wizard's ACLs and its
  wait/restart when replacing a running service's files (`InstallPlan`), which now
  also restarts the service when it did not stop in time; Pester tests for
  `register-app.ps1` against a fake `az` and for the `sc.exe` command line of
  `install.ps1`/`enterprise-install.ps1`, run in CI under Windows PowerShell 5.1
  and PowerShell 7 (creating a real service on the Windows runner); and a check of
  `enterprise-install.sh` and the JSON it writes.

### Upgrade notes
- `X-Forwarded-For` is trusted only from loopback or from
  `ForwardedHeaders:KnownProxies`/`KnownNetworks`; list a proxy in another
  container or host there.
- The audit CSV export has two new trailing columns, `TenantId` and `HashVersion`.
  New entries use hash version 1, which also covers `TenantId`; old entries still verify.
- In MSP mode, report schedules with no client are no longer sent; recreate them
  with a client selected.
- In MSP mode only Admins may create, edit, delete or import install-wide alert
  policies (Analysts get 403).
- The first collection after the upgrade resolves collected alerts that have
  dropped out of Graph's feeds, so open counts may fall. Open alerts whose policy is
  disabled, switched off for the client or deleted now auto-resolve.
- An entity-pattern suppression rule hides an alert only when every affected entity
  is covered.
- A policy's Notify Email, or a client override address, now receives that policy's
  alerts in place of the default recipient.
- Logs fall back to `%ProgramData%\Vigil365\logs` (or stdout only) when the
  configured folder is not writable.
- Consent links issued before the upgrade must be regenerated. One Microsoft tenant
  can belong to only one client (409 on a duplicate), and the MSP's own tenant
  belongs to the Default client.
- In MSP mode a client without an app of its own is collected only once its
  consent is recorded (`consentGrantedAt`); one whose Entra id was entered by hand
  waits for its admin to approve a Vigil365 consent link. Changing a client's Entra
  id clears its recorded consent; saving it blank keeps one consent recorded.
- `/health` `checks.collection` has a new field, `staleAfterMinutes`.
- `POST /api/api-tokens` rejects an expiry in the past (400).
- The Setup wizard asks before sharing an existing "Vigil365" app registration its
  configuration does not name (default: create "Vigil365 (<server>)").
- A production client build always drops the test-only sign-in bypass.

### Security
- **Dependency security updates.** `System.Security.Cryptography.Xml` to 8.0.5 and `System.Security.Cryptography.Pkcs` to 8.0.2 (both ship with the server), and the client's build and test tools (vite, vitest and their dependencies).
- The audit search is started with a POST. It is the only Graph POST Vigil365 makes: the
  Graph client refuses any other path, and a test fails if code anywhere else builds a POST.
  There are three searches per tenant (Copilot Studio, Power Platform, and Power Platform
  admin changes), all to `/security/auditLog/queries` with the same read-only permission.
- The browser talks only to Vigil365 and Microsoft sign-in. The Content Security Policy's
  `connect-src` stays `'self'`, the sign-in authority and `wss:`; every Microsoft API is
  called by the server.

### Notes
- Power Automate and Power Apps document friendly event names, not the operation strings
  in the audit log. Those records are classified by their fields and by keywords; tune them
  against a live tenant (`docs/COPILOT_POWER_PLATFORM_PLAN.md` §6). Unmatched operations
  are logged.
- The Power Platform admin search assumes Graph returns those records when asked by
  operation name. Environment copied, restored and security group changes are matched by
  keywords in Microsoft's friendly names. Neither is checked on a live tenant yet
  (`docs/POWER_PLATFORM_ALERTS_PLAN.md` §6).

## [1.1.0] — 2026-08-28

A design refresh, two new real-data features, and an important installer fix.
Everything shown is measured or collected — no fabricated values.

### Added

- **Baseline & drift** (Rules & Notifications → Baseline). Capture the tenant's
  posture at a point in time from a real collection snapshot, then track drift of
  the latest snapshot against it (Secure Score, MFA coverage, risky users,
  non-compliant devices, alert counts, compliance issues). Admin-only capture,
  audited. Replaces the former Coverage Scorecard tab.
- **Real system metrics** (Rules & Notifications → Metrics). Collector uptime,
  Graph calls per run, evaluation-latency p95, and live database size, with a
  Prometheus-style metrics table and a Graph-throttling trend. All values are
  measured: Graph requests and 429s are counted in the Graph client and persisted
  per run; evaluation timing is measured per cycle. Cumulative `_total` counters
  are persisted and survive a service restart. New `GET /api/metrics`.

### Changed

- **UI restyle** to the Vigil365 design system across every page — icon-less,
  tone-bordered KPI cards; tightened card frame and typography; underline section
  sub-tabs; a segmented pill control for the Rules & Notifications inner tabs, now
  with stat-card summaries on the Policies, Suppressions and Collection-runs tabs
  and applied-status on Templates. No behavioural change.

### Fixed

- **Remote SQL Server configuration.** The installer forced Windows authentication
  when preparing the database, discarding any SQL username/password entered for a
  remote server and failing to create a local-service login on a host that wasn't
  the SQL server — so remote-SQL installs always failed. Database preparation is
  now authentication-aware: SQL-authentication connection strings are honoured, the
  service connects with those credentials, and the Windows login is created only
  for local Trusted_Connection installs.

### Removed

- The Privacy / Demo Mode blur toggle.

## [1.0.0] — 2026-08-07

First public release of Vigil365: a self-hosted, **read-only** Microsoft 365
security monitoring dashboard. It collects from Microsoft Graph on a schedule,
evaluates metric / activity / anomaly alert policies, notifies over
Teams / email / webhook, and reports through trends, compliance assessment and an
executive digest — with in-app RBAC over a tamper-evident audit trail. It reports
and recommends, and never changes anything in the tenant.

Distributed as a single self-contained Windows installer (`Vigil365-Setup.exe`)
that carries the application, the web UI and the .NET runtime — the target server
needs no source tree, Node.js or .NET.

### Installation

- **Self-contained setup wizard** — one `Vigil365-Setup.exe` (~120 MB), built at
  release time by `scripts/build-installer.ps1`. It checks prerequisites,
  registers the Entra application, prepares the database, sets up HTTPS and
  installs an auto-starting Windows service. The only external tool is Azure CLI,
  used solely for the Entra registration, and installed automatically if missing.
- **Deployment scope choice** — "Just this computer" binds loopback with no
  certificate (Entra permits `http://localhost` redirect URIs), or "Other people
  on our network" takes a certificate from the Windows store, a `.pfx`, or a
  generated self-signed one. `scripts/request-cert.ps1` obtains a real Let's
  Encrypt certificate for an internet-reachable host.
- **Automatic Entra provisioning** — the wizard registers the app in the
  administrator's own tenant (resolved from their email via OpenID discovery,
  not whatever the CLI happened to be signed into), grants the fourteen required
  Graph permissions, grants admin consent, and creates the collector's client
  secret — so collection works on first run with nothing to configure in the
  portal.

### Security

- CSV exports are guarded against spreadsheet formula injection. Alert titles,
  display names and audit actors are tenant-controlled, so a value beginning
  `=`, `+`, `-` or `@` would execute on open in Excel or Sheets. Applied to all
  three exporters.
- Idle (30 min) and absolute (12 h) session timeouts. Idle counts real user
  input only — the app's own polling is not evidence anyone is present — and the
  session start is held in `sessionStorage` so a refresh cannot reset the cap.
- API tokens for SIEM access: 32 CSPRNG bytes, stored only as a SHA-256 hash
  with a short display prefix, plus scopes, expiry, revocation and last-used.
  The raw token is shown exactly once, at creation.
- Outbound webhooks are signed Stripe-style — HMAC-SHA256 over
  `{timestamp}.{body}`, with the timestamp sent alongside so receivers can
  reject replays. The signing secret is encrypted at rest.
- Unknown `/api/*` paths now return `404` JSON instead of `200` HTML from the
  SPA fallback, which previously masked broken clients and confused scanners.
- Removed `react-router-dom`. It carried a high-severity advisory
  (GHSA-qwww-vcr4-c8h2) and was never imported — the app has its own hash
  router. With a `postcss` fix this took the project from three high-severity
  advisories to zero.
- CI now fails on vulnerable NuGet or npm packages, and the push trigger was
  corrected — it listed only `main`, so push-triggered CI had never run.
- Patched four High-severity transitive advisories surfaced once the full
  solution audit ran — `System.Security.Cryptography.Xml`, `System.Formats.Asn1`,
  `System.Net.Http` and `System.Text.RegularExpressions` — pinned to fixed
  versions across the API, tests and installer.
- CI gained a Windows job that compiles the WPF installer, so a break there fails
  the build instead of surfacing only at release time.

### Added

- **Standing suppression rules** — silence known-noisy alert classes at source
  rather than acknowledging them repeatedly. Mutations are Admin-only and
  audited, because suppressing an alert class is a security decision.
- **Policy dry-run** — replay a policy against stored history before saving it
  ("would have fired 3 times in 30 days"). Counts *episodes*, not evaluation
  cycles, because the evaluator keeps one open alert per policy; and reports
  honestly when history cannot answer rather than returning a misleading zero.
- **Alert-ops metrics** — MTTA, MTTR, resolution rate and per-analyst workload,
  computed from timestamps the workflow already recorded.
- **Policy export/import** as portable JSON packs. Runtime state never travels,
  and notification recipients are stripped by default since packs get shared.
- **Executive digest as PDF**, alongside the existing HTML email and CSV.
- Digest entries now carry each alert's **category, status and assignee** in both
  the HTML and CSV, so a digest can be triaged without opening the app.
- **SIEM export** — `/api/siem/alerts` and `/api/siem/health`, authenticated by
  scoped API token.
- **First-run setup checklist** and a live **Graph permissions reference**
  showing granted/missing status per permission, inferred from the last run.
- **Contextual per-page help** describing what each page shows.
- **Entity investigation** is now reachable from an alert, not only from the
  Ctrl+K palette.
- **Compact density toggle** and a formal ten-step type scale.
- Frontend test suite (vitest) and a post-deploy smoke test
  (`scripts/smoke-test.ps1`) that verifies a running instance end to end.

### Changed

- Graph failures are translated into instructions. A denied collector source
  used to render as raw JSON; it now names the exact permission to grant and
  where.
- `Program.cs` split from 2,545 lines into nine per-domain endpoint modules,
  leaving 380 lines of host, DI and middleware. Verified by diffing the full
  90-endpoint route table, including the authorization on every endpoint.
- Every clickable row is keyboard-accessible, with a skip link and a `<main>`
  landmark. Previously the app was mouse-only for its core action — opening an
  alert.
- Dashboard panels now distinguish "failed to load this cycle" from "not
  configured", instead of telling users to run a collection that had already
  succeeded.
- The version shown in the UI is injected from `package.json` at build time
  rather than hardcoded, so it cannot claim a version the build is not.
- README corrected against what the app actually does — it had promised a
  geographic sign-in map that does not exist, described server-side alerts as
  browser storage, claimed every Graph permission was read-only when attack
  simulation requires `ReadWrite.All`, and listed several endpoints that had
  been renamed or removed.

### Fixed

- Tenant Activity rendered twice (duplicate conditional), causing a double fetch.
- "Tampering detected" — the most serious signal the product emits — displayed
  as a green success toast.
- Overview's total and the alert queue disagreed once a tenant passed 200 open
  alerts; the queue now states what it is showing.
- Dashboard fetch failures were swallowed while the header still stamped a fresh
  "Updated" time over stale cards.
- The collection banner's "Details" link opened Microsoft's service advisories,
  which cannot explain a Vigil365 collector failure; it now opens Collection
  Runs, where the per-source error is readable.
- Error states offered no retry, and relative timestamps froze at render.

### Fixed — installer and first run

Each of these previously produced an install that reported success and did not
work:

- Registered the app in the wrong tenant (whichever the CLI was signed into)
  rather than the administrator's own; now resolved and verified.
- Windows service was never created — `sc` was invoked through `cmd.exe`, which
  split the quoted binary path; now invoked directly with the exit code checked
  and startup confirmed to reach RUNNING.
- The service account had no SQL login (SQL Express grants sysadmin only to local
  administrators), so it could never connect; the login and database are now
  created during install.
- DataProtection keys were written under `Program Files`, unwritable by the
  service, so the keyring never persisted; moved to `ProgramData` with an ACL.
- A fresh database crashed on first start — `NotificationSettings` / `GraphConfig`
  are single-row tables with a fixed key, but the migration made those keys
  identity columns; corrected with a migration.
- Re-running the wizard failed to reconfigure an existing app registration
  (`CannotDeleteOrUpdateEnabledEntitlement`); the exposed scope is now left
  untouched when it already exists.
- Certificate-thumbprint auth threw a cryptic error on Linux (the Docker path)
  instead of a clear message when a certificate store could not be opened.
- Sign-in dead-ended with `interaction_in_progress` after an abandoned redirect;
  the stale MSAL state is now cleared and retried.
- The Setup page threw `EmptyState is not defined` because the component was used
  without importing it — shipped because the build does not type-check.
