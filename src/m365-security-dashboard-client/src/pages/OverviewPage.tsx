import React, { useMemo } from "react";
import { Monitor, Activity, ShieldAlert, TrendingUp, ChevronRight, User, Database, Bell } from "lucide-react";
import { Overview, SecureScore, IdentityData, DevicesData, ServiceHealthData, SecurityAlert, DefenderAlertsData, SecurityIncidentsData, AlertPolicy, TriggeredAlert } from "../services/types";
import { scoreTone, toneColor, fmtShort, fmtService, fmtDefenderSource, relTime, fmtDate, fmtFullTime, sevClass } from "../services/utils";
import { crossNavigate } from "../services/api";
import { Card, CircleGauge, LineChart, StatBox, SectHdr, Badge, EmptyState, RelativeTime, rowActivation, ProgressBar, MiniBarChart, ExportDropdown } from "../components/SharedComponents";
import { SetupChecklist } from "../components/SetupChecklist";
import { ServiceHealthGrid, serviceStatuses } from "../components/ServiceHealthGrid";
import { CollectionHealthCard } from "../components/CollectionHealthCard";

// Rank for sorting alerts by severity in the Overview's "recent high-severity" table.
const SEV_RANK: Record<string, number> = { Critical: 4, High: 3, Medium: 2, Low: 1, Informational: 0 };

