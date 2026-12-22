import React, { useState, useMemo } from "react";
import { ShieldCheck, Eye, ShieldOff, Shield, Search, AlertTriangle } from "lucide-react";
import { ConditionalAccessData, CAPolicy, Tone } from "../services/types";
import { fmtCaControl } from "../services/utils";
import { DetailModal, DetailField, KpiTile, Card, Badge, EmptyState, ExportDropdown, InfoRow, rowActivation} from "../components/SharedComponents";
import { FilterPresets } from "../components/FilterPresets";

const CONTROLS = [
  { control: "mfa", label: "Multi-factor authentication", rec: "Should cover all users & all apps at minimum" },
  { control: "compliantDevice", label: "Compliant device", rec: "Apply to sensitive apps and admin portals" },
  { control: "approvedApplication", label: "Approved app", rec: "Restrict to managed apps for mobile access" },
];

export function ConditionalAccessPage({ data }: { data: ConditionalAccessData|null }) {
  const [selectedPolicy, setSelectedPolicy] = useState<CAPolicy|null>(null);
  const [policySearch, setPolicySearch] = useState("");
  const [stateFilter, setStateFilter] = useState("");

  const stateTone = (s: string): Tone => s==="enabled"?"good":s==="enabledForReportingButNotEnforced"?"warning":"neutral";
  const stateLabel = (s: string) => s==="enabled"?"On":s==="enabledForReportingButNotEnforced"?"Report-only":"Off";
  const total = data?(data.enabled+data.disabled+data.reportOnly):0;

  const filteredPolicies = useMemo(() => {
    let items = data?.policies ?? [];
    if (stateFilter) items = items.filter(p=>p.state===stateFilter);
    if (policySearch) { const q=policySearch.toLowerCase(); items=items.filter(p=>p.name.toLowerCase().includes(q)||p.apps.toLowerCase().includes(q)||p.inclUsers.toLowerCase().includes(q)); }
    return items;
  }, [data, stateFilter, policySearch]);

  // Coverage gaps = recommended controls not enforced by any *enabled* policy —
  // the same measure the Control Coverage Analysis card below computes, surfaced
  // as the board's headline "Coverage gaps" figure. (The board's "Legacy auth
  // blocked" tile has no backing: a CA policy here carries no client-app-type
  // condition, so whether legacy auth is blocked can't be read reliably.)
  const coverage = CONTROLS.map(c => ({ ...c,
    enforcedBy: data?.policies.filter(p => p.controls.includes(c.control) && p.state === "enabled").length ?? 0,
    reportOnly: data?.policies.some(p => p.controls.includes(c.control) && p.state === "enabledForReportingButNotEnforced") ?? false,
  }));
  const gaps = data?.configured ? coverage.filter(c => c.enforcedBy === 0) : [];

  return (
    <div className="page">
      {selectedPolicy && (
        <DetailModal
          title={selectedPolicy.name}
          subtitle={`${stateLabel(selectedPolicy.state)} · Conditional Access`}
          onClose={()=>setSelectedPolicy(null)}
          portalUrl="https://entra.microsoft.com/#view/Microsoft_AAD_ConditionalAccess/ConditionalAccessBlade/~/Policies"
          portalLabel="View in Entra CA"
        >
          <DetailField label="Policy Name" value={selectedPolicy.name}/>
          <DetailField label="State" value={stateLabel(selectedPolicy.state)}/>
          <div className="dm-section-hdr">Conditions</div>
          <DetailField label="Users Included" value={selectedPolicy.inclUsers}/>
          <DetailField label="Users Excluded" value={selectedPolicy.exclUsers !== "None" ? selectedPolicy.exclUsers : null}/>
          <DetailField label="Applications" value={selectedPolicy.apps}/>
          {selectedPolicy.controls.length > 0 && (
            <>
              <div className="dm-section-hdr">Grant Controls</div>
              {selectedPolicy.controls.map((c,i)=><DetailField key={i} label={`Control ${i+1}`} value={fmtCaControl(c)}/>)}
            </>
          )}
        </DetailModal>
      )}
      {/* Board order: Policies · Report-only · (Legacy auth blocked) · Coverage
          gaps. "Legacy auth blocked" is not backed, so the Enabled count stands
          in that slot; the rest are the board's, computed live. */}
      <div className="kpi-row kpi-row-4">
        <KpiTile icon={<Shield size={18}/>} label="Policies" value={total}
          tone={total>0?"neutral":"warning"} onClick={()=>{setPolicySearch("");setStateFilter("");}}/>
        <KpiTile icon={<Eye size={18}/>} label="Report-only" value={data?.reportOnly??"—"}
          tone={(data?.reportOnly??0)>0?"warning":"neutral"}
          active={stateFilter==="enabledForReportingButNotEnforced"} onClick={()=>{setPolicySearch("");setStateFilter(stateFilter==="enabledForReportingButNotEnforced"?"":"enabledForReportingButNotEnforced");}}/>
        <KpiTile icon={<ShieldCheck size={18}/>} label="Enabled" value={data?.enabled??"—"}
          tone={(data?.enabled??0)>0?"good":"warning"}
          active={stateFilter==="enabled"} onClick={()=>{setPolicySearch("");setStateFilter(stateFilter==="enabled"?"":"enabled");}}/>
        <KpiTile icon={<ShieldOff size={18}/>} label="Coverage gaps" value={data?.configured?gaps.length:"—"}
          tone={gaps.length>0?"error":data?.configured?"good":"neutral"}/>
      </div>

      <Card title="Conditional Access policies"
        action={(data?.configured && data.policies.length>0) ? (
          <div data-inline-style="inline-8da89a75a7">
            <label className="search-box" data-inline-style="inline-8d14727966">
              <Search size={14}/>
              <input value={policySearch} onChange={e=>setPolicySearch(e.target.value)}
                placeholder="Search policy name, scope, apps…" className="search-input"/>
            </label>
            <select value={stateFilter} onChange={e=>setStateFilter(e.target.value)} className="filter-sel" data-inline-style="inline-1c8c76b2ad">
              <option value="">All states</option>
              <option value="enabled">On</option>
              <option value="enabledForReportingButNotEnforced">Report-only</option>
              <option value="disabled">Off</option>
            </select>
            <ExportDropdown header rows={filteredPolicies.map(p=>({ Name:p.name, State:stateLabel(p.state), Scope:p.inclUsers, Apps:p.apps, Controls:p.controls.map(fmtCaControl).join("; ") }))} filename="ca-policies.csv"/>
            {(policySearch||stateFilter)&&<button className="btn-apply" data-inline-style="inline-84a31235d6" onClick={()=>{setPolicySearch("");setStateFilter("");}}>Clear</button>}
            <FilterPresets pageKey="ca-policies" filters={{policySearch,stateFilter}}
              onLoad={f=>{setPolicySearch(f.policySearch??"");setStateFilter(f.stateFilter??"");}}/>
          </div>
        ) : undefined}>
        {!data?.configured
          ? <EmptyState message={data?.error??"Requires Policy.Read.All permission"}/>
          : data.policies.length===0
            ? <EmptyState icon={<ShieldOff size={36}/>} message="No Conditional Access policies found. This is a significant security gap."/>
            : <>
                <div className="tbl-wrap">
                  <table className="data-tbl">
                    <thead><tr><th scope="col">Policy</th><th scope="col">State</th><th scope="col">Users</th><th scope="col">Apps</th><th scope="col">Controls</th></tr></thead>
                    <tbody>
                      {filteredPolicies.length===0&&<tr><td colSpan={5} className="td-empty">No policies match the filter.</td></tr>}
                      {filteredPolicies.map((p,i)=>(
                        <tr key={i} className="tbl-row-click" {...rowActivation(()=>setSelectedPolicy(p), `Open policy ${p.name}`)}>
                          <td>{p.name}</td>
                          <td><Badge label={stateLabel(p.state)} tone={stateTone(p.state)}/></td>
                          <td className="trunc ca-scope" title={`${p.inclUsers}${p.exclUsers!=="None"?` · excludes ${p.exclUsers}`:""}`}>
                            {p.inclUsers}{p.exclUsers!=="None"&&<span className="tone-warning"> · excludes {p.exclUsers}</span>}
                          </td>
                          <td className="trunc ca-scope" title={p.apps}>{p.apps}</td>
                          <td>{p.controls.length>0?p.controls.map(fmtCaControl).join(" + "):"None"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {filteredPolicies.length < (data?.policies.length??0) && <div className="tbl-count">{filteredPolicies.length} of {data?.policies.length??0} policies</div>}
                </div>
              </>
        }
      </Card>

      {gaps.length > 0 && (
        <div className="notice-warn notice-line" role="note">
          <AlertTriangle size={16}/>
          <div>
            <strong>{gaps.length} {gaps.length === 1 ? "gap" : "gaps"}:</strong>{" "}
            {gaps.map(g => `${g.label.toLowerCase()} is ${g.reportOnly ? "still report-only" : "not required by any policy"}`).join(", ")}.
          </div>
        </div>
      )}

      <div className="ov-more-hdr"><span>More detail</span></div>

      <Card title="Control coverage">
        <div className="tbl-wrap">
          <table className="data-tbl">
            <thead><tr><th scope="col">Control</th><th scope="col">Enforced by</th><th scope="col">Best practice</th></tr></thead>
            <tbody>
              {coverage.map(c => (
                <tr key={c.control}>
                  <td>{c.label}</td>
                  <td><Badge label={`${c.enforcedBy} active ${c.enforcedBy===1?"policy":"policies"}`} tone={c.enforcedBy>0?"good":"error"}/></td>
                  <td>{c.rec}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
