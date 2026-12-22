import React, { useState, useMemo } from "react";
import { Activity, LogIn, ExternalLink, BarChart2, Search } from "lucide-react";
import { ServiceHealthData, SignInLocationsData, SignInEntry } from "../services/types";
import { fmtDate, relTime, countryFlag, fmtFullTime } from "../services/utils";
import { DetailModal, DetailField, KpiTile, Card, Badge, EmptyState, rowActivation, ExportDropdown, SortTh} from "../components/SharedComponents";
import { ServiceHealthGrid } from "../components/ServiceHealthGrid";

export function NetworkPage({ serviceHealth, signInLocations }: { serviceHealth: ServiceHealthData|null; signInLocations: SignInLocationsData|null }) {
  const [selectedSignIn, setSelectedSignIn] = useState<SignInEntry|null>(null);
  const [signInSearch, setSignInSearch] = useState("");
  const [signInResult, setSignInResult] = useState("");
  const [signInSort, setSignInSort] = useState<"user"|"when">("when");
  const [signInDir, setSignInDir] = useState<"asc"|"desc">("desc");
  const onSignInSort = (col: "user"|"when") => {
    if (col === signInSort) setSignInDir(d => d === "asc" ? "desc" : "asc");
    else { setSignInSort(col); setSignInDir(col === "when" ? "desc" : "asc"); }
  };

  const shownSignIns = useMemo(() => {
    const q = signInSearch.trim().toLowerCase();
    const dir = signInDir === "asc" ? 1 : -1;
    return (signInLocations?.recent ?? [])
      .filter(s => (!signInResult || (signInResult === "success") === s.success)
        && (!q || [s.upn, s.app, s.city, s.country].some(v => v?.toLowerCase().includes(q))))
      .sort((a, b) => dir * (signInSort === "user"
        ? (a.upn ?? "").localeCompare(b.upn ?? "")
        : new Date(a.created ?? 0).getTime() - new Date(b.created ?? 0).getTime()));
  }, [signInLocations, signInSearch, signInResult, signInSort, signInDir]);

  const apps = useMemo(() => {
    const byApp = new Map<string, { app: string; total: number; failed: number; last: string }>();
    for (const s of signInLocations?.recent ?? []) {
      const app = s.app || "App not named";
      const row = byApp.get(app) ?? { app, total: 0, failed: 0, last: "" };
      row.total += 1;
      if (!s.success) row.failed += 1;
      if ((s.created ?? "") > row.last) row.last = s.created!;
      byApp.set(app, row);
    }
    return [...byApp.values()].sort((a, b) => b.failed - a.failed || b.total - a.total || a.app.localeCompare(b.app));
  }, [signInLocations]);

  const ready = !!signInLocations?.configured && !signInLocations.error;
  const kpi = (n?: number) => (ready ? n ?? 0 : "—");
  const recentCount = signInLocations?.recent?.length ?? 0;
  const noSignIns = !signInLocations ? "Sign-ins haven't loaded. Refresh to try again."
    : signInLocations.error ?? (signInLocations.configured ? "No recent sign-ins." : "Connect Microsoft Graph in Setup to see sign-ins.");

  return (
    <div className="page">
      {selectedSignIn && (
        <DetailModal
          title={selectedSignIn.upn ?? "Sign-in Event"}
          subtitle={`${selectedSignIn.success ? "Successful" : "Failed"} · ${[selectedSignIn.city, selectedSignIn.country].filter(Boolean).join(", ") || "Unknown"}`}
          onClose={()=>setSelectedSignIn(null)}
          portalUrl="https://entra.microsoft.com/#view/Microsoft_AAD_IAM/SignInEventsV3Blade"
          portalLabel="View in Entra Sign-ins"
        >
          <DetailField label="User Principal Name" value={selectedSignIn.upn}/>
          <DetailField label="Application" value={selectedSignIn.app}/>
          <DetailField label="Result" value={selectedSignIn.success ? "Success" : "Failure"}/>
          <DetailField label="City" value={selectedSignIn.city}/>
          <DetailField label="Country" value={selectedSignIn.country}/>
          <DetailField label="Date/Time" value={fmtDate(selectedSignIn.created)}/>
        </DetailModal>
      )}
      <div className="kpi-row kpi-row-4">
        <KpiTile label="Recent sign-ins" value={kpi(signInLocations?.total)} sub="latest 100 at most"/>
        <KpiTile label="Succeeded" value={ready ? signInLocations.total - signInLocations.failures : "—"} sub="of those sign-ins"/>
        <KpiTile label="Failed" value={kpi(signInLocations?.failures)} sub="of those sign-ins"
          tone={!ready ? "neutral" : signInLocations.failures > 10 ? "error" : signInLocations.failures > 3 ? "warning" : "good"}/>
        <KpiTile label="Open service issues" value={serviceHealth ? serviceHealth.total : "—"} sub="reported by Microsoft"
          tone={!serviceHealth ? "neutral" : serviceHealth.total ? "warning" : "good"}/>
      </div>

      <Card title="Sign-ins by app"
        badge={ready && recentCount > 0 ? <Badge label={`from the latest ${recentCount} sign-ins`} tone="neutral"/> : undefined}
        action={apps.length > 0 ? <ExportDropdown header filename="sign-ins-by-app.csv"
          rows={apps.map(a => ({ App:a.app, "Sign-ins":a.total, Failed:a.failed, "Last sign-in":a.last }))}/> : undefined}>
        <p className="rec-intro">
          This shows whether people can sign in, not network speed: Vigil365 does not test Microsoft's endpoints from your network.
          To test a site's connection, run{" "}
          <a className="tbl-link" href="https://connectivity.office.com" target="_blank" rel="noopener noreferrer">Microsoft's connectivity test <ExternalLink size={12} aria-hidden="true"/></a> there.
        </p>
        {apps.length === 0
          ? <EmptyState icon={<BarChart2 size={28}/>} message={noSignIns}/>
          : <div className="tbl-wrap">
              <table className="data-tbl" aria-label="Sign-ins by app">
                <thead><tr><th scope="col">App</th><th scope="col">Sign-ins</th><th scope="col">Failed</th><th scope="col">Status</th><th scope="col">Last sign-in</th></tr></thead>
                <tbody>
                  {apps.map(a => (
                    <tr key={a.app}>
                      <td><span className="al-title">{a.app}</span></td>
                      <td>{a.total}</td>
                      <td>{a.failed}</td>
                      <td><Badge label={!a.failed ? "No failures" : a.failed === a.total ? "All failed" : "Some failed"} tone={!a.failed ? "good" : a.failed === a.total ? "error" : "warning"}/></td>
                      <td className="al-date" title={fmtFullTime(a.last)}>{relTime(a.last) || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>}
      </Card>

      <div className="ov-more-hdr"><span>More detail</span></div>

      <Card title="Service status" action={<a className="tbl-link" href="#/servicehealth">See the open issues</a>}>
        {serviceHealth
          ? <ServiceHealthGrid issues={serviceHealth.issues}/>
          : <EmptyState icon={<Activity size={28}/>} message="Service health hasn't loaded, so the current status is unknown. Refresh to try again."/>}
      </Card>

      <Card title="Recent sign-ins" badge={<Badge label={`${shownSignIns.length} of the latest ${recentCount}`} tone="neutral"/>}
        action={
          <div className="copilot-filters">
            <label className="search-box">
              <Search size={14} aria-hidden="true"/>
              <input className="search-input" aria-label="Search sign-ins" value={signInSearch} onChange={e => setSignInSearch(e.target.value)} placeholder="User, app or location"/>
            </label>
            <select className="filter-sel" aria-label="Filter sign-ins by result" value={signInResult} onChange={e => setSignInResult(e.target.value)}>
              <option value="">All results</option>
              <option value="success">Success</option>
              <option value="failed">Failed</option>
            </select>
            <ExportDropdown filename="sign-in-activity.csv" scopeTotal={signInLocations?.total}
              rows={shownSignIns.map(s => ({ User:s.upn??"", App:s.app??"", City:s.city??"", Country:s.country??"", Time:s.created??"", Result:s.success?"Success":"Failed" }))}/>
          </div>
        }>
        {recentCount===0
          ? <EmptyState icon={<LogIn size={28}/>} message={noSignIns}/>
          : shownSignIns.length===0
          ? <EmptyState icon={<LogIn size={28}/>} message="No sign-ins match these filters. Clear the search or choose All results."/>
          : <div className="tbl-wrap">
              <table className="data-tbl">
                <thead><tr><SortTh label="User" col="user" sortBy={signInSort} sortDir={signInDir} onSort={onSignInSort}/><th scope="col">App</th><th scope="col">Location</th><SortTh label="Time" col="when" sortBy={signInSort} sortDir={signInDir} onSort={onSignInSort}/><th scope="col">Result</th></tr></thead>
                <tbody>
                  {shownSignIns.map((s,i)=>(
                    <tr key={i} className="tbl-row-click" {...rowActivation(()=>setSelectedSignIn(s), "Open sign-in detail")}>
                      <td><div className="al-title">{s.upn?.split("@")[0]??"Unknown"}</div></td>
                      <td className="al-desc">{s.app??"—"}</td>
                      <td className="al-desc">{countryFlag(s.country) && <span className="flag-emoji">{countryFlag(s.country)}</span>} {[s.city,s.country].filter(Boolean).join(", ")||"Unknown"}</td>
                      <td className="al-date" title={fmtFullTime(s.created)}>{relTime(s.created) || fmtDate(s.created)}</td>
                      <td><Badge label={s.success?"Success":"Failed"} tone={s.success?"good":"error"}/></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
        }
      </Card>
    </div>
  );
}
