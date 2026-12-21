import React, { useState, useMemo, useRef, useEffect } from "react";
import { ShieldAlert, Search, Laptop, CheckCircle, Eye, ShieldCheck } from "lucide-react";
import { DevicesData, SecurityAlert, MdeVulnerabilitiesData, MdeAlert } from "../services/types";
import { pctTone, fmtDate, relTime } from "../services/utils";
import { consumeNavSeed, crossNavigate } from "../services/api";
import { KpiTile, Card, Badge, EmptyState, MiniBarChart, InfoRow, ProgressBar, ExportDropdown, SectHdr, rowActivation, SeverityFilter, DefenderAlertModal, AlertRow, SeverityStatRow, SectionNotes } from "../components/SharedComponents";

export function DevicesPage({ devices, alerts, mdeVulnerabilities, onAlertClick }:
  { devices: DevicesData|null; alerts: SecurityAlert[]; mdeVulnerabilities: MdeVulnerabilitiesData|null; onAlertClick:(a:SecurityAlert)=>void }) {
  const [selectedMde, setSelectedMde] = useState<MdeAlert|null>(null);
  const ncRef = useRef<HTMLDivElement>(null);
  const staleRef = useRef<HTMLDivElement>(null);
  const scrollTo = (ref: React.RefObject<HTMLDivElement | null>) => ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  // Per-card search states — each card searches independently
  const [ncSearch, setNcSearch]   = useState("");  // Non-Compliant Devices
  const [ncSev, setNcSev]         = useState("");
  const [staleSearch, setStaleSearch] = useState(""); // Not Checked In
  const [mdeSearch, setMdeSearch] = useState("");
  const [mdeSev, setMdeSev]       = useState("");

  useEffect(() => {
    const checkSeed = () => {
      const seed = consumeNavSeed("devices");
      if (seed) { setNcSearch(seed); scrollTo(ncRef); }
    };
    checkSeed();
    const listener = (e: any) => {
      if (e.detail?.page === "devices" && e.detail?.search) {
        setNcSearch(e.detail.search);
        scrollTo(ncRef);
      }
    };
    window.addEventListener("nav-seed-update", listener);
    return () => window.removeEventListener("nav-seed-update", listener);
  }, []);

  const deviceAlerts = useMemo(() => alerts.filter(a => !a.isResolved && a.service==="Intune"), [alerts]);

  // Search checks deviceName, userPrincipalName AND title (title = "Non-compliant device: ADMIN")
  const nonCompliant = useMemo(() => {
    let items = deviceAlerts.filter(a => a.alertType==="NonCompliantDevice");
    if (ncSev) items = items.filter(a => a.severity.toLowerCase() === ncSev);
    if (ncSearch) {
      const q = ncSearch.toLowerCase();
      items = items.filter(a =>
        a.deviceName?.toLowerCase().includes(q) ||
        a.userPrincipalName?.toLowerCase().includes(q) ||
        a.title.toLowerCase().includes(q) ||
        a.description?.toLowerCase().includes(q)
      );
    }
    return items;
  }, [deviceAlerts, ncSearch, ncSev]);

  const notCheckedIn = useMemo(() => {
    let items = deviceAlerts.filter(a => a.alertType==="DeviceNotCheckedIn");
    if (staleSearch) {
      const q = staleSearch.toLowerCase();
      items = items.filter(a =>
        a.deviceName?.toLowerCase().includes(q) ||
        a.userPrincipalName?.toLowerCase().includes(q) ||
        a.title.toLowerCase().includes(q)
      );
    }
    return items;
  }, [deviceAlerts, staleSearch]);

  const filteredMde = useMemo(() => {
    let items = mdeVulnerabilities?.alerts ?? [];
    if (mdeSev) items = items.filter(a => a.severity.toLowerCase() === mdeSev);
    if (mdeSearch) { const q = mdeSearch.toLowerCase(); items = items.filter(a => (a.title??'').toLowerCase().includes(q)||(a.category??'').toLowerCase().includes(q)); }
    return items;
  }, [mdeVulnerabilities, mdeSev, mdeSearch]);

  // totalDevices and compliancePct are null when Graph could not count the managed
  // devices; the tiles then say unknown rather than work from a guessed total.
  const devTotal = devices?.totalDevices ?? 0;
  const devComplPct = devices?.compliancePct ?? 0;
  const devKnown = !!devices && devTotal > 0 && devices.compliancePct != null;

  const platforms = useMemo(() => {
    const sums = new Map<string, number>();
    (devices?.osBuckets ?? []).forEach(b => sums.set(b.os, (sums.get(b.os) ?? 0) + b.count));
    const total = [...sums.values()].reduce((n, c) => n + c, 0);
    return [...sums].map(([os, count]) => ({ os, count, share: Math.round(count / total * 100) }))
      .sort((x, y) => y.count - x.count);
  }, [devices]);

  const complianceData = [
    // Left out when the total is unknown: a zero here would read as "none compliant".
    ...(devKnown ? [{ label:"Compliant", value: Math.max(0,devTotal-(devices?.nonCompliant??0)), color:"var(--status-good-icon)" }] : []),
    { label:"Non-Compliant", value: devices?.nonCompliant??0, color:"var(--status-error-icon)" },
    { label:"Not Checked In", value: devices?.notCheckedIn??0, color:"var(--status-warn-icon)" },
  ];

  return (
    <div className="page">
      {selectedMde && <DefenderAlertModal alert={selectedMde} onClose={() => setSelectedMde(null)}/>}
      <div className="kpi-row kpi-row-4">
        <KpiTile label="Managed devices" value={devices?.totalDevices ?? "—"}
          sub={!devices ? "Run collection to load" : devices.totalDevices == null ? "Device total could not be read" : devTotal>0 ? "Enrolled in Intune" : "No devices enrolled"}/>
        <KpiTile label="Compliant" value={devKnown ? <>{devComplPct}%<ProgressBar pct={devComplPct}/></> : "—"}
          sub={devKnown ? `${Math.max(0, devTotal-(devices?.nonCompliant??0))} of ${devTotal} devices` : "Compliance rate not known"}
          tone={devKnown ? pctTone(devComplPct) : "neutral"}/>
        <KpiTile label="Non-compliant" value={devices?.nonCompliant??"—"}
          sub="Failing an Intune policy" tone={!devices?"neutral":devices.nonCompliant===0?"good":devices.nonCompliant<=3?"warning":"error"}
          onClick={() => { setNcSearch(""); setNcSev(""); scrollTo(ncRef); }}/>
        <KpiTile label="Not checked in" value={devices?.notCheckedIn??"—"}
          sub="No sync for over 7 days" tone={!devices?"neutral":devices.notCheckedIn===0?"good":"warning"}
          onClick={() => { setStaleSearch(""); scrollTo(staleRef); }}/>
      </div>

      {/* A partial Graph read leaves both cards below short, so the note sits above them. */}
      <SectionNotes notes={devices?.notes}/>
      <div className="two-col">
        <Card title="By platform"
          action={platforms.length>0 ? <ExportDropdown rows={platforms.map(p=>({ Platform:p.os, Devices:p.count, SharePercent:p.share }))} filename="devices-by-platform.csv"/> : undefined}>
          {platforms.length === 0 ? (
            <EmptyState icon={<Laptop size={28}/>} message="No platform data available."/>
          ) : (
            <div className="tbl-wrap">
              <table className="data-tbl data-tbl-compact">
                <thead><tr><th scope="col">Platform</th><th scope="col" className="ta-right">Devices</th><th scope="col" className="ta-right">Share</th></tr></thead>
                <tbody>
                  {platforms.map(p => (
                    <tr key={p.os}>
                      <td>{p.os}</td>
                      <td className="ta-right">{p.count}</td>
                      <td className="ta-right">{p.share}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Compliance overview" badge={<Badge label={devKnown ? `${devComplPct}%` : "—"} tone={devKnown ? pctTone(devComplPct) : "neutral"}/>}>
          <MiniBarChart items={complianceData}/>
          <div className="info-rows" data-inline-style="inline-f2fecb34dc">
            <InfoRow label="Open Intune alerts" value={deviceAlerts.length}/>
            <InfoRow label="Sync window" value="7 days"/>
            <InfoRow label="Policy engine" value="Microsoft Intune"/>
          </div>
        </Card>
      </div>

      <div className="ov-more-hdr"><span>More detail</span></div>

      {/* OS versions */}
      <Card title="OS versions" badge={<Badge label={devices?.osBuckets ? `${devices.osBuckets.length} versions` : "0"} tone="neutral"/>}>
        {!devices?.osBuckets || devices.osBuckets.length === 0 ? (
          <EmptyState icon={<Laptop size={28}/>} message="No OS distribution data available."/>
        ) : (
            <div className="mini-list">
              <table className="data-tbl">
                <thead><tr><th scope="col">OS</th><th scope="col">Version</th><th scope="col" className="ta-right">Count</th></tr></thead>
                <tbody>
                  {devices.osBuckets.slice(0, 10).map((b, i) => (
                    <tr key={i}>
                      <td>{b.os}</td>
                      <td>{b.version}</td>
                      <td className="ta-right">{b.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {devices.osBuckets.length > 10 && <div className="more-link">{devices.osBuckets.length - 10} more versions</div>}
            </div>
        )}
      </Card>

      {/* Non-Compliant Devices — full-width, search in card header */}
      <div ref={ncRef}/>
      <Card title="Non-Compliant Devices"
        badge={<Badge label={`${nonCompliant.length} devices`} tone={nonCompliant.length>0?"error":"good"}/>}
        action={
          <div data-inline-style="inline-8da89a75a7">
            <label className="search-box" data-inline-style="inline-8d14727966">
              <Search size={13}/>
              <input value={ncSearch} onChange={e=>setNcSearch(e.target.value)}
                placeholder="Search device or user…" className="search-input"/>
            </label>
            <SeverityFilter value={ncSev} onChange={setNcSev}/>
            <ExportDropdown rows={nonCompliant.map(a=>({ Device:a.deviceName??a.title, User:a.userPrincipalName??"", Severity:a.severity, Detected:a.detectedAt }))} filename="non-compliant-devices.csv"/>
            {(ncSearch||ncSev)&&<button className="btn-apply" data-inline-style="inline-84a31235d6" onClick={()=>{setNcSearch("");setNcSev("");}}>Clear</button>}
          </div>
        }>
        {deviceAlerts.filter(a=>a.alertType==="NonCompliantDevice").length===0
          ?<EmptyState icon={<ShieldCheck size={28}/>} message={devices && devices.totalDevices === 0 ? "No managed devices found. Enrol devices in Intune to see compliance here." : "All devices are compliant"}/>
          : nonCompliant.length===0
            ?<div className="td-empty" data-inline-style="inline-d8c94c1628">No devices match the filter.</div>
            :(
              <div className="alert-list">
                {nonCompliant.map((a,i)=>(
                  <div key={i} className="al-item" onClick={()=>onAlertClick(a)}>
                    <Laptop size={14} color="var(--status-error-icon)"/>
                    <div className="al-body">
                      <div className="al-title">{a.deviceName??a.title}</div>
                      <div className="al-desc">{a.userPrincipalName} · {a.description}</div>
                    </div>
                    <div data-inline-style="inline-882e0924c7">
                      <Badge label={a.severity} tone={a.severity==="High"||a.severity==="Critical"?"error":"warning"}/>
                      <span className="al-date">{fmtDate(a.detectedAt)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )
        }
      </Card>

      {/* Devices Not Checked In — search in card header */}
      <div ref={staleRef}/>
      <Card title="Devices Not Checked In"
        badge={<Badge label={`${notCheckedIn.length} stale`} tone={notCheckedIn.length>0?"warning":"good"}/>}
        action={
          <div data-inline-style="inline-8da89a75a7">
            <label className="search-box" data-inline-style="inline-8d14727966">
              <Search size={13}/>
              <input value={staleSearch} onChange={e=>setStaleSearch(e.target.value)}
                placeholder="Search device or user…" className="search-input"/>
            </label>
            <ExportDropdown rows={notCheckedIn.map(a=>({ Device:a.deviceName??a.title, User:a.userPrincipalName??"", LastSeen:a.detectedAt }))} filename="stale-devices.csv"/>
            {staleSearch&&<button className="btn-apply" data-inline-style="inline-84a31235d6" onClick={()=>setStaleSearch("")}>Clear</button>}
          </div>
        }>
        {deviceAlerts.filter(a=>a.alertType==="DeviceNotCheckedIn").length===0
          ?<EmptyState icon={<CheckCircle size={28}/>} message="All devices checked in within the sync window"/>
          : notCheckedIn.length===0
            ?<div className="td-empty" data-inline-style="inline-d8c94c1628">No devices match the filter.</div>
            :(
              <div className="tbl-wrap">
                <table className="data-tbl">
                  <thead><tr><th scope="col">Device</th><th scope="col">User</th><th scope="col">Last Seen</th><th scope="col">Status</th><th scope="col"></th></tr></thead>
                  <tbody>
                    {notCheckedIn.map((a,i)=>(
                      <tr key={i} className="tbl-row-click" {...rowActivation(()=>onAlertClick(a), `Open alert ${a.title}`)}>
                        <td><div className="al-title trunc" data-inline-style="inline-7ef9446763" title={a.deviceName??a.title}>{a.deviceName??a.title}</div></td>
                        <td><div className="trunc" data-inline-style="inline-4aca1e0d5c" title={a.userPrincipalName??undefined}>{a.userPrincipalName??"—"}</div></td>
                        <td className="al-date" title={fmtDate(a.detectedAt)}>{relTime(a.detectedAt)}</td>
                        <td><Badge label="Stale" tone="warning"/></td>
                        <td><Eye size={13} className="tbl-eye"/></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {notCheckedIn.length > 0 && <div className="tbl-count">{notCheckedIn.length} device{notCheckedIn.length!==1?"s":""}</div>}
              </div>
          )
        }
      </Card>

      <Card title="MDE Endpoint Alerts"
        badge={<><Badge label={`${filteredMde.length} / ${mdeVulnerabilities?.total??0} alerts`} tone={(mdeVulnerabilities?.total??0)>0?"error":"good"}/><span className="card-count">{filteredMde.length}</span></>}
        action={
          (mdeVulnerabilities?.configured && !mdeVulnerabilities?.error && (mdeVulnerabilities?.total??0)>0) ? (
            <div data-inline-style="inline-8da89a75a7">
              <label className="search-box" data-inline-style="inline-01a3bb680d">
                <Search size={13}/>
                <input value={mdeSearch} onChange={e=>setMdeSearch(e.target.value)}
                  placeholder="Search title, category…" className="search-input"/>
              </label>
              <SeverityFilter value={mdeSev} onChange={setMdeSev}/>
              <ExportDropdown rows={filteredMde.map(a=>({ Title:a.title??"", Severity:a.severity, Category:a.category??"", Status:a.status, Detected:a.createdDateTime??"" }))} filename="mde-alerts.csv"/>
              {(mdeSearch||mdeSev)&&<button className="btn-apply" data-inline-style="inline-84a31235d6" onClick={()=>{setMdeSearch("");setMdeSev("");}}>Clear</button>}
            </div>
          ) : undefined
        }>
        {mdeVulnerabilities?.error
          ?<EmptyState icon={<ShieldAlert size={28}/>} message={mdeVulnerabilities.error}/>
          :(mdeVulnerabilities?.total??0)===0
            ?<EmptyState icon={<ShieldCheck size={28}/>} message="No Defender for Endpoint alerts"/>
            :(
              <>
                <div className="stat-row4" data-inline-style="inline-8d16d0ba00">
                  <SeverityStatRow counts={mdeVulnerabilities!.bySeverity}/>
                </div>
                <div className="alert-list">
                  <SectHdr>ENDPOINT ALERTS — {filteredMde.length} shown</SectHdr>
                  {filteredMde.length===0&&<div className="td-empty" data-inline-style="inline-43eb55eaea">No alerts match the filter.</div>}
                  {filteredMde.slice(0,10).map((a,i)=>(
                    <AlertRow key={a.id??i} alert={a} onClick={()=>setSelectedMde(a)}/>
                  ))}
                  {filteredMde.length>10&&<div className="more-link">{filteredMde.length-10} more results — use search to narrow</div>}
                </div>
              </>
            )
        }
      </Card>
    </div>
  );
}