export function OverviewPage({ dataLoading, overview, secureScore, identity, devices, serviceHealth, alerts, defenderAlerts, securityIncidents, onAlertClick, onNavigateAlertCenter, alertPolicies, overviewTriggered, healthRefreshKey }:
  { dataLoading?:boolean; overview:Overview|null; secureScore:SecureScore|null; identity:IdentityData|null; devices:DevicesData|null; serviceHealth:ServiceHealthData|null; alerts:SecurityAlert[]; defenderAlerts:DefenderAlertsData|null; securityIncidents:SecurityIncidentsData|null; onAlertClick:(a:SecurityAlert)=>void; onNavigateAlertCenter:()=>void; alertPolicies:AlertPolicy[]; overviewTriggered:TriggeredAlert[]; healthRefreshKey:number }) {

  // Points without a valid maxScore are gaps in the source data, not 0% — mapping
  // them to 0 painted a fake cliff at the end of the trend line.
  const trendData = useMemo(() =>
    (secureScore?.trend??[])
      .filter(t => t.maxScore > 0 && t.score > 0)
      .map(t => ({ date:t.date, value:+(t.score/t.maxScore*100).toFixed(1) })), [secureScore]);

  // Security alerts only — service-health advisories are availability noise and
  // live in their own card, never in the alert feed or counts.
  const activeAlerts = useMemo(() => alerts.filter(a => !a.isResolved && a.service !== "ServiceHealth"), [alerts]);

  const mfaPct = (identity?.mfa.total??0) > 0 ? (identity?.mfa.percentage??0) : 0;
  const mfaKnown = (identity?.mfa.total??0) > 0;

  // A null dataset means one of three things — never loaded, failed to load this
  // cycle, or genuinely not configured. If a collection has completed, "run a
  // collection" / "configure Graph" is wrong and alarming; it was a transient
  // panel failure (the load banner already reports the count). Use the run state
  // to tell an unhelpful "set it up" message apart from an honest "retry" one.
  const collectionDone = !!overview?.lastRun?.completedAt;
  const unloadedSub = dataLoading ? "Loading…" : collectionDone ? "Couldn't load this cycle — retry" : "Run collection to load";

  const devNonCompliant = devices?.nonCompliant??0;
  const devEffectiveTotal = Math.max(devices?.totalDevices??0, devNonCompliant);
  // The API sends a null total when Graph could not count the managed devices. Nothing
  // below may then present a compliance rate or "no devices": the total is unknown.
  const devTotalUnknown = !!devices && devices.totalDevices == null;
  // Use the API's compliancePct — the same number the Devices page shows. This
  // used to recompute it locally from nonCompliant/totalDevices, so Overview and
  // Devices could state different compliance rates for the same tenant. The
  // local formula survives only as a fallback for a payload without the field.
  const devComplPct = devices
    ? (typeof devices.compliancePct === "number"
        ? Math.round(devices.compliancePct)
        : devEffectiveTotal > 0
          ? Math.max(0, Math.round((devEffectiveTotal - devNonCompliant) / devEffectiveTotal * 100))
          : 0)
    : 0;
  // No devices is not "100% compliant": there is nothing to be compliant.
  const devRateKnown = !!devices && !devTotalUnknown && devEffectiveTotal > 0;

  // ── Board-matched top (design: project/Overview.dc.html) — all from live data ──
  // Current open-alert counts by severity for the "Alerts by severity" bars.
  const sevCounts = useMemo(() => {
    const c = { Critical: 0, High: 0, Medium: 0, Low: 0 };
    // The server counts every open alert; the loaded list is capped.
    if (overview?.bySeverity) {
      for (const k of Object.keys(c) as (keyof typeof c)[]) c[k] = overview.bySeverity[k] ?? 0;
      return c;
    }
    for (const a of activeAlerts) if (a.severity in c) c[a.severity as keyof typeof c]++;
    return c;
  }, [activeAlerts, overview]);
  // Alerts first detected today — the board's "▲ N today" delta.
  const alertsToday = useMemo(() => {
    const today = new Date().toDateString();
    return activeAlerts.filter(a => { const d = new Date(a.detectedAt); return !isNaN(+d) && d.toDateString() === today; }).length;
  }, [activeAlerts]);
  const criticalLoaded = useMemo(() => activeAlerts.filter(a => a.severity === "Critical"), [activeAlerts]);
  const criticalUnassigned = criticalLoaded.filter(a => !a.assignedTo).length;
  // Top 5 open alerts, most severe then most recent, for the recent-alerts table.
  const recentHigh = useMemo(() => [...activeAlerts]
    .sort((a, b) => (SEV_RANK[b.severity] ?? 0) - (SEV_RANK[a.severity] ?? 0)
      || new Date(b.detectedAt).getTime() - new Date(a.detectedAt).getTime())
    .slice(0, 5), [activeAlerts]);
  const openTotal = overview?.totalActive ?? activeAlerts.length;
  // Secure Score hero gauge (r=52 → circumference ≈ 326.73; dash grows with the score).
  const scoreOk = !!secureScore?.configured && !secureScore.error;
  const scorePct = scoreOk ? secureScore!.percentage : 0;
  const scoreRing = scoreOk ? toneColor(scoreTone(scorePct)) : "var(--color-faint)";
  const GAUGE_CIRC = 2 * Math.PI * 52;
  const scoreDash = `${((scorePct / 100) * GAUGE_CIRC).toFixed(1)} ${GAUGE_CIRC.toFixed(1)}`;
  const scoreUpdated = scoreOk ? secureScore!.trend?.at(-1)?.date : undefined;
  // Points gained or lost since the newest reading that is at least a week old.
  // Null when no reading goes back that far: a shorter gap is not "this week".
  const scoreWeek = useMemo(() => {
    const t = (secureScore?.trend ?? []).filter(p => p.maxScore > 0 && p.score > 0);
    const last = t.at(-1);
    if (!last) return null;
    const cut = new Date(last.date).getTime() - 7 * 864e5;
    const before = t.filter(p => new Date(p.date).getTime() <= cut).at(-1);
    return before ? Math.round(last.score - before.score) : null;
  }, [secureScore]);
  const services = useMemo(() => serviceStatuses(serviceHealth?.issues ?? []), [serviceHealth]);
  const healthyServices = services.filter(s => s.status === "No open issue").length;
  const summaryRows = [
    { Measure: "Secure Score", Value: scoreOk ? `${scorePct}%` : "Not available" },
    { Measure: "Open alerts", Value: String(openTotal) },
    ...Object.entries(sevCounts).map(([sev, n]) => ({ Measure: `${sev} alerts`, Value: String(n) })),
    { Measure: "MFA coverage", Value: mfaKnown ? `${mfaPct}%` : "Not available" },
    { Measure: "Devices compliant", Value: devRateKnown ? `${devComplPct}%` : "Not available" },
    ...(serviceHealth ? services.map(s => ({ Measure: `Service: ${s.name}`, Value: s.status })) : []),
    { Measure: "Last collected", Value: overview?.lastRun?.completedAt ?? "Never" },
  ];

  return (
    <div className="page">
      <ExportDropdown header rows={summaryRows} filename="overview.csv"/>
      <SetupChecklist refreshKey={healthRefreshKey}/>
      {(() => {
        // Branch on the run's status, not just completedAt — an in-progress or
        // failed run is not "no collection yet" (the header shows its start time).
        const lr = overview?.lastRun;
        const completed = lr?.completedAt;
        const running = !!lr && !completed && lr.status !== "Failed";
        const runFailed = !!lr && lr.status === "Failed";
        const ageMin = completed ? (Date.now() - new Date(completed).getTime()) / 60000 : null;
        const stale = ageMin != null && ageMin > 45; // > ~3 collection cycles
        const failed = lr?.sourceFailures ?? 0;
        const ok = !!completed && !stale && failed === 0;
        // All well: the header already says when data was last collected.
        if (ok) return null;
        const tone: "warn" | "neutral" = runFailed || completed ? "warn" : "neutral";
        const c = {
          warn:    { bg: "var(--status-warn-bg)",  bd: "var(--status-warn-border)",  fg: "var(--status-warn-text)",  dot: "var(--status-warn-icon)" },
          neutral: { bg: "var(--color-raised)",    bd: "var(--color-border)",        fg: "var(--color-muted)",       dot: "var(--color-faint)" },
        }[tone];
        // Relative times here are wrapped in RelativeTime so they keep ticking —
        // a frozen "2m ago" on a banner about data freshness is self-defeating.
        const msg = !lr
          ? <>No collection yet — run a collection to populate the dashboard</>
          : running
          ? <>Collection in progress — started <RelativeTime iso={lr.startedAt}/></>
          : runFailed
          ? <>Last collection failed {lr.completedAt && <RelativeTime iso={lr.completedAt}/>} — run a collection to retry</>
          : <>Data collected <RelativeTime iso={completed}/>{stale ? " — stale, run a collection" : ""}{failed > 0 ? ` · ${failed} source${failed > 1 ? "s" : ""} failed` : " · all sources OK"}</>;
        return (
          <div role="status" aria-live="polite"
            style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 14px", marginBottom: 12,
              borderRadius: 8, background: c.bg, border: `1px solid ${c.bd}`, color: c.fg, fontSize: 12.5 }}>
            <span style={{ width: 8, height: 8, borderRadius: "50%", background: c.dot, flexShrink: 0 }}/>
            <span>{msg}</span>
            {(stale || failed > 0) && (
              // A failed *collector source* is a Vigil365 data-collection problem,
              // not a Microsoft service advisory — this used to jump to Service
              // Health, which answers a completely different question. Go to the
              // Collection Runs view, the same destination as the Collection
              // Health card, where the full per-source error is readable.
              <button onClick={() => crossNavigate({ page: "alertcenter", tab: "runs" })}
                style={{ marginLeft: "auto", background: "none", border: "none", color: c.fg, textDecoration: "underline", cursor: "pointer", fontSize: 12 }}>
                {failed > 0 ? "Which source? →" : "Details →"}
              </button>
            )}
          </div>
        );
      })()}
      {/* ── Board top (project/Overview.dc.html): Secure Score hero + 4 KPIs ── */}
      <div className="ov-hero-row">
        <button type="button" className="card ov-score" onClick={() => crossNavigate({ page: "compliance" })}
          title="Microsoft Secure Score — click to open Compliance">
          <div className="ov-gauge">
            <svg viewBox="0 0 120 120" width="112" height="112" aria-hidden="true">
              <circle cx="60" cy="60" r="52" fill="none" stroke="var(--color-border)" strokeWidth="12"/>
              {scoreOk && <circle cx="60" cy="60" r="52" fill="none" stroke={scoreRing} strokeWidth="12"
                strokeLinecap="round" strokeDasharray={scoreDash} transform="rotate(-90 60 60)"/>}
            </svg>
            <div className="ov-gauge-overlay">
              <span className="ov-gauge-pct">{scoreOk ? `${scorePct}%` : "—"}</span>
              {scoreOk && <span className="ov-gauge-pts">{Math.round(secureScore!.currentScore)} / {Math.round(secureScore!.maxScore)}</span>}
            </div>
          </div>
          <div className="ov-score-text">
            <div className="kpi-l">Microsoft Secure Score</div>
            <div className="ov-score-desc">{scoreOk
              ? <>{scoreWeek == null ? "Configuration posture across the tenant."
                  : scoreWeek === 0 ? "No change this week."
                  : `${scoreWeek > 0 ? "Up" : "Down"} ${Math.abs(scoreWeek)} point${Math.abs(scoreWeek) === 1 ? "" : "s"} this week.`}
                  {scoreUpdated && <><br/>Updated {fmtShort(scoreUpdated)}.</>}</>
              : secureScore?.error ? "Couldn't load this cycle — retry the refresh."
              : dataLoading ? "Loading Secure Score…"
              : "Run a collection to populate Secure Score."}</div>
          </div>
        </button>
        <div className="ov-kpis">
          <button type="button" className="card ov-kpi" onClick={() => crossNavigate({ page: "incidents" })}
            title="Open security alerts — click to open the alert queue">
            <div className="kpi-l">Open alerts</div>
            <div className="ov-kpi-v">{openTotal}</div>
            <div className={`ov-kpi-delta${alertsToday > 0 ? " is-up" : ""}`}>{alertsToday > 0 ? `▲ ${alertsToday} today` : "No new today"}</div>
          </button>
          <button type="button" className="card ov-kpi" onClick={() => crossNavigate({ page: "incidents", search: "critical" })}
            title="Critical open alerts — click to open the alert queue">
            <div className="kpi-l">Critical</div>
            <div className="ov-kpi-v ov-kpi-v-crit">{sevCounts.Critical}</div>
            <div className="ov-kpi-delta">{sevCounts.Critical === 0 ? "none open" : criticalUnassigned > 0 ? `${criticalUnassigned} unassigned` : criticalLoaded.length < sevCounts.Critical ? "open now" : "all assigned"}</div>
          </button>
          <button type="button" className="card ov-kpi" onClick={() => crossNavigate({ page: "identity", search: "mfa" })}
            title="MFA coverage — click to open Identity">
            <div className="kpi-l">MFA coverage</div>
            <div className="ov-kpi-v">{mfaKnown ? `${mfaPct}%` : "—"}</div>
            {mfaKnown
              ? <ProgressBar pct={mfaPct}/>
              : <div className="ov-kpi-delta">{identity?.configured ? "needs Reports.Read.All" : "no data yet"}</div>}
          </button>
          <button type="button" className="card ov-kpi" onClick={() => crossNavigate({ page: "devices" })}
            title="Device compliance — click to open Devices">
            <div className="kpi-l">Devices compliant</div>
            <div className="ov-kpi-v">{devRateKnown ? `${devComplPct}%` : "—"}</div>
            {devRateKnown
              ? <ProgressBar pct={devComplPct}/>
              : <div className="ov-kpi-delta">{devTotalUnknown ? "device total not read" : devices ? "no devices enrolled" : "no data yet"}</div>}
          </button>
        </div>
      </div>

      {/* Board row 2: Alerts by severity + Service health (real advisories). */}
      <div className="ov-split-2">
        <Card title="Alerts by severity"
          action={<button className="ov-link" onClick={() => crossNavigate({ page: "incidents" })}>View queue →</button>}>
          {openTotal > 0
            ? <MiniBarChart items={[
                { label: "Critical", value: sevCounts.Critical, color: "var(--sev-critical)" },
                { label: "High", value: sevCounts.High, color: "var(--sev-high)" },
                { label: "Medium", value: sevCounts.Medium, color: "var(--sev-medium)" },
                { label: "Low", value: sevCounts.Low, color: "var(--sev-low)" },
              ]}/>
            : <EmptyState message="No open alerts"/>}
        </Card>
        <Card title="Service health"
          badge={serviceHealth
            ? <Badge label={`${healthyServices} of ${services.length} healthy`} tone={healthyServices === services.length ? "good" : "warning"}/>
            : <Badge label="No data" tone="neutral"/>}
          action={<button className="ov-link" onClick={() => crossNavigate({ page: "servicehealth" })}>Details →</button>}>
          {serviceHealth
            ? <ServiceHealthGrid issues={serviceHealth.issues ?? []}/>
            : <EmptyState message={dataLoading ? "Loading service health…" : collectionDone ? "Couldn't load service health this cycle. Refresh to try again." : "Run a collection to load service health"}/>}
        </Card>
      </div>

      {/* Board row 3: Recent high-severity alerts + Collection health. */}
      <div className="ov-split-3">
        <div className="card ov-recent">
          <div className="card-head">
            <h2 className="card-title">Recent high-severity alerts</h2>
            <div className="card-head-right">
              <button className="ov-link" onClick={() => crossNavigate({ page: "incidents" })}>All {openTotal} →</button>
            </div>
          </div>
          {recentHigh.length > 0 ? (
            <table className="ov-rt">
              <thead>
                <tr><th className="ov-rt-th ov-rt-sev">Sev</th><th className="ov-rt-th">Alert</th><th className="ov-rt-th">User</th><th className="ov-rt-th">When</th></tr>
              </thead>
              <tbody>
                {recentHigh.map(a => (
                  <tr key={a.id} className="ov-rt-row al-clickable" {...rowActivation(() => onAlertClick(a), `Open alert: ${a.title}`)}>
                    <td className="ov-rt-td"><span className={sevClass(a.severity)}/></td>
                    <td className="ov-rt-td ov-rt-title">{a.title}</td>
                    <td className="ov-rt-td ov-rt-user">{a.userPrincipalName ? a.userPrincipalName.split("@")[0] : a.deviceName ?? "—"}</td>
                    <td className="ov-rt-td ov-rt-when" title={fmtFullTime(a.detectedAt)}>{relTime(a.detectedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <EmptyState message="No open alerts"/>
          )}
        </div>
        <CollectionHealthCard refreshKey={healthRefreshKey}/>
      </div>

      <div className="ov-more-hdr"><span>More detail</span></div>

      <div className="mid-row ov-mid-2">
        <Card title="Secure Score Trend" badge={<Badge label={trendData.length>30?"90 Days":trendData.length>0?`${trendData.length} Days`:"No data"} tone="neutral"/>} className="card-score">
          {secureScore?.configured&&trendData.length>1?(
            <>
              <div className="score-hero">
                <CircleGauge pct={secureScore.percentage} size={80} color={scoreRing}/>
                <div>
                  <div className="score-big">{secureScore.percentage}%</div>
                  <div className="score-meta">{Math.round(secureScore.currentScore)} / {Math.round(secureScore.maxScore)} pts</div>
                  <div className="score-meta" data-inline-style="inline-c98a9f1869">Updated {fmtShort(secureScore.trend.at(-1)?.date)}</div>
                </div>
              </div>
              <div className="trend-chart"><LineChart data={trendData}/></div>
            </>
          ):(
            <EmptyState message={
              secureScore?.configured ? "Collecting trend data — check back after first run"
              : secureScore?.error ? "Couldn't load Secure Score this cycle — retry the refresh"
              : dataLoading ? "Loading Secure Score…"
              : collectionDone ? "Secure Score data unavailable — retry the refresh"
              : "Configure Graph credentials then run a collection"
            }/>
          )}
        </Card>
        <Card title="Defender Alerts"
          badge={defenderAlerts?.configured && !defenderAlerts.error
            ? <Badge label={`${defenderAlerts.total} active`} tone={defenderAlerts.total>0?"error":"good"}/>
            : <Badge label="No data" tone="neutral"/>}>
          {defenderAlerts?.configured && !defenderAlerts.error && defenderAlerts.total > 0 ? (
            <>
              <div className="stat-row4">
                {(["critical","high","medium","low"] as const).map(sev=>(
                  <StatBox key={sev} value={defenderAlerts.bySeverity?.[sev]??0} label={sev.charAt(0).toUpperCase()+sev.slice(1)}
                    color={sev==="critical"?"var(--dot-critical)":sev==="high"?"var(--dot-high)":sev==="medium"?"var(--dot-medium)":"var(--dot-info)"}/>
                ))}
              </div>
              <div className="mini-list" data-inline-style="inline-5313025c2e">
                <SectHdr>RECENT ALERTS</SectHdr>
                {defenderAlerts.alerts.slice(0,5).map((a,i)=>(
                  <div key={i} className="mini-row al-clickable" {...rowActivation(onNavigateAlertCenter)} data-inline-style="inline-7c0f86ab54">
                    <span className={sevClass(a.severity)}/>
                    <span className="mr-user" data-inline-style="inline-126244f135">{a.title??"Unknown"}</span>
                    <Badge label={fmtDefenderSource(a.serviceSource??a.severity)} tone="neutral"/>
                  </div>
                ))}
              </div>
            </>
          ) : defenderAlerts?.error ? (
            <EmptyState icon={<ShieldAlert size={24}/>} message={`Needs SecurityAlert.Read.All permission`}/>
          ) : (
            <EmptyState icon={<ShieldAlert size={24}/>} message="Run a collection to load Defender alerts"/>
          )}
        </Card>
      </div>

      <div className="lower-row ov-lower-3">
        <Card title="Risky Users"
          badge={(() => { const r = alerts.filter(a=>a.alertType==="RiskyUser"&&!a.isResolved).length; return r>0?<Badge label={`${r} at risk`} tone="error"/>:<Badge label="All clear" tone="good"/>; })()}>
          {(() => {
            const riskyUsers = alerts.filter(a=>a.alertType==="RiskyUser"&&!a.isResolved);
            const mfaMissing = alerts.filter(a=>a.alertType==="MfaStatus"&&!a.isResolved);
            const risky = alerts.filter(a=>a.alertType==="RiskySignIn"&&!a.isResolved);
            return (
              <>
                <div className="stat-row3">
                  <StatBox value={riskyUsers.length} label="Risky Users" color={riskyUsers.length>0?"var(--status-error-text)":undefined}/>
                  <StatBox value={mfaMissing.length} label="No MFA" color={mfaMissing.length>0?"var(--status-warn-text)":undefined}/>
                  <StatBox value={risky.length} label="Risky Sign-ins" color={risky.length>0?"var(--status-warn-text)":undefined}/>
                </div>
                {riskyUsers.length>0&&(
                  <div className="mini-list">
                    <SectHdr>AT-RISK USERS</SectHdr>
                    {riskyUsers.slice(0,4).map((a,i)=>(
                      <div key={i} className="mini-row al-clickable" {...rowActivation(()=>onAlertClick(a))} data-inline-style="inline-7c0f86ab54">
                        <span className={sevClass(a.severity)}/>
                        <span className="mr-user">{a.userPrincipalName??a.title}</span>
                        <Badge label={a.severity} tone={a.severity==="High"||a.severity==="Critical"?"error":"warning"}/>
                      </div>
                    ))}
                  </div>
                )}
                {riskyUsers.length===0&&<EmptyState icon={<Activity size={24} color="var(--status-good-icon)"/>} message="No risky users detected"/>}
              </>
            );
          })()}
        </Card>
        <Card title="Alerts by Service">
          <div className="stat-row2">
            <StatBox value={overview?.totalActive??0} label="Total Active"/>
            <StatBox value={overview?.highPriority??0} label="High Priority" color={(overview?.highPriority??0)>0?"var(--status-error-text)":undefined}/>
          </div>
          {(overview?.byService??[]).length>0 ? (
            <div className="mini-list">
              <SectHdr>BREAKDOWN BY SERVICE</SectHdr>
              {(overview?.byService??[]).map((s,i)=>(
                <div key={i} className="mini-row al-clickable" {...rowActivation(() => crossNavigate({ page: s.service === "EntraId" ? "identity" : s.service === "DefenderXdr" ? "alertcenter" : s.service === "Intune" ? "devices" : s.service === "ExchangeOnline" ? "email" : "servicehealth" }))} data-inline-style="inline-7c0f86ab54">
                  <Database size={11} color="var(--color-muted)"/>
                  <span className="mr-user">{fmtService(s.service)}</span>
                  <Badge label={String(s.count)} tone={s.count>10?"error":s.count>3?"warning":"neutral"}/>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState icon={<Database size={24}/>} message="Run a collection to see alert breakdown"/>
          )}
        </Card>
        <Card title="Device Compliance"
          badge={devNonCompliant>0?<Badge label={`${devNonCompliant} non-compliant`} tone={devNonCompliant>3?"error":"warning"}/>:devTotalUnknown?<Badge label="Device total not read" tone="neutral"/>:devices&&devEffectiveTotal===0?<Badge label="No devices" tone="neutral"/>:<Badge label="All compliant" tone="good"/>}>
          <div className="device-hero">
            {!devTotalUnknown && <CircleGauge pct={devices ? devComplPct : 0} size={70} color={devices && (devices.totalDevices??0)>0 ? undefined : "var(--color-muted)"}/>}
            <div className="stat-col">
              <StatBox value={devices && !devTotalUnknown ? Math.max(0, devEffectiveTotal - devNonCompliant) : "—"} label="Compliant"/>
              <StatBox value={devNonCompliant} label="Non-compliant" color={devNonCompliant>0?"var(--status-error-text)":undefined}/>
            </div>
          </div>
          {(devices?.nonCompliantDevices.length??0)>0?(
            <div className="mini-list">
              {devices!.nonCompliantDevices.slice(0,3).map((d,i)=>(
                <div key={i} className="mini-row al-clickable" {...rowActivation(() => crossNavigate({ page: "devices", search: d.deviceName ?? "" }))} data-inline-style="inline-7c0f86ab54">
                  <Monitor size={11} color="var(--color-muted)"/>
                  <span className="mr-user">{d.deviceName??"Unknown device"}</span>
                  <span className="mr-date">{d.userPrincipalName?.split("@")[0]}</span>
                </div>
              ))}
            </div>
          ):(
            !devices
              ?<EmptyState message="Run a collection to load device data"/>
              :devNonCompliant===0
                ?<EmptyState message={devTotalUnknown ? "No non-compliant devices reported. The device total could not be read; see the Devices page." : devEffectiveTotal===0 ? "No managed devices found. Enrol devices in Intune to see compliance here." : "All devices are compliant"}/>
                :<EmptyState message={`${devNonCompliant} non-compliant reported by Intune summary`}/>
          )}
        </Card>
      </div>

      <div className="footer-row">
        <Card title="Recent Admin Activity" badge={<Badge label={`${identity?.recentAdminActivity.length??0} events`} tone="neutral"/>}>
          {(identity?.recentAdminActivity.length??0)===0
            ?(
              <EmptyState icon={<User size={28}/>}
                message="No admin activity — requires AuditLog.Read.All permission"/>
            ):(
              <div className="act-list">
                {identity!.recentAdminActivity.slice(0,6).map((a,i)=>(
                  <div key={i} className="act-row">
                    <User size={12}/>
                    <div className="act-body">
                      <span className="act-who">{a.initiatedByUser?.split("@")[0]??"System"}</span>
                      <span className="act-what"> {a.activityDisplayName}</span>
                    </div>
                    <span className="act-date">{fmtDate(a.activityDateTime)}</span>
                  </div>
                ))}
              </div>
            )
          }
        </Card>
        <Card title="Top Improvement Actions" action={<button className="btn-export" onClick={() => crossNavigate({ page: "compliance" })}>View <ChevronRight size={13}/></button>}>
          <div className="impr-list">
            {(overview?.byService??[]).length===0
              ?<EmptyState message="Run a collection to see recommendations"/>
              :overview!.byService.map((s,i)=>(
                <div key={i} className="impr-row al-clickable" {...rowActivation(() => crossNavigate({ page: s.service === "EntraId" ? "identity" : s.service === "DefenderXdr" ? "alertcenter" : s.service === "Intune" ? "devices" : s.service === "ExchangeOnline" ? "email" : "servicehealth" }))} data-inline-style="inline-7c0f86ab54">
                  <div className="impr-icon"><TrendingUp size={12}/></div>
                  <span className="impr-text">Review {fmtService(s.service)} — {s.count} active alert{s.count!==1?"s":""}</span>
                  <Badge label={`${s.count} open`} tone={s.count>10?"error":s.count>3?"warning":"neutral"}/>
                </div>
              ))
            }
          </div>
        </Card>
        {(() => {
          const triggered = overviewTriggered;
          const enabledPolicies = alertPolicies.filter(p => p.enabled).length;
          const todayAlerts = triggered.filter(a => new Date(a.triggeredAt).toDateString() === new Date().toDateString()).length;
          const recent3 = [...triggered].sort((a,b)=>new Date(b.triggeredAt).getTime()-new Date(a.triggeredAt).getTime()).slice(0,3);
          return (
            <Card title="Alert rules" action={<button className="btn-export" onClick={onNavigateAlertCenter}>View All</button>}>
              <div className="stat-row2">
                <StatBox value={enabledPolicies} label="Active Policies"/>
                <StatBox value={todayAlerts} label="Triggered Today" color={todayAlerts>0?"var(--status-error-text)":undefined}/>
              </div>
              {recent3.length > 0 ? (
                <div className="mini-list" data-inline-style="inline-5313025c2e">
                  <SectHdr>RECENT TRIGGERED</SectHdr>
                  {recent3.map((a,i)=>(
                    <div key={i} className="mini-row al-clickable" {...rowActivation(onNavigateAlertCenter)} data-inline-style="inline-7c0f86ab54">
                      <span className={sevClass(a.severity)}/>
                      <span className="mr-user" data-inline-style="inline-126244f135">{a.policyName}</span>
                      <span className="mr-date" title={fmtFullTime(a.triggeredAt)}>{relTime(a.triggeredAt)}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState icon={<Bell size={22}/>} message="No alerts triggered yet"/>
              )}
            </Card>
          );
        })()}
      </div>
    </div>
  );
}
