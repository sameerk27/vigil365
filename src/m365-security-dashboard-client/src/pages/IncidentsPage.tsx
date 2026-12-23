import React, { useState, useMemo, useEffect } from "react";
import { ShieldAlert, AlertCircle, AlertTriangle, Bell, Search, ExternalLink } from "lucide-react";
import { SecurityAlert, ServiceHealthData, DefenderAlertsData, SecurityIncidentsData, DefenderAlert, SecurityIncident, Tone } from "../services/types";
import { fmtDate, relTime, fmtDefenderSource, fmtService, sevColor, severityRank, PORTAL } from "../services/utils";
import { DefenderAlertModal, DetailModal, DetailField, KpiTile, Card, Badge, MiniBarChart, InlineError, ExportDropdown, rowActivation, LineChart, EmptyState, SevMark, SortTh } from "../components/SharedComponents";
import { consumeNavSeed } from "../services/api";
import { alertKey, duplicateCopies, incidentKey } from "../services/defenderCopies";
import { FilterPresets } from "../components/FilterPresets";
import { SegmentedTabs } from "../components/ui";

export type UnifiedItem =
  | { kind: "alert"; data: SecurityAlert }
  | { kind: "defender"; data: DefenderAlert }
  | { kind: "incident"; data: SecurityIncident }
  /** `alert` is the stored alert behind the advisory, when it is loaded: it carries the triage state. */
  | { kind: "advisory"; data: ServiceHealthData["issues"][number]; alert?: SecurityAlert };

export type IncidentFilter = "all" | "alerts" | "defender" | "incidents" | "advisories";

/** The board's Status column. A Vigil365 alert's state is its local triage
 *  (never written back to M365): open → New, a disposition → its stage, resolved → Resolved. */
function alertStatus(a: SecurityAlert): { label: string; tone: Tone } {
  if (a.isResolved) return { label: "Resolved", tone: "good" };
  if (a.disposition === "false_positive") return { label: "Dismissed", tone: "neutral" };
  if (a.disposition === "escalated") return { label: "Escalated", tone: "error" };
  if (a.disposition === "reviewed") return { label: "Investigating", tone: "info" };
  return { label: "New", tone: "warning" };
}
/** Tone for a Microsoft-supplied status string (Defender alert / incident). */
function statusTone(s: string | undefined): Tone {
  const l = (s ?? "").toLowerCase();
  if (l.includes("resolv")) return "good";
  if (l.includes("new")) return "warning";
  if (l.includes("progress") || l.includes("active")) return "info";
  return "neutral";
}
/** "inProgress" and "newAlert" as Microsoft sends them, in words. */
const words = (s?: string | null) => s ? s.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, c => c.toUpperCase()).replace(/ ([A-Z])/g, (_, c: string) => ` ${c.toLowerCase()}`) : "—";

type QueueSort = "severity" | "title" | "service" | "entity" | "status" | "assignee" | "detected";
const itemWhen = (i: UnifiedItem) => (i.kind === "alert" || i.kind === "advisory" ? i.data.detectedAt : i.data.createdDateTime) ?? "";
const time = (iso: string) => +new Date(iso) || 0;
/** What the Service, Entity, Status and Assignee columns say, so sorting and export match the screen. */
function cells(i: UnifiedItem, incidentAlerts: Record<string, number>): { title: string; service: string; entity: string; status: string; tone: Tone; assignee: string } {
  if (i.kind === "defender") return { title: i.data.title ?? "", service: fmtDefenderSource(i.data.serviceSource ?? "Defender"), entity: "—",
    status: words(i.data.status), tone: statusTone(i.data.status), assignee: i.data.assignedTo || "Unassigned" };
  if (i.kind === "incident") {
    const n = i.data.id ? incidentAlerts[i.data.id] ?? 0 : 0;
    return { title: i.data.displayName ?? "Security Incident", service: "Incident", entity: n > 0 ? `${n} alert${n === 1 ? "" : "s"}` : "—",
      status: words(i.data.status), tone: statusTone(i.data.status), assignee: i.data.assignedTo || "Unassigned" };
  }
  const a = i.kind === "advisory" ? i.alert : i.data;
  const st = a ? alertStatus(a) : { label: "Advisory", tone: "warning" as Tone };
  return { title: i.data.title, service: i.kind === "advisory" ? fmtService("ServiceHealth") : fmtService(i.data.service),
    entity: a?.userPrincipalName || a?.deviceName || "—", status: st.label, tone: st.tone, assignee: a ? a.assignedTo || "Unassigned" : "—" };
}

