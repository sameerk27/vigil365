import React, { useState, useMemo, useEffect } from "react";
import { Inbox, ShieldAlert, Archive, Send, XCircle, ShieldCheck, Search, Flag } from "lucide-react";
import { SecurityAlert, EmailProtectionData, EmailProtectionAlert } from "../services/types";
import { fmtDate, fmtFullTime, relTime, defenderAlertUrl } from "../services/utils";
import { consumeNavSeed } from "../services/api";
import { DetailModal, DetailField, KpiTile, Card, Badge, EmptyState, ExportDropdown, SectHdr, SeverityFilter, LineChart, AlertRow, MiniBarChart, SectionNotes, rowActivation } from "../components/SharedComponents";

export function EmailPage({ alerts, emailProtection, onAlertClick }:
  { alerts: SecurityAlert[]; emailProtection: EmailProtectionData|null; onAlertClick:(a:SecurityAlert)=>void }) {
  const [selectedMdo, setSelectedMdo] = useState<EmailProtectionAlert|null>(null);
  const [search, setSearch] = useState("");
  const [sevFilter, setSevFilter] = useState("");
  const [catFilter, setCatFilter] = useState("");

  useEffect(() => {
    const checkSeed = () => {
      const seed = consumeNavSeed("email");
      if (seed) { setSearch(seed); }
    };
    checkSeed();
    const listener = (e: any) => {
      if (e.detail?.page === "email" && e.detail?.search) {
        setSearch(e.detail.search);
      }
    };
    window.addEventListener("nav-seed-update", listener);
    return () => window.removeEventListener("nav-seed-update", listener);
  }, []);

  const emailAlerts = useMemo(() => alerts.filter(a => !a.isResolved).filter(a => a.service==="ExchangeOnline" || a.alertType==="MalwareDetection" || a.alertType==="QuarantinedMessage" || a.alertType==="MailFlowIssue"), [alerts]);
  const quarantined = useMemo(() => emailAlerts.filter(a => a.alertType==="QuarantinedMessage"), [emailAlerts]);
  const mailFlow = useMemo(() => emailAlerts.filter(a => a.alertType==="MailFlowIssue"), [emailAlerts]);
  const malware = useMemo(() => emailAlerts.filter(a => a.alertType==="MalwareDetection"), [emailAlerts]);

  const mdoCategories = useMemo(()=>
    [...new Set((emailProtection?.alerts??[]).map(a=>a.category).filter((c):c is string=>!!c))].sort(),
  [emailProtection]);

  const filteredMdo = useMemo(() => {
    let items = emailProtection?.alerts ?? [];
    if (sevFilter) items = items.filter(a=>a.severity.toLowerCase()===sevFilter);
    if (catFilter) items = items.filter(a=>a.category===catFilter);
    if (search) { const q=search.toLowerCase(); items=items.filter(a=>(a.title??'').toLowerCase().includes(q)||(a.description??'').toLowerCase().includes(q)||(a.userPrincipalName??'').toLowerCase().includes(q)); }
    return items;
  }, [emailProtection, sevFilter, catFilter, search]);

  const mdoReady = !!emailProtection?.configured && !emailProtection.error;
  const mdoUnavailable = emailProtection?.error ?? "No Defender for Office 365 data yet. Run a collection to load it.";
  const categories = Object.entries(emailProtection?.byCategory ?? {}).sort((a,b)=>b[1]-a[1]);

  const targeted = useMemo(() => (emailProtection?.topTargetedUsers ?? []).map(u => ({
    ...u,
    last: (emailProtection?.alerts ?? [])
      .filter(a => a.userPrincipalName?.toLowerCase() === u.user.toLowerCase())
      .reduce<string|undefined>((max, a) => a.createdDateTime && (!max || a.createdDateTime > max) ? a.createdDateTime : max, undefined),
  })), [emailProtection]);

  const showAlertsFor = (user: string) => {
    setSearch(user); setSevFilter(""); setCatFilter("");
    document.getElementById("email-mdo-card")?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <div className="page">
      {selectedMdo && (
        <DetailModal
          title={selectedMdo.title ?? "MDO Alert"}
          subtitle={`${selectedMdo.severity} · ${selectedMdo.category ?? "Defender for Office 365"}`}
          onClose={()=>setSelectedMdo(null)}
          portalUrl={defenderAlertUrl(selectedMdo)}
          portalLabel="View in Defender XDR"
        >
          <DetailField label="Alert ID" value={selectedMdo.id} copy/>
          {selectedMdo.alertWebUrl && <DetailField label="Portal URL" value="Open in Defender XDR" onNavigate={()=>window.open(selectedMdo.alertWebUrl, "_blank")} navLabel="Open →"/>}
          <DetailField label="Severity" value={selectedMdo.severity}/>
          <DetailField label="Status" value={selectedMdo.status}/>
          <DetailField label="Category" value={selectedMdo.category}/>
          <DetailField label="Detected" value={fmtFullTime(selectedMdo.createdDateTime)} title={fmtDate(selectedMdo.createdDateTime)}/>
          {selectedMdo.description && <><div className="dm-section-hdr">Description</div><div className="dm-desc-block">{selectedMdo.description}</div></>}
        </DetailModal>
      )}
      <div className="kpi-row kpi-row-4">
        <KpiTile label="Defender alerts" value={mdoReady?emailProtection.total:"—"}
          sub={emailProtection?.error?"Needs SecurityAlert.Read.All":"Defender for Office 365 detections"}
          tone={!mdoReady?"neutral":emailProtection.total>0?"warning":"good"}
          needsPerm={!!emailProtection?.error}
          onClick={() => document.getElementById("email-mdo-card")?.scrollIntoView({ behavior: "smooth" })}/>
        <KpiTile label="Malware detections" value={malware.length}
          sub="Open malware alerts from Defender" tone={malware.length===0?"good":"error"}
          onClick={() => document.getElementById("email-malware-card")?.scrollIntoView({ behavior: "smooth" })}/>
        <KpiTile label="Mail flow issues" value={mailFlow.length}
          sub="Active delivery disruptions" tone={mailFlow.length===0?"good":"error"}
          onClick={() => document.getElementById("email-mailflow-card")?.scrollIntoView({ behavior: "smooth" })}/>
        <KpiTile label="In quarantine" value={quarantined.length}
          sub="Held for review by Exchange protection" tone={quarantined.length===0?"good":quarantined.length<=5?"warning":"error"}
          onClick={() => document.getElementById("email-quarantine-card")?.scrollIntoView({ behavior: "smooth" })}/>
      </div>

      <SectionNotes notes={emailProtection?.notes}/>
      <div className="two-col">
        <Card title="Threat alerts by category">
          {categories.length === 0
            ? <EmptyState icon={<ShieldCheck size={28}/>} message={mdoReady ? "No Defender for Office 365 alerts" : mdoUnavailable}/>
            : <MiniBarChart items={categories.map(([label, value]) => ({ label, value, color:"var(--status-warn-icon)" }))}/>}
        </Card>
        <Card title="Threat alerts by day">
          {emailProtection?.trend && emailProtection.trend.length > 0
            ? <div><LineChart data={emailProtection.trend} color="var(--status-error-icon)"/></div>
            : <EmptyState icon={<ShieldCheck size={28}/>} message={mdoReady ? "No recent threat trend data" : mdoUnavailable}/>}
        </Card>
      </div>

      <Card title="Most targeted recipients"
        action={targeted.length>0 ? <ExportDropdown rows={targeted.map(u=>({ User:u.user, Alerts:u.count, LastAlert:u.last??"" }))} filename="most-targeted-recipients.csv"/> : undefined}>
        {targeted.length === 0
          ? <EmptyState icon={<ShieldCheck size={28}/>} message={mdoReady ? "No targeted users identified" : mdoUnavailable}/>
          : (
            <div className="tbl-wrap">
              <table className="data-tbl">
                <thead><tr><th scope="col">Targeted user</th><th scope="col" className="ta-right">Alerts</th><th scope="col" className="ta-right">Last alert</th></tr></thead>
                <tbody>
                  {targeted.map(u => (
                    <tr key={u.user} className="tbl-row-click" {...rowActivation(()=>showAlertsFor(u.user), `Show alerts for ${u.user}`)}>
                      <td><div className="al-title trunc" title={u.user}>{u.user}</div></td>
                      <td className="ta-right">{u.count}</td>
                      <td className="ta-right al-date" title={fmtDate(u.last)}>{relTime(u.last) || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </Card>

      <div className="ov-more-hdr"><span>More detail</span></div>

      <div className="two-col" id="email-quarantine-card">
        <Card title="Quarantined Messages" badge={<Badge label={`${quarantined.length} held`} tone={quarantined.length>0?"warning":"good"}/>}>
          {quarantined.length===0
            ?<EmptyState icon={<Inbox size={28}/>} message="No messages currently quarantined"/>
            :(
              <div className="alert-list">
                {quarantined.slice(0,8).map((a,i)=>(
                  <div key={i} className="al-item" onClick={()=>onAlertClick(a)}>
                    <Archive size={13} color="var(--status-warn-icon)"/>
                    <div className="al-body">
                      <div className="al-title">{a.title}</div>
                      <div className="al-desc">{a.userPrincipalName} · {a.description}</div>
                    </div>
                    <span className="al-date">{fmtFullTime(a.detectedAt)}</span>
                  </div>
                ))}
              </div>
            )
          }
        </Card>

        <Card title="Mail Flow Issues" id="email-mailflow-card" badge={<Badge label={mailFlow.length===0?"Healthy":"Action needed"} tone={mailFlow.length===0?"good":"error"}/>}>
          {mailFlow.length===0
            ?<EmptyState icon={<Send size={28}/>} message="Mail flow is operating normally"/>
            :(
              <div className="alert-list">
                {mailFlow.map((a,i)=>(
                  <div key={i} className="al-item" onClick={()=>onAlertClick(a)}>
                    <XCircle size={13} color="var(--status-error-icon)"/>
                    <div className="al-body">
                      <div className="al-title">{a.title}</div>
                      <div className="al-desc">{a.description}</div>
                    </div>
                    <span className="al-date">{fmtFullTime(a.detectedAt)}</span>
                    <Badge label={a.severity} tone={a.severity==="High"||a.severity==="Critical"?"error":"warning"}/>
                  </div>
                ))}
              </div>
            )
          }
        </Card>
      </div>

      {malware.length > 0 && (
        <Card title="Malware Detections" id="email-malware-card" badge={<Badge label={`${malware.length} threats`} tone="error"/>}>
          <div className="alert-list">
            {malware.map((a, i) => (
              <div key={i} className="al-item" onClick={() => onAlertClick(a)}>
                <ShieldAlert size={14} color="var(--status-error-icon)" />
                <div className="al-body">
                  <div className="al-title">{a.title}</div>
                  <div className="al-desc">{a.userPrincipalName ? `${a.userPrincipalName} · ` : ""}{a.description}</div>
                </div>
                <span className="al-date">{fmtFullTime(a.detectedAt)}</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card title="MDO Protection Alerts" id="email-mdo-card"
        badge={<Badge label={`${filteredMdo.length} / ${emailProtection?.total??0} alerts`} tone={(emailProtection?.total??0)>0?"warning":"good"}/>}
        action={(emailProtection?.configured && !emailProtection?.error && (emailProtection?.total??0)>0) ? (
          <div data-inline-style="inline-8da89a75a7">
            <label className="search-box" data-inline-style="inline-8d14727966">
              <Search size={14}/>
              <input value={search} onChange={e=>setSearch(e.target.value)}
                placeholder="Search MDO alerts…" className="search-input"/>
            </label>
            <SeverityFilter value={sevFilter} onChange={setSevFilter}/>
            {mdoCategories.length>0&&(
              <select value={catFilter} onChange={e=>setCatFilter(e.target.value)} className="filter-sel" data-inline-style="inline-1c8c76b2ad">
                <option value="">All categories</option>
                {mdoCategories.map(c=><option key={c} value={c}>{c}</option>)}
              </select>
            )}
            <ExportDropdown rows={filteredMdo.map(a=>({ Title:a.title??"", Severity:a.severity, Category:a.category??"", Status:a.status, Detected:a.createdDateTime??"" }))} filename="mdo-alerts.csv"/>
            {(search||sevFilter||catFilter)&&<button className="btn-apply" data-inline-style="inline-84a31235d6" onClick={()=>{setSearch("");setSevFilter("");setCatFilter("");}}>Clear</button>}
          </div>
        ) : undefined}>
        {emailProtection?.error
          ?<EmptyState icon={<ShieldAlert size={28}/>} message={emailProtection.error}/>
          :(emailProtection?.total??0)===0
            ?<EmptyState icon={<ShieldCheck size={28}/>} message="No Defender for Office 365 alerts"/>
            :(
              <>
                <div className="threat-grid" data-inline-style="inline-8d16d0ba00">
                  {Object.entries(emailProtection!.byCategory??{}).slice(0,4).map(([cat,count])=>(
                    <div key={cat} className="threat-card" data-inline-style="inline-7c0f86ab54" onClick={()=>setCatFilter(catFilter===cat?"":cat)}>
                      <div className={`threat-icon ${catFilter===cat?"tone-bg-error":"tone-bg-warning"}`}><Flag size={18}/></div>
                      <div className="threat-body">
                        <div className="threat-label">{cat}</div>
                        <div className="threat-value tone-warning">{count}</div>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="alert-list">
                  <SectHdr>MDO ALERTS — {filteredMdo.length} shown</SectHdr>
                  {filteredMdo.length===0&&<div className="td-empty" data-inline-style="inline-43eb55eaea">No alerts match the filter.</div>}
                  {filteredMdo.slice(0,10).map((a,i)=>(
                    <AlertRow key={a.id??i} alert={a} onClick={()=>setSelectedMdo(a)}/>
                  ))}
                  {filteredMdo.length>10&&<div className="more-link">{filteredMdo.length-10} more — use filters to narrow</div>}
                </div>
              </>
            )
        }
      </Card>
    </div>
  );
}
