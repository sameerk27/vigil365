import React, { useState, useMemo } from "react";
import { Activity, Search, ShieldCheck } from "lucide-react";
import { ServiceHealthData } from "../services/types";
import { fmtDate, fmtFullTime, matchesQuery, relTime } from "../services/utils";
import { DetailModal, DetailField, KpiTile, Card, Badge, EmptyState, ExportDropdown, SortTh, rowActivation } from "../components/SharedComponents";
import { ServiceHealthGrid, issueKind, serviceOf, serviceStatuses, splitIssue } from "../components/ServiceHealthGrid";

type SortCol = "issue" | "service" | "type" | "started";
const KIND_ORDER = { Incident: 0, Advisory: 1, Other: 2 };
const kindTone = (k: keyof typeof KIND_ORDER) => k === "Incident" ? "error" : k === "Advisory" ? "warning" : "neutral";

export function ServiceHealthPage({ serviceHealth }: { serviceHealth: ServiceHealthData|null }) {
  const issues = useMemo(() => (serviceHealth?.issues ?? []).map(raw => ({
    raw, title: splitIssue(raw.title).issue, service: serviceOf(raw.title), kind: issueKind(raw.severity),
  })), [serviceHealth]);
  const [selected, setSelected] = useState<typeof issues[number]|null>(null);
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState("");
  const [sortBy, setSortBy] = useState<SortCol>("type");
  const [sortDir, setSortDir] = useState<"asc"|"desc">("asc");
  const onSort = (col: SortCol) => {
    if (col === sortBy) setSortDir(d => d === "asc" ? "desc" : "asc");
    else { setSortBy(col); setSortDir(col === "started" ? "desc" : "asc"); }
  };

  const shown = useMemo(() => {
    const dir = sortDir === "asc" ? 1 : -1;
    const started = (i: typeof issues[number]) => new Date(i.raw.detectedAt).getTime();
    return issues
      .filter(i => (!kind || i.kind === kind) && matchesQuery(search, i.title, i.service, i.raw.description))
      .sort((a, b) => dir * (sortBy === "issue" ? a.title.localeCompare(b.title)
        : sortBy === "service" ? a.service.localeCompare(b.service)
        : sortBy === "started" ? started(a) - started(b)
        : KIND_ORDER[a.kind] - KIND_ORDER[b.kind]) || started(b) - started(a));
  }, [issues, search, kind, sortBy, sortDir]);

  // null means the request failed or hasn't finished. That must not read as "all healthy".
  const loaded = serviceHealth !== null;
  const services = useMemo(() => serviceStatuses(serviceHealth?.issues ?? []), [serviceHealth]);
  const clear = services.filter(s => s.issues.length === 0).length;
  const advisories = issues.filter(i => i.kind === "Advisory").length;
  const incidents = issues.filter(i => i.kind === "Incident").length;
  const notLoaded = <EmptyState icon={<Activity size={28}/>} message="Service health hasn't loaded, so the current status is unknown. Refresh to try again."/>;

  return (
    <div className="page">
      {selected && (
        <DetailModal title={selected.title} subtitle={`${selected.kind} · ${selected.service}`} onClose={()=>setSelected(null)}
          portalUrl={selected.raw.portalUrl ?? "https://admin.microsoft.com/#/servicehealth"} portalLabel="View in Admin Center">
          <DetailField label="Service" value={selected.service}/>
          <DetailField label="Type" value={selected.kind}/>
          <DetailField label="Started" value={fmtDate(selected.raw.detectedAt)}/>
          {selected.raw.description && <><div className="dm-section-hdr">Impact</div><div className="dm-desc-block">{selected.raw.description}</div></>}
        </DetailModal>
      )}

      <div className="kpi-row kpi-row-4">
        <KpiTile label="Services listed" value={loaded ? services.length : "—"} sub="main services, plus any with an issue"/>
        <KpiTile label="No open issue" value={loaded ? clear : "—"} tone={!loaded ? "neutral" : clear === services.length ? "good" : "neutral"} sub="at the last collection"/>
        <KpiTile label="Advisories" value={loaded ? advisories : "—"} tone={!loaded ? "neutral" : advisories ? "warning" : "good"} sub="open now"/>
        <KpiTile label="Incidents" value={loaded ? incidents : "—"} tone={!loaded ? "neutral" : incidents ? "error" : "good"} sub="open now"/>
      </div>

      <Card title="Service status">
        {loaded ? <ServiceHealthGrid issues={serviceHealth.issues}/> : notLoaded}
      </Card>

      <Card title="Open incidents and advisories"
        badge={loaded ? <Badge label={`${shown.length} of ${issues.length}`} tone="neutral"/> : undefined}
        action={issues.length > 0 ? (
          <div className="copilot-filters">
            <label className="search-box">
              <Search size={14} aria-hidden="true"/>
              <input className="search-input" aria-label="Search issues" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Issue, service or impact"/>
            </label>
            <select className="filter-sel" aria-label="Filter by type" value={kind} onChange={e=>setKind(e.target.value)}>
              <option value="">All types</option>
              <option value="Incident">Incidents</option>
              <option value="Advisory">Advisories</option>
              {issues.some(i => i.kind === "Other") && <option value="Other">Other</option>}
            </select>
            <ExportDropdown header filename="service-health.csv" scopeTotal={issues.length}
              rows={shown.map(i => ({ Issue:i.title, Service:i.service, Type:i.kind, Started:i.raw.detectedAt, Impact:i.raw.description??"" }))}/>
          </div>
        ) : undefined}>
        {!loaded ? notLoaded
          : issues.length === 0 ? <EmptyState icon={<ShieldCheck size={28}/>} message="Microsoft reported no open incidents or advisories at the last collection."/>
          : shown.length === 0 ? <EmptyState message="No issues match these filters. Clear the search or choose All types."/>
          : (
            <div className="tbl-wrap">
              <table className="data-tbl">
                <thead><tr>
                  <SortTh label="Issue" col="issue" sortBy={sortBy} sortDir={sortDir} onSort={onSort}/>
                  <SortTh label="Service" col="service" sortBy={sortBy} sortDir={sortDir} onSort={onSort}/>
                  <SortTh label="Type" col="type" sortBy={sortBy} sortDir={sortDir} onSort={onSort}/>
                  <SortTh label="Started" col="started" sortBy={sortBy} sortDir={sortDir} onSort={onSort}/>
                </tr></thead>
                <tbody>
                  {shown.map((i, n) => (
                    <tr key={n} className="tbl-row-click" {...rowActivation(()=>setSelected(i), `Open ${i.title}`)}>
                      <td><span className="al-title">{i.title}</span></td>
                      <td>{i.service}</td>
                      <td><Badge label={i.kind} tone={kindTone(i.kind)}/></td>
                      <td className="al-date" title={fmtFullTime(i.raw.detectedAt)}>{relTime(i.raw.detectedAt) || fmtDate(i.raw.detectedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </Card>

      {loaded && <>
        <div className="ov-more-hdr"><span>More detail</span></div>
        <Card title="Open issues by service">
          <div className="tbl-wrap">
            <table className="data-tbl">
              <thead><tr><th scope="col">Service</th><th scope="col">Status</th><th scope="col">Open issues</th><th scope="col">Latest started</th></tr></thead>
              <tbody>
                {services.map(s => (
                  <tr key={s.name}>
                    <td><span className="al-title">{s.name}</span></td>
                    <td><Badge label={s.status} tone={s.status === "Incident" ? "error" : s.status === "Advisory" ? "warning" : "good"}/></td>
                    <td>{s.issues.length}</td>
                    <td className="al-date">{s.issues.length ? fmtDate(s.issues.map(i => i.detectedAt).sort().at(-1)) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </>}
    </div>
  );
}