export function IncidentsPage({ alerts: recentAlerts, alertsTotal, serviceHealth, defenderAlerts, securityIncidents, onAlertClick }:
  { alerts: SecurityAlert[]; alertsTotal?: number; serviceHealth: ServiceHealthData|null; defenderAlerts: DefenderAlertsData|null; securityIncidents: SecurityIncidentsData|null; onAlertClick:(a:SecurityAlert)=>void }) {
  // The feed also holds resolved rows (a registered MFA user is one), and this page lists open work.
  const openAlerts = useMemo(() => recentAlerts.filter(a => !a.isResolved), [recentAlerts]);
  // Loading stops at a limit. When more are open, say so rather than letting this
  // page silently disagree with Overview's full-database count.
  const notLoaded = Math.max(0, (alertsTotal ?? 0) - openAlerts.length);
  // Service issues are listed as advisories; the stored alert behind each one is the same thing twice.
  const alerts = useMemo(() => serviceHealth ? openAlerts.filter(a => a.service !== "ServiceHealth") : openAlerts, [openAlerts, serviceHealth]);
  const [search, setSearch] = useState("");
  const [severity, setSeverity] = useState("");
  const [typeFilter, setTypeFilter] = useState<IncidentFilter>("all");
  const [dateRange, setDateRange] = useState<"all"|"24h"|"7d"|"30d">("all");
  const [sortBy, setSortBy] = useState<QueueSort>("severity");
  const [sortDir, setSortDir] = useState<"asc"|"desc">("asc");
  const onSort = (col: QueueSort) => {
    if (col === sortBy) setSortDir(d => d === "asc" ? "desc" : "asc");
    else { setSortBy(col); setSortDir(col === "detected" ? "desc" : "asc"); }
  };
  // Overview's Critical tile opens the queue on critical alerts.
  useEffect(() => { const seed = consumeNavSeed("incidents"); if (seed === "critical") setSeverity(seed); else if (seed) setSearch(seed); }, []);
  const [selectedDefender, setSelectedDefender] = useState<DefenderAlert|null>(null);
  const [selectedIncident, setSelectedIncident] = useState<SecurityIncident|null>(null);

  // Incident ↔ alert join (P4.2): defender alerts carry incidentId; incidents have id.
  const allDefenderAlerts = defenderAlerts?.alerts ?? [];
  const allIncidents = securityIncidents?.incidents ?? [];
  const memberAlerts = useMemo(
    () => selectedIncident ? allDefenderAlerts.filter(a => a.incidentId && a.incidentId === selectedIncident.id) : [],
    [selectedIncident, allDefenderAlerts]);
  const parentIncident = useMemo(
    () => selectedDefender?.incidentId ? allIncidents.find(i => i.id === selectedDefender.incidentId) ?? null : null,
    [selectedDefender, allIncidents]);
  const alertCountByIncident = useMemo(() => {
    const m: Record<string, number> = {};
    for (const a of allDefenderAlerts) if (a.incidentId) m[a.incidentId] = (m[a.incidentId] ?? 0) + 1;
    return m;
  }, [allDefenderAlerts]);

  const unified = useMemo((): UnifiedItem[] => {
    const alertItems: UnifiedItem[] = alerts.map(a=>({ kind:"alert", data:a }));
    const defenderItems: UnifiedItem[] = (defenderAlerts?.alerts??[]).map(d=>({ kind:"defender", data:d }));
    const incidentItems: UnifiedItem[] = (securityIncidents?.incidents??[]).map(i=>({ kind:"incident", data:i }));
    const advisoryItems: UnifiedItem[] = (serviceHealth?.issues??[]).map(i=>({ kind:"advisory", data:i, alert:openAlerts.find(a=>a.id===i.id) }));
    return [...defenderItems, ...incidentItems, ...alertItems, ...advisoryItems];
  }, [alerts, openAlerts, defenderAlerts, securityIncidents, serviceHealth]);
  // Microsoft's Exchange issues are collected twice: as a mail-flow alert and as an advisory. The full
  // list shows the alert; the Advisories tab still shows every advisory.
  const everything = useMemo(() => {
    const mailFlow = new Set(alerts.filter(a => a.alertType === "MailFlowIssue" && a.externalId).map(a => a.externalId));
    // Defender items come twice too: live from Microsoft, and the copy the collector stored. The full
    // list shows one; the Defender, Incidents and Vigil365 tabs still show their own.
    const copies = duplicateCopies(alerts, { alerts: defenderAlerts?.alerts ?? [], incidents: securityIncidents?.incidents ?? [] });
    return unified.filter(i => {
      if (i.kind === "advisory") return !(i.data.externalId && mailFlow.has(i.data.externalId));
      if (i.kind === "alert") return !copies.storedIds.has(i.data.id);
      return !(i.data.id && copies.liveKeys.has(i.kind === "defender" ? alertKey(i.data.id) : incidentKey(i.data.id)));
    });
  }, [unified, alerts, defenderAlerts, securityIncidents]);

  const filtered = useMemo(() => {
    let items = typeFilter==="all" ? everything : unified;
    if (typeFilter==="alerts") items=items.filter(i=>i.kind==="alert");
    if (typeFilter==="defender") items=items.filter(i=>i.kind==="defender");
    if (typeFilter==="incidents") items=items.filter(i=>i.kind==="incident");
    if (typeFilter==="advisories") items=items.filter(i=>i.kind==="advisory");
    if (dateRange!=="all") {
      const cutoff = new Date();
      if (dateRange==="24h") cutoff.setHours(cutoff.getHours()-24);
      else if (dateRange==="7d") cutoff.setDate(cutoff.getDate()-7);
      else if (dateRange==="30d") cutoff.setDate(cutoff.getDate()-30);
      items = items.filter(i => {
        const dt = i.kind==="alert"?i.data.detectedAt:i.kind==="defender"?i.data.createdDateTime:i.kind==="incident"?i.data.createdDateTime:i.data.detectedAt;
        return dt ? new Date(dt)>=cutoff : true;
      });
    }
    if (severity) {
      const sl = severity.toLowerCase();
      items=items.filter(i=>{
        if (i.kind==="alert") return i.data.severity.toLowerCase()===sl;
        if (i.kind==="defender") return i.data.severity.toLowerCase()===sl;
        if (i.kind==="incident") return i.data.severity.toLowerCase()===sl;
        return i.data.severity.toLowerCase()===sl;
      });
    }
    if (search) {
      const q=search.toLowerCase();
      items=items.filter(i=>{
        if (i.kind==="alert") return i.data.title.toLowerCase().includes(q)||(i.data.userPrincipalName?.toLowerCase().includes(q)??false)||(i.data.deviceName?.toLowerCase().includes(q)??false);
        if (i.kind==="defender") return (i.data.title??'').toLowerCase().includes(q)||(i.data.serviceSource??'').toLowerCase().includes(q);
        if (i.kind==="incident") return (i.data.displayName??'').toLowerCase().includes(q);
        return i.data.title.toLowerCase().includes(q);
      });
    }
    // Triage order: worst first (severity), then most recent. The queue must lead
    // with the item an analyst should look at now, regardless of source.
    const dir = sortDir === "asc" ? 1 : -1;
    const by = (a: UnifiedItem, b: UnifiedItem): number => {
      if (sortBy === "severity") return severityRank(a.data.severity) - severityRank(b.data.severity);
      if (sortBy === "detected") return time(itemWhen(a)) - time(itemWhen(b));
      return cells(a, alertCountByIncident)[sortBy].localeCompare(cells(b, alertCountByIncident)[sortBy]);
    };
    return [...items].sort((a, b) => dir * by(a, b) || time(itemWhen(b)) - time(itemWhen(a)));
  }, [unified, everything, typeFilter, severity, search, dateRange, sortBy, sortDir, alertCountByIncident]);

  const dbBySeverity = useMemo(() =>
    alerts.reduce((acc,a)=>({...acc,[(a.severity??"unknown").toLowerCase()]:(acc[(a.severity??"unknown").toLowerCase()]??0)+1}),{} as Record<string,number>),
  [alerts]);

  const defenderCount = defenderAlerts?.total ?? 0;
  const incidentCount = securityIncidents?.total ?? 0;
  const advisoryCount = serviceHealth?.total ?? 0;

  const counts: Record<IncidentFilter,number> = {
    all: everything.length,
    defender: defenderCount,
    incidents: incidentCount,
    alerts: alerts.length,
    advisories: advisoryCount,
  };

  const allSeverities = ["critical","high","medium","low","informational","unknown"];

  return (
    <div className="page">
      {selectedDefender&&<DefenderAlertModal alert={selectedDefender} onClose={()=>setSelectedDefender(null)}
        parentIncident={parentIncident}
        onOpenIncident={parentIncident ? () => { const inc = parentIncident; setSelectedDefender(null); setSelectedIncident(inc); } : undefined}/>}
      {selectedIncident && (
        <DetailModal
          title={selectedIncident.displayName ?? "Security Incident"}
          subtitle={`${selectedIncident.severity} · ${selectedIncident.status}`}
          onClose={()=>setSelectedIncident(null)}
          portalUrl={selectedIncident.incidentWebUrl ?? (selectedIncident.id ? `${PORTAL.defenderIncidents}/${selectedIncident.id}` : PORTAL.defenderIncidents)}
          portalLabel="View in Defender XDR"
        >
          <DetailField label="Incident ID" value={selectedIncident.id} copy={!!selectedIncident.id}/>
          <DetailField label="Display Name" value={selectedIncident.displayName}/>
          <DetailField label="Severity" value={selectedIncident.severity}/>
          <DetailField label="Status" value={selectedIncident.status}/>
          <DetailField label="Classification" value={selectedIncident.classification}/>
          <DetailField label="Assigned To" value={selectedIncident.assignedTo}/>
          <DetailField label="Created" value={selectedIncident.createdDateTime ? `${relTime(selectedIncident.createdDateTime)} (${fmtDate(selectedIncident.createdDateTime)})` : undefined} title={fmtDate(selectedIncident.createdDateTime)}/>
          <DetailField label="Last Updated" value={selectedIncident.lastUpdateDateTime ? `${relTime(selectedIncident.lastUpdateDateTime)} (${fmtDate(selectedIncident.lastUpdateDateTime)})` : undefined} title={fmtDate(selectedIncident.lastUpdateDateTime)}/>
          {(selectedIncident.customTags?.length ?? 0) > 0 && <DetailField label="Tags" value={selectedIncident.customTags.join(", ")}/>}
          <div className="dm-section-hdr">Member alerts {memberAlerts.length ? `(${memberAlerts.length})` : ""}</div>
          {memberAlerts.length === 0 ? (
            <div data-inline-style="inline-1ce392ca18">
              {defenderAlerts?.error ? "Defender alerts unavailable." : "No correlated Defender alerts loaded for this incident."}
            </div>
          ) : (
            <div className="incident-member-alerts">
              {memberAlerts.map((a, i) => {
                const sev = a.severity.charAt(0).toUpperCase() + a.severity.slice(1);
                return (
                  <button type="button" key={a.id ?? i} className="member-alert-row"
                    onClick={() => { const al = a; setSelectedIncident(null); setSelectedDefender(al); }}>
                    <span className={`sev-pill sev-pill-${sev.toLowerCase()==="informational"?"info":sev.toLowerCase()}`}>{sev}</span>
                    <span className="member-alert-title trunc" title={a.title ?? undefined}>{a.title ?? "Defender alert"}</span>
                    <span className="member-alert-date">{relTime(a.createdDateTime) || fmtDate(a.createdDateTime)}</span>
                  </button>
                );
              })}
            </div>
          )}
          {selectedIncident.description && <><div className="dm-section-hdr">Description</div><div className="dm-desc-block">{selectedIncident.description}</div></>}
          {selectedIncident.recommendedActions && <><div className="dm-section-hdr">Recommended Actions</div><div className="dm-desc-block">{selectedIncident.recommendedActions}</div></>}
        </DetailModal>
      )}

      <div className="queue-bar">
        <SegmentedTabs<IncidentFilter> ariaLabel="Filter by source" active={typeFilter} onChange={setTypeFilter} tabs={[
          { id: "all", label: `All (${counts.all})` },
          { id: "defender", label: `Defender (${defenderCount})` },
          { id: "incidents", label: `Incidents (${incidentCount})` },
          { id: "alerts", label: `Vigil365 (${alerts.length})` },
          { id: "advisories", label: `Advisories (${advisoryCount})` },
        ]}/>
        <select value={severity} onChange={e=>setSeverity(e.target.value)} className="filter-sel" aria-label="Filter by severity">
          <option value="">All severities</option>
          {allSeverities.map(s=><option key={s} value={s}>{s.charAt(0).toUpperCase()+s.slice(1)}</option>)}
        </select>
        <select value={dateRange} onChange={e=>setDateRange(e.target.value as typeof dateRange)} className="filter-sel" aria-label="Filter by date">
          <option value="all">All time</option>
          <option value="24h">Last 24 hours</option>
          <option value="7d">Last 7 days</option>
          <option value="30d">Last 30 days</option>
        </select>
        <label className="search-box">
          <Search size={14}/>
          <input value={search} onChange={e=>setSearch(e.target.value)}
            placeholder="Title, user or source" className="search-input"/>
        </label>
        <div className="queue-bar-end">
          {(search||severity||typeFilter!=="all"||dateRange!=="all")&&(
            <button className="btn-apply" onClick={()=>{setSearch("");setSeverity("");setTypeFilter("all");setDateRange("all");}}>Clear</button>
          )}
          <FilterPresets pageKey="incidents" filters={{search,severity,typeFilter,dateRange}}
            onLoad={f=>{setSearch(f.search??"");setSeverity(f.severity??"");setTypeFilter((f.typeFilter as IncidentFilter|undefined)||"all");setDateRange((f.dateRange as "all"|"24h"|"7d"|"30d"|undefined)||"all");}}/>
          <ExportDropdown
            rows={filtered.map(i=>{
              const c = cells(i, alertCountByIncident);
              return { Source:{ alert:"Vigil365 Alerts", defender:"Defender", incident:"Incident", advisory:"Advisory" }[i.kind], Title:c.title, Severity:i.data.severity,
                User:i.kind==="alert" ? i.data.userPrincipalName??"" : "", Status:c.status, Assignee:c.assignee, Detected:itemWhen(i) };
            })}
            filename="incidents.csv"
            // Only the Vigil365-alert portion is capped; Defender,
            // incidents and advisories are fully loaded. So the true scope is
            // what is on screen plus the alerts the cap hid.
            scopeTotal={notLoaded > 0 ? filtered.length + notLoaded : undefined}
          />
        </div>
      </div>
      {notLoaded > 0 && (
        <div className="trunc-notice">
          Showing the newest {openAlerts.length.toLocaleString("en-GB")} of {alertsTotal!.toLocaleString("en-GB")} open alerts.
          Search, filters and export cover only these. Resolve or fix some to bring older ones into the list.
        </div>
      )}

      <section className="card" aria-label="Alert queue">
        <div className="tbl-wrap">
          <table className="data-tbl queue-tbl">
            <thead>
              <tr>
                {([["severity","Severity"],["title","Alert"],["service","Service"],["entity","Entity"],["status","Status"],["assignee","Assignee"],["detected","Detected"]] as [QueueSort, string][])
                  .map(([col, label]) => <SortTh key={col} label={label} col={col} sortBy={sortBy} sortDir={sortDir} onSort={onSort}/>)}
              </tr>
            </thead>
            <tbody>
              {filtered.length===0&&<tr><td colSpan={7} className="td-empty">No items match current filters.</td></tr>}
              {filtered.map((item,idx)=>{
                const c = cells(item, alertCountByIncident);
                const when = itemWhen(item);
                const open = item.kind==="defender" ? () => setSelectedDefender(item.data)
                  : item.kind==="incident" ? () => setSelectedIncident(item.data)
                  : item.kind==="alert" ? () => onAlertClick(item.data)
                  : item.alert ? () => onAlertClick(item.alert!) : undefined;
                const kind = item.kind==="defender" ? "Defender alert" : item.kind==="incident" ? "incident" : item.kind==="advisory" ? "advisory" : "alert";
                const link = item.kind==="advisory" ? item.data.portalUrl : undefined;
                return (
                  <tr key={item.kind==="alert" ? `db-${item.data.service}-${item.data.id}` : `${item.kind}-${item.data.id ?? idx}`}
                    {...(open ? { className: "tbl-row-click", ...rowActivation(open, `Open ${kind} ${c.title}`) } : {})}>
                    <td><SevMark level={item.data.severity}/></td>
                    <td className="al-title" title={(item.kind==="alert"||item.kind==="advisory") && item.data.description || c.title}>{c.title}</td>
                    <td>{c.service}</td>
                    <td className="queue-entity trunc" title={c.entity !== "—" ? c.entity : undefined}>{c.entity}</td>
                    <td>{!open && link
                      ? <a href={link} target="_blank" rel="noopener noreferrer" className="portal-link" aria-label="Open advisory in M365 admin center">Open <ExternalLink size={11}/></a>
                      : <Badge label={c.status} tone={c.tone}/>}</td>
                    <td>{c.assignee}</td>
                    <td className="al-date" title={fmtDate(when)}>{relTime(when) || fmtDate(when)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {filtered.length < everything.length && <div className="tbl-count">{filtered.length} of {everything.length} open items</div>}
        </div>
      </section>

      <div className="ov-more-hdr"><span>More detail</span></div>

      <div className="kpi-row kpi-row-5">
        <KpiTile icon={<ShieldAlert size={18}/>} label="DEFENDER ALERTS" value={defenderCount}
          sub={defenderAlerts?.error?"Permission needed":"Active, unresolved"} tone={defenderCount>0?"error":"good"}
          active={typeFilter==="defender"} onClick={()=>{setSeverity("");setTypeFilter("defender");}}/>
        <KpiTile icon={<AlertCircle size={18}/>} label="SECURITY INCIDENTS" value={incidentCount}
          sub={securityIncidents?.error?"Permission needed":"Active incidents"} tone={incidentCount>0?"warning":"good"}
          active={typeFilter==="incidents"} onClick={()=>{setSeverity("");setTypeFilter("incidents");}}/>
        <KpiTile icon={<AlertTriangle size={16}/>} label="CRITICAL ALERTS"
          value={dbBySeverity["critical"]??0}
          sub="Critical severity, unresolved"
          tone={(dbBySeverity["critical"]??0)>0?"error":"good"}
          active={typeFilter==="alerts"&&severity==="critical"} onClick={()=>{setTypeFilter("alerts");setSeverity("critical");}}/>
        <KpiTile icon={<AlertTriangle size={16}/>} label="HIGH ALERTS"
          value={dbBySeverity["high"]??0}
          sub="High severity, unresolved"
          tone={(dbBySeverity["high"]??0)>0?"warning":"good"}
          active={typeFilter==="alerts"&&severity==="high"} onClick={()=>{setTypeFilter("alerts");setSeverity("high");}}/>
        <KpiTile icon={<Bell size={18}/>} label="M365 ADVISORIES" value={advisoryCount} sub="Active advisories" tone={advisoryCount>0?"warning":"good"}
          active={typeFilter==="advisories"} onClick={()=>{setSeverity("");setTypeFilter("advisories");}}/>
      </div>

      {(defenderAlerts?.configured && !defenderAlerts.error && defenderCount > 0) && (
        <Card title="Defender — By Source" badge={<Badge label={`${defenderCount} alerts`} tone="error"/>}>
          <MiniBarChart items={Object.entries(defenderAlerts.bySource??{}).map(([k,v])=>({ label:fmtDefenderSource(k), value:v, color:"var(--dot-high)" }))}/>
        </Card>
      )}
      {(securityIncidents?.configured && !securityIncidents.error && (securityIncidents.mitre || securityIncidents.trend)) && (
        <div className="two-col">
          <Card title="Incident Threat Trend (7d)" badge={<Badge label="Incidents" tone="neutral"/>}>
            {securityIncidents.trend && securityIncidents.trend.length > 0 ? (
              <LineChart data={securityIncidents.trend} color="var(--status-warn-icon)" />
            ) : (
              <EmptyState icon={<ShieldAlert size={28}/>} message="No recent incident trend data" />
            )}
          </Card>
          <Card title="Top MITRE Techniques" badge={<Badge label={securityIncidents.mitre?.length.toString() ?? "0"} tone="neutral"/>}>
            {securityIncidents.mitre && securityIncidents.mitre.length > 0 ? (
              <div className="mini-list">
                <table className="data-tbl">
                  <thead><tr><th scope="col">Technique</th><th scope="col">Alerts</th></tr></thead>
                  <tbody>
                    {securityIncidents.mitre.map((m, i) => (
                      <tr key={i}>
                        <td>
                          <a href={`https://attack.mitre.org/techniques/${m.technique.replace(".", "/") || m.technique}`} target="_blank" rel="noopener noreferrer" className="mitre-tag">{m.technique}</a>
                        </td>
                        <td><Badge label={m.count.toString()} tone="warning" /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState icon={<ShieldAlert size={28}/>} message="No MITRE techniques found" />
            )}
          </Card>
        </div>
      )}
      {(defenderAlerts?.error || securityIncidents?.error) && (
        <Card title="Missing Permissions" badge={<Badge label="Action Required" tone="error"/>}>
          <div data-inline-style="inline-379fabac31">
            {defenderAlerts?.error && (
              <InlineError title="Defender alerts unavailable" perm="SecurityAlert.Read.All"
                message={`Could not load Microsoft Defender alerts (${defenderAlerts.error}).`}/>
            )}
            {securityIncidents?.error && (
              <InlineError title="Security incidents unavailable" perm="SecurityIncident.Read.All"
                message={`Could not load security incidents (${securityIncidents.error}).`}/>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
