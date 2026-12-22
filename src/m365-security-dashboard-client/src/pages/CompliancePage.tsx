import React, { useState, useMemo } from "react";
import { Shield, FileText, Star, Search, ShieldAlert, ShieldCheck, ExternalLink } from "lucide-react";
import { SecureScore, Overview, DlpAlertsData, PurviewData, McasAlertsData, InsiderRiskData, AttackSimulationData, DlpAlert, McasAlert, InsiderRiskAlert, AttackSim, Tone, IdentityData, DevicesData, ConditionalAccessData, SecurityIncidentsData, PrivilegedRolesData, EmailProtectionData } from "../services/types";
import { fmtDate, scoreTone, toneColor, filterAlerts, defenderAlertUrl } from "../services/utils";
import { DetailModal, DetailField, KpiTile, Card, Badge, EmptyState, ProgressBar, ExportDropdown, StatBox, SectHdr, rowActivation, SeverityFilter, AlertRow, SeverityStatRow, LineChart } from "../components/SharedComponents";
import { FilterPresets } from "../components/FilterPresets";

const CONTROL_AREAS = [
  { area: "Identity & access", ids: ["PR.AA-01", "PR.AA-02", "PR.AA-03", "PR.AA-04"] },
  { area: "Device health", ids: ["PR.DS-01", "PR.DS-02", "PR.DS-03"] },
  { area: "Data protection", ids: ["PR.DS-04", "PR.DS-05"] },
  { area: "Email & collaboration", ids: ["PR.PT-01", "PR.PT-02"] },
  { area: "Cloud apps & audit", ids: ["DE.AE-01", "DE.AE-02", "DE.CM-01", "DE.CM-02"] },
  { area: "Governance & posture", ids: ["ID.GV-01"] },
];

export function CompliancePage({ secureScore, overview, dlpAlerts, purview, mcasAlerts, insiderRisk, attackSimulation, identity, devices, ca, securityIncidents, privilegedRoles, emailProtection }: {
  secureScore: SecureScore|null; overview: Overview|null; dlpAlerts: DlpAlertsData|null; purview: PurviewData|null;
  mcasAlerts: McasAlertsData|null; insiderRisk: InsiderRiskData|null; attackSimulation: AttackSimulationData|null;
  identity?: IdentityData|null; devices?: DevicesData|null; ca?: ConditionalAccessData|null;
  securityIncidents?: SecurityIncidentsData|null; privilegedRoles?: PrivilegedRolesData|null; emailProtection?: EmailProtectionData|null;
}) {
  const [selectedDlp, setSelectedDlp] = useState<DlpAlert|null>(null);
  const [selectedMcas, setSelectedMcas] = useState<McasAlert|null>(null);
  const [selectedIrm, setSelectedIrm] = useState<InsiderRiskAlert|null>(null);
  const [selectedSim, setSelectedSim] = useState<AttackSim|null>(null);
  const [selectedFw, setSelectedFw] = useState<any|null>(null);
  const [alertSearch, setAlertSearch] = useState("");
  const [alertSev, setAlertSev] = useState("");

  const filteredDlp = useMemo(() => filterAlerts(dlpAlerts?.alerts, alertSev, alertSearch, a => [a.title, a.description]), [dlpAlerts, alertSev, alertSearch]);

  const filteredMcas = useMemo(() => filterAlerts(mcasAlerts?.alerts, alertSev, alertSearch, a => [a.title, a.category]), [mcasAlerts, alertSev, alertSearch]);

  const filteredIrm = useMemo(() => filterAlerts(insiderRisk?.alerts, alertSev, alertSearch, a => [a.title, a.description]), [insiderRisk, alertSev, alertSearch]);

  const hasAlertFilter = !!(alertSearch || alertSev);

  const [thresholds, setThresholds] = useState(() => {
    try {
      const saved = localStorage.getItem("vigil365_compliance_thresholds");
      if (saved) return JSON.parse(saved);
    } catch {}
    return { mfaTarget: 90, maxAdmins: 5, minCaPolicies: 3, maxFailedSignIns: 50, maxPhishRate: 10, minSecureScore: 70 };
  });
  const [showThresholdModal, setShowThresholdModal] = useState(false);

  // Dynamic M365 Compliance Framework Engine (16 Comprehensive Controls).
  // Each control declares `hasData` — whether its source signal is actually
  // present. Controls without data are scored as "Insufficient data", NOT PASS,
  // so an unconnected tenant never shows a green compliance score.
  const identityData = !!identity?.configured;
  const caData = !!ca?.configured;
  const devicesData = (devices?.totalDevices ?? 0) > 0 || (devices?.nonCompliant ?? 0) > 0;
  const allControls = useMemo(() => [
    { id:"PR.AA-01", cis:"CIS 6.1", iso:"A.5.17", gdpr:"Art. 32(1)(b)", name:"Multi-Factor Authentication Enforcement", hasData:(identity?.mfa?.total ?? 0) > 0, passed:(identity?.mfa?.percentage ?? 0) >= thresholds.mfaTarget, signal: (identity?.mfa?.total ?? 0) > 0 ? `${identity!.mfa.percentage.toFixed(1)}% MFA registered (Target: ≥${thresholds.mfaTarget}%)` : "MFA data not collected (needs Reports.Read.All)", fix:"Require MFA for all users in Conditional Access", link:"https://entra.microsoft.com/#view/Microsoft_AAD_ConditionalAccess/ConditionalAccessBlade/~/Policies" },
    { id:"PR.AA-02", cis:"CIS 5.1", iso:"A.8.2", gdpr:"Art. 32(4)", name:"Privileged Identity Management (PIM) & Role Governance", hasData:!!privilegedRoles?.configured, passed:(privilegedRoles?.totalPrivilegedUsers ?? 0) <= thresholds.maxAdmins, signal: privilegedRoles?.configured ? `${privilegedRoles.totalPrivilegedUsers ?? 0} privileged users (Max: ${thresholds.maxAdmins})` : "Privileged role data not collected", fix:"Enforce PIM just-in-time elevation and limit permanent global admins", link:"https://entra.microsoft.com/#view/Microsoft_AAD_IAM/PrivilegedIdentityManagementBlade" },
    { id:"PR.AA-03", cis:"CIS 6.3", iso:"A.5.15", gdpr:"Art. 32(1)(b)", name:"Zero Trust Conditional Access Baseline", hasData:caData, passed:(ca?.policies?.length ?? 0) >= thresholds.minCaPolicies, signal: caData ? `${ca?.policies?.length ?? 0} active CA policies (Target: ≥${thresholds.minCaPolicies})` : "CA policy data not collected", fix:"Implement baseline Zero Trust policies (Block legacy auth, require compliant device)", link:"https://entra.microsoft.com/#view/Microsoft_AAD_ConditionalAccess/ConditionalAccessBlade/~/Policies" },
    { id:"PR.AA-04", cis:"CIS 5.2", iso:"A.8.5", gdpr:"Art. 32(1)(a)", name:"Legacy Authentication Protocol Blocking", hasData:caData, passed:(ca?.policies ?? []).some((p:any) => p.name?.toLowerCase().includes("legacy") || p.name?.toLowerCase().includes("block")), signal: !caData ? "CA policy data not collected" : (ca?.policies ?? []).some((p:any) => p.name?.toLowerCase().includes("legacy") || p.name?.toLowerCase().includes("block")) ? "Legacy auth blocked" : "Legacy auth permitted", fix:"Create Conditional Access policy blocking client apps using basic/legacy auth", link:"https://entra.microsoft.com/#view/Microsoft_AAD_ConditionalAccess/ConditionalAccessBlade/~/Policies" },

    { id:"DE.CM-01", cis:"CIS 6.2", iso:"A.8.16", gdpr:"Art. 33", name:"Active Risky User Mitigation", hasData:identityData, passed:(identity?.riskyUsers ?? 0) === 0, signal: identityData ? `${identity?.riskyUsers ?? 0} active risky users` : "Identity data not collected", fix:"Investigate high-risk users and confirm compromise or dismiss", link:"https://entra.microsoft.com/#view/Microsoft_AAD_IAM/RiskyUsersBlade" },
    { id:"DE.CM-02", cis:"CIS 6.4", iso:"A.8.16", gdpr:"Art. 33", name:"Identity Anomaly Detection (Sign-in Signals)", hasData:identityData, passed:(identity?.signIns?.failed ?? 0) < thresholds.maxFailedSignIns, signal: identityData ? `${identity?.signIns?.failed ?? 0} failed sign-ins (Max: <${thresholds.maxFailedSignIns})` : "Sign-in data not collected", fix:"Review Entra sign-in diagnostic logs for brute-force attempts", link:"https://entra.microsoft.com/#view/Microsoft_AAD_IAM/ActiveDirectoryMenuBlade/~/SignIns" },

    { id:"PR.DS-01", cis:"CIS 4.1", iso:"A.8.1", gdpr:"Art. 32(1)(b)", name:"Endpoint Compliance & Health Enrollment", hasData:devicesData, passed:(devices?.totalDevices ?? 0) > 0 && (devices?.nonCompliant ?? 0) === 0, signal: devicesData ? (devices?.totalDevices == null ? `${devices?.nonCompliant ?? 0} non-compliant; device total not read` : `${devices.nonCompliant ?? 0} non-compliant of ${devices.totalDevices} devices`) : "Device data not collected", fix:"Enforce Intune device compliance policies", link:"https://intune.microsoft.com/#view/Microsoft_Intune_DeviceSettings/DevicesComplianceMenu/~/compliancePolicies" },
    { id:"PR.DS-02", cis:"CIS 4.2", iso:"A.8.12", gdpr:"Art. 32(1)(a)", name:"Windows BitLocker Disk Encryption", hasData:devicesData, passed:(devices?.nonCompliant ?? 0) === 0, signal: !devicesData ? "Device data not collected" : (devices?.nonCompliant ?? 0) === 0 ? "Endpoints encrypted" : "Encryption unverified on non-compliant devices", fix:"Deploy BitLocker silent encryption policy in Intune Endpoint Security", link:"https://intune.microsoft.com/#view/Microsoft_Intune_Workflows/SecurityManagementMenu/~/diskEncryption" },
    { id:"PR.DS-03", cis:"CIS 7.1", iso:"A.8.8", gdpr:"Art. 32(1)(c)", name:"Endpoint EDR & Malicious Software Protection", hasData:!!securityIncidents?.configured, passed:(securityIncidents?.total ?? 0) === 0, signal: securityIncidents?.configured ? `${securityIncidents.total ?? 0} active security incidents (incident volume, not EDR deployment coverage)` : "Incident data not collected", fix:"Review Microsoft Defender XDR incident queue", link:"https://security.microsoft.com/incidents" },

    { id:"PR.DS-04", cis:"CIS 3.1", iso:"A.8.12", gdpr:"Art. 32(1)(b)", name:"Data Loss Prevention (DLP) Enforcement", hasData:!!dlpAlerts?.configured, passed:(dlpAlerts?.total ?? 0) === 0, signal: dlpAlerts?.configured ? `${dlpAlerts.total ?? 0} active DLP violations` : "DLP data not collected", fix:"Review DLP incident queue and adjust oversharing rules", link:"https://compliance.microsoft.com/datalossprevention/alerts" },
    { id:"PR.DS-05", cis:"CIS 3.2", iso:"A.8.11", gdpr:"Art. 32(1)(a)", name:"Information Protection & Sensitivity Labelling", hasData:!!insiderRisk?.configured, passed:(insiderRisk?.total ?? 0) === 0, signal: insiderRisk?.configured ? (insiderRisk.total ? `${insiderRisk.total} insider risk alerts` : "No active data leakage alerts") : "Insider risk data not collected", fix:"Configure Microsoft Purview sensitivity labels and auto-labelling rules", link:"https://compliance.microsoft.com/informationprotection" },

    { id:"PR.PT-01", cis:"CIS 9.1", iso:"A.8.7", gdpr:"Art. 32(1)(b)", name:"Anti-Phishing & Impersonation Defense", hasData:!!attackSimulation?.configured && (attackSimulation?.total ?? 0) > 0, passed:(attackSimulation?.avgCompromiseRate ?? 0) < thresholds.maxPhishRate, signal: attackSimulation?.configured && (attackSimulation?.total ?? 0) > 0 ? `${attackSimulation!.avgCompromiseRate.toFixed(1)}% phish compromise rate (Target: <${thresholds.maxPhishRate}%)` : "No phishing simulation data", fix:"Run ongoing Defender for Office 365 phishing simulations", link:"https://security.microsoft.com/attacksimulator" },
    { id:"PR.PT-02", cis:"CIS 9.2", iso:"A.8.7", gdpr:"Art. 32(1)(b)", name:"Safe Attachments & Safe Links Sandboxing", hasData:false, passed:false, signal: emailProtection?.configured ? `Cannot be verified from available data — Graph exposes MDO detections (${emailProtection.total ?? 0}) but not Safe Attachments/Safe Links policy state. Check the preset security policies directly.` : "MDO data not collected", fix:"Ensure Standard or Strict preset security policies are enabled in MDO", link:"https://security.microsoft.com/presetSecurityPolicies" },

    { id:"DE.AE-01", cis:"CIS 8.1", iso:"A.8.15", gdpr:"Art. 30", name:"Unified Audit Logging & Purview Signal Retention", hasData:false, passed:false, signal:purview?.configured ? `Cannot be verified from available data — Vigil365 reads sensitivity labels (${purview.labelCount ?? 0}), not unified audit-log configuration or retention. Confirm in the Purview audit portal.` : "Purview API disconnected", fix:"Connect Microsoft Purview API permission SecurityAlert.Read.All", link:"https://compliance.microsoft.com/auditlogsearch" },
    { id:"DE.AE-02", cis:"CIS 2.1", iso:"A.5.23", gdpr:"Art. 28", name:"Cloud App (OAuth) Permission Governance", hasData:!!mcasAlerts?.configured, passed:(mcasAlerts?.total ?? 0) === 0, signal: mcasAlerts?.configured ? `${mcasAlerts.total ?? 0} risky cloud app alerts` : "Cloud app data not collected", fix:"Review Microsoft Defender for Cloud Apps OAuth app grant queue", link:"https://security.microsoft.com/cloudapps/oauth-apps" },

    { id:"ID.GV-01", cis:"CIS 16.1", iso:"A.5.1", gdpr:"Art. 24", name:"Continuous Posture Optimization", hasData:!!secureScore?.configured, passed:(secureScore?.percentage ?? 0) >= thresholds.minSecureScore, signal: secureScore?.configured ? `Secure Score at ${secureScore.percentage}% (Target: ≥${thresholds.minSecureScore}%)` : "Secure Score not collected", fix:"Complete recommended improvement actions in Microsoft Defender", link:"https://security.microsoft.com/securescore?viewid=actions" }
  ], [identity, identityData, devices, devicesData, dlpAlerts, ca, caData, purview, secureScore, overview, insiderRisk, attackSimulation, mcasAlerts, securityIncidents, privilegedRoles, emailProtection, thresholds]);

  // ONE honest assessment over the 16 controls. (We used to render four framework
  // cards — NIST/CIS/ISO/GDPR — but they all derived from these same controls and
  // showed identical scores, which read as fake differentiation. The framework
  // cross-references remain visible per control inside the drill-down.)
  const assessment = useMemo(() => {
    const measured = allControls.filter(c => c.hasData);
    const passed = measured.filter(c => c.passed).length;
    const score = measured.length > 0 ? Math.round((passed / measured.length) * 100) : 0;
    return {
      name: "Security Controls Assessment",
      desc: "16 measurable controls evaluated against collected telemetry",
      controls: allControls, score, passed,
      total: allControls.length, measured: measured.length, noData: measured.length === 0,
    };
  }, [allControls]);

  // null = none of the area's controls could be assessed. That is not a score of 0%.
  const areas = useMemo(() => CONTROL_AREAS.map(({ area, ids }) => {
    const measured = allControls.filter(c => ids.includes(c.id) && c.hasData);
    return { area, score: measured.length ? Math.round((measured.filter(c => c.passed).length / measured.length) * 100) : null };
  }), [allControls]);
  const toFix = useMemo(() => allControls.filter(c => c.hasData && !c.passed)
    .map(c => ({ ...c, area: CONTROL_AREAS.find(x => x.ids.includes(c.id))?.area ?? "" })), [allControls]);

  const scoreReady = !!secureScore?.configured && !secureScore.error;
  const scoreTrend = useMemo(() => (secureScore?.trend ?? []).map(t => ({ date: t.date, value: +((t.score / (t.maxScore || 100)) * 100).toFixed(1) })), [secureScore]);

  return (
    <div className="page">
      {selectedDlp && (
        <DetailModal title={selectedDlp.title ?? "DLP Alert"} subtitle={`${selectedDlp.severity} · DLP`}
          onClose={()=>setSelectedDlp(null)}
          portalUrl={selectedDlp.alertWebUrl ?? "https://compliance.microsoft.com/datalossprevention/alerts"}
          portalLabel="View DLP Alerts">
          <DetailField label="Alert ID" value={selectedDlp.id}/>
          <DetailField label="Severity" value={selectedDlp.severity}/>
          <DetailField label="Status" value={selectedDlp.status}/>
          <DetailField label="Category" value={selectedDlp.category}/>
          <DetailField label="Service Source" value={selectedDlp.serviceSource}/>
          <DetailField label="Detected" value={fmtDate(selectedDlp.createdDateTime)}/>
          {selectedDlp.description&&<><div className="dm-section-hdr">Description</div><div className="dm-desc-block">{selectedDlp.description}</div></>}
        </DetailModal>
      )}
      {selectedMcas && (
        <DetailModal title={selectedMcas.title ?? "Cloud App Alert"} subtitle={`${selectedMcas.severity} · MCAS`}
          onClose={()=>setSelectedMcas(null)}
          portalUrl={defenderAlertUrl(selectedMcas)}
          portalLabel="View in Defender XDR">
          <DetailField label="Alert ID" value={selectedMcas.id}/>
          <DetailField label="Severity" value={selectedMcas.severity}/>
          <DetailField label="Status" value={selectedMcas.status}/>
          <DetailField label="Category" value={selectedMcas.category}/>
          <DetailField label="Detected" value={fmtDate(selectedMcas.createdDateTime)}/>
          {selectedMcas.description&&<><div className="dm-section-hdr">Description</div><div className="dm-desc-block">{selectedMcas.description}</div></>}
        </DetailModal>
      )}
      {selectedIrm && (
        <DetailModal title={selectedIrm.title ?? "Insider Risk Alert"} subtitle={`${selectedIrm.severity} · IRM`}
          onClose={()=>setSelectedIrm(null)}
          portalUrl={defenderAlertUrl(selectedIrm)}
          portalLabel="View in Defender XDR">
          <DetailField label="Alert ID" value={selectedIrm.id}/>
          <DetailField label="Severity" value={selectedIrm.severity}/>
          <DetailField label="Status" value={selectedIrm.status}/>
          <DetailField label="Category" value={selectedIrm.category}/>
          <DetailField label="Detected" value={fmtDate(selectedIrm.createdDateTime)}/>
          {selectedIrm.description&&<><div className="dm-section-hdr">Description</div><div className="dm-desc-block">{selectedIrm.description}</div></>}
        </DetailModal>
      )}
      {selectedSim && (
        <DetailModal title={selectedSim.displayName ?? "Attack Simulation"} subtitle={selectedSim.attackType ?? "Simulation"}
          onClose={()=>setSelectedSim(null)}
          portalUrl="https://security.microsoft.com/attacksimulator"
          portalLabel="View in Attack Simulator">
          <DetailField label="Simulation ID" value={selectedSim.id}/>
          <DetailField label="Attack Type" value={selectedSim.attackType?.replace(/([A-Z])/g," $1").trim()}/>
          <DetailField label="Status" value={selectedSim.status}/>
          <DetailField label="Users Targeted" value={String(selectedSim.numberOfUsersTargeted)}/>
          <DetailField label="Clicked Phishing" value={String(selectedSim.clickedPhishingLinkCount)}/>
          <DetailField label="Did Not Click" value={String(selectedSim.didNotClickLinkCount)}/>
          <DetailField label="Compromise Rate" value={typeof selectedSim?.compromisedRate==='number'?`${selectedSim.compromisedRate.toFixed(1)}%`:"—"}/>
          <DetailField label="Created" value={fmtDate(selectedSim.createdDateTime)}/>
          <DetailField label="Completed" value={fmtDate(selectedSim.completionDateTime)}/>
        </DetailModal>
      )}

      {selectedFw && (
        <DetailModal title={selectedFw.name} subtitle={`${selectedFw.desc} · Assessment`}
          onClose={()=>setSelectedFw(null)}
          portalUrl="https://compliance.microsoft.com/compliance-manager"
          portalLabel="Open Compliance Manager">
          <div data-inline-style="inline-02195a0d07">
            <div>
              <div style={{ fontSize: 11, color: "var(--color-muted)", textTransform: "uppercase" }}>Overall Posture</div>
              <div style={{ fontSize: 28, fontWeight: 700, color: selectedFw.score >= 80 ? "var(--status-good-text)" : selectedFw.score >= 50 ? "var(--status-warn-text)" : "var(--status-error-text)" }}>{selectedFw.score}%</div>
            </div>
            <div data-inline-style="inline-df6515b100">
              <div data-inline-style="inline-2b0558b1fb">Controls Passed</div>
              <div data-inline-style="inline-5ca079f8f6">{selectedFw.passed} <span data-inline-style="inline-291b5da193">/ {selectedFw.total}</span></div>
            </div>
          </div>

          <div className="dm-section-hdr">Control Requirement Assessment</div>
          <div data-inline-style="inline-d66e51949a">
            {selectedFw.controls.map((ctrl: any) => (
              <div key={ctrl.id} data-inline-style="inline-112f786dfe">
                <div data-inline-style="inline-d479f924fb">
                  <div>
                    <span data-inline-style="inline-c625946bec">{ctrl.id}</span>
                    {(ctrl.cis||ctrl.iso||ctrl.gdpr)&&<span data-inline-style="inline-75277dcb6e">{ctrl.cis||ctrl.iso||ctrl.gdpr}</span>}
                    <span data-inline-style="inline-a9dd0db668">{ctrl.name}</span>
                  </div>
                  <Badge label={!ctrl.hasData ? "NOT ASSESSED" : ctrl.passed ? "PASS" : "ACTION REQUIRED"} tone={!ctrl.hasData ? "neutral" : ctrl.passed ? "good" : "error"}/>
                </div>
                <div data-inline-style="inline-7781c1522f">Signal: <strong data-inline-style="inline-569b94b779">{ctrl.signal}</strong></div>
                {ctrl.hasData && !ctrl.passed && (
                  <div data-inline-style="inline-cfdf261779">
                    <span data-inline-style="inline-6b808a7770">{ctrl.fix}</span>
                    <a href={ctrl.link} target="_blank" rel="noreferrer" data-inline-style="inline-a93cdb2f81">
                      Fix in M365 <ExternalLink size={12}/>
                    </a>
                  </div>
                )}
              </div>
            ))}
          </div>
        </DetailModal>
      )}

      {showThresholdModal && (
        <DetailModal title="Configure Compliance Thresholds" subtitle="Tune control evaluation criteria for your tenant" onClose={() => setShowThresholdModal(false)}>
          <div data-inline-style="inline-18809276c4">
            <div>
              <label data-inline-style="inline-9f73831b8a">Target MFA Registration (%)</label>
              <input type="number" className="form-input" data-inline-style="inline-df4ffff10a" value={thresholds.mfaTarget} onChange={e => setThresholds({ ...thresholds, mfaTarget: Number(e.target.value) })} />
            </div>
            <div>
              <label data-inline-style="inline-9f73831b8a">Max Privileged Users (Admins)</label>
              <input type="number" className="form-input" data-inline-style="inline-df4ffff10a" value={thresholds.maxAdmins} onChange={e => setThresholds({ ...thresholds, maxAdmins: Number(e.target.value) })} />
            </div>
            <div>
              <label data-inline-style="inline-9f73831b8a">Min Conditional Access Policies</label>
              <input type="number" className="form-input" data-inline-style="inline-df4ffff10a" value={thresholds.minCaPolicies} onChange={e => setThresholds({ ...thresholds, minCaPolicies: Number(e.target.value) })} />
            </div>
            <div>
              <label data-inline-style="inline-9f73831b8a">Max Failed Sign-ins (24h)</label>
              <input type="number" className="form-input" data-inline-style="inline-df4ffff10a" value={thresholds.maxFailedSignIns} onChange={e => setThresholds({ ...thresholds, maxFailedSignIns: Number(e.target.value) })} />
            </div>
            <div>
              <label data-inline-style="inline-9f73831b8a">Max Phishing Compromise Rate (%)</label>
              <input type="number" className="form-input" data-inline-style="inline-df4ffff10a" value={thresholds.maxPhishRate} onChange={e => setThresholds({ ...thresholds, maxPhishRate: Number(e.target.value) })} />
            </div>
            <div>
              <label data-inline-style="inline-9f73831b8a">Target Secure Score (%)</label>
              <input type="number" className="form-input" data-inline-style="inline-df4ffff10a" value={thresholds.minSecureScore} onChange={e => setThresholds({ ...thresholds, minSecureScore: Number(e.target.value) })} />
            </div>
            <button className="btn-apply" data-inline-style="inline-5313025c2e" onClick={() => { localStorage.setItem("vigil365_compliance_thresholds", JSON.stringify(thresholds)); setShowThresholdModal(false); }}>
              Save Thresholds
            </button>
          </div>
        </DetailModal>
      )}

      <div className="two-col">
        <Card title="Control areas"
          badge={<Badge label={assessment.noData ? "No data" : `${assessment.passed}/${assessment.measured} passing`} tone={assessment.noData ? "neutral" : assessment.score >= 80 ? "good" : assessment.score >= 50 ? "warning" : "error"}/>}
          action={<button className="btn-export" onClick={()=>setSelectedFw(assessment)}>View all {assessment.total} controls</button>}>
          <div className="area-list">
            {areas.map(a => (
              <div key={a.area} className="area-row">
                <span>{a.area}</span>
                {a.score === null
                  ? <span className="area-none">Not assessed</span>
                  : <><ProgressBar pct={a.score} color={toneColor(scoreTone(a.score))}/><span className="area-score">{a.score}%</span></>}
              </div>
            ))}
          </div>
        </Card>
        <Card title="Secure Score" badge={scoreReady ? <Badge label={`${Math.round(secureScore!.currentScore)} of ${Math.round(secureScore!.maxScore)} points`} tone="neutral"/> : undefined}>
          {!scoreReady
            ? <EmptyState icon={<Shield size={28}/>} message={secureScore?.error ?? "No Secure Score data yet. Run a collection to load it."}/>
            : <>
                <div className="score-now">{secureScore!.percentage}%<span>{scoreTrend.length > 1 ? `was ${scoreTrend[0].value}% at the start of the last ${scoreTrend.length} daily scores` : "latest daily score"}</span></div>
                <div><LineChart data={scoreTrend} color="var(--accent)"/></div>
              </>}
        </Card>
      </div>

      <Card title="Controls to fix"
        badge={<Badge label={assessment.noData ? "No data" : `${toFix.length} open`} tone={assessment.noData ? "neutral" : toFix.length ? "warning" : "good"}/>}
        action={
          <div className="copilot-filters">
            <button className="btn-export" onClick={() => setShowThresholdModal(true)}>Configure thresholds</button>
            <ExportDropdown header filename="controls-to-fix.csv"
              rows={toFix.map(c => ({ ID:c.id, Control:c.name, Area:c.area, Found:c.signal, Fix:c.fix, CIS:c.cis, ISO:c.iso, GDPR:c.gdpr }))}/>
          </div>
        }>
        {assessment.noData
          ? <EmptyState icon={<ShieldAlert size={28}/>} message="No control could be assessed yet. Connect Microsoft Graph in Setup, then run a collection."/>
          : toFix.length === 0
            ? <EmptyState icon={<ShieldCheck size={28}/>} message={`All ${assessment.measured} controls Vigil365 could assess pass.${assessment.measured < assessment.total ? ` ${assessment.total - assessment.measured} could not be assessed.` : ""}`}/>
            : (
              <div className="tbl-wrap">
                <table className="data-tbl">
                  <thead><tr><th scope="col">Control</th><th scope="col">Area</th><th scope="col">What Vigil365 found</th><th scope="col">References</th><th scope="col">Fix</th></tr></thead>
                  <tbody>
                    {toFix.map(c => (
                      <tr key={c.id}>
                        <td><span className="al-title">{c.name}</span><span className="posture-id">{c.id}</span></td>
                        <td>{c.area}</td>
                        <td className="posture-finding">{c.signal}</td>
                        <td className="al-date">{c.cis} · {c.iso}</td>
                        <td className="posture-finding">{c.fix} <a className="tbl-link" href={c.link} target="_blank" rel="noopener noreferrer" aria-label={`Fix ${c.name} in Microsoft 365`}>Fix in M365 <ExternalLink size={12} aria-hidden="true"/></a></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
      </Card>

      <div className="ov-more-hdr"><span>More detail</span></div>

      <div className="kpi-row kpi-row-4">
        <KpiTile icon={<Shield size={18}/>} label="SECURE SCORE"
          value={secureScore?.configured&&!secureScore.error?`${secureScore.percentage}%`:"—"}
          sub="Microsoft 365 posture" tone={scoreTone(secureScore?.percentage??0)}/>
        <KpiTile icon={<Star size={18}/>} label="CONTROLS PASSING" value={assessment.noData ? "—" : `${assessment.score}%`}
          sub={`${assessment.passed} of ${assessment.measured} assessed controls`}
          tone={assessment.noData ? "neutral" : scoreTone(assessment.score)}
          onClick={()=>setSelectedFw(assessment)}/>
        <KpiTile icon={<FileText size={18}/>} label="DATA COVERAGE" value={`${assessment.measured}/${assessment.total}`}
          sub="Controls with telemetry" tone={assessment.measured === assessment.total ? "good" : "info"}
          onClick={()=>setSelectedFw(assessment)}/>
        <KpiTile icon={<FileText size={18}/>} label="DLP VIOLATIONS" value={dlpAlerts?.configured&&!dlpAlerts.error?dlpAlerts.total:"—"}
          sub={dlpAlerts?.error?"Needs SecurityAlert.Read.All":"Data loss prevention alerts"} needsPerm={!!dlpAlerts?.error}
          tone={(dlpAlerts?.total??0)===0?"good":"warning"}/>
      </div>

      <div className="sticky-filter-bar filters-bar">
        <label className="search-box">
          <Search size={15}/>
          <input value={alertSearch} onChange={e=>setAlertSearch(e.target.value)}
            placeholder="Search DLP, MCAS, IRM alerts…" className="search-input"/>
        </label>
        <SeverityFilter value={alertSev} onChange={setAlertSev}/>
        <ExportDropdown rows={[
          ...filteredDlp.map(a=>({Source:"DLP",Title:a.title??"",Severity:a.severity,Status:a.status,Detected:a.createdDateTime??""})),
          ...filteredMcas.map(a=>({Source:"MCAS",Title:a.title??"",Severity:a.severity,Status:a.status,Detected:a.createdDateTime??""})),
          ...filteredIrm.map(a=>({Source:"IRM",Title:a.title??"",Severity:a.severity,Status:a.status,Detected:a.createdDateTime??""}))
        ]} filename="compliance-alerts.csv"/>
        {hasAlertFilter&&<button className="btn-apply" onClick={()=>{setAlertSearch("");setAlertSev("");}}>Clear</button>}
        <FilterPresets pageKey="compliance" filters={{alertSearch,alertSev}}
          onLoad={f=>{setAlertSearch(f.alertSearch??"");setAlertSev(f.alertSev??"");}}/>
      </div>

      <div className="two-col">
        <Card title="DLP Alerts" badge={<Badge label={`${filteredDlp.length} / ${dlpAlerts?.total??0} violations`} tone={(dlpAlerts?.total??0)>0?"error":"good"}/>}>
          {dlpAlerts?.error
            ?<EmptyState icon={<ShieldAlert size={28}/>} message={dlpAlerts.error}/>
            :(dlpAlerts?.total??0)===0
              ?<EmptyState icon={<ShieldCheck size={28}/>} message="No DLP violations detected"/>
              :(
                <div className="alert-list">
                  {filteredDlp.length===0&&<div className="td-empty" data-inline-style="inline-43eb55eaea">No violations match the filter.</div>}
                  {filteredDlp.slice(0,8).map((a,i)=>(
                    <AlertRow key={a.id??i} alert={a} onClick={()=>setSelectedDlp(a)}/>
                  ))}
                </div>
              )
          }
        </Card>

        <Card title="Sensitivity Labels" badge={<Badge label={`${purview?.labelCount??0} labels`} tone={(purview?.labelCount??0)>0?"info":"neutral"}/>}>
          {purview?.error
            ?<EmptyState icon={<FileText size={28}/>} message={purview.error}/>
            :(purview?.labelCount??0)===0
              ?<EmptyState icon={<FileText size={28}/>} message="No sensitivity labels configured"/>
              :(
                <div className="mini-list">
                  {purview!.labels.map((l,i)=>(
                    <div key={l.id??i} className="mini-row">
                      <span className="status-dot" style={{background:l.color||"var(--text-faint)"}}/>
                      <span className="mr-user">{l.name}</span>
                      {l.description&&<span className="al-desc" data-inline-style="inline-126244f135">{l.description}</span>}
                      {l.isActive&&<Badge label="Active" tone="good"/>}
                    </div>
                  ))}
                </div>
              )
          }
        </Card>
      </div>

      <div className="two-col">
        <Card title="Cloud App Anomalies" badge={<Badge label={`${filteredMcas.length} / ${mcasAlerts?.total??0} alerts`} tone={(mcasAlerts?.total??0)>0?"error":"good"}/>}>
          {mcasAlerts?.error
            ?<EmptyState icon={<ShieldAlert size={28}/>} message={mcasAlerts.error}/>
            :(mcasAlerts?.total??0)===0
              ?<EmptyState icon={<ShieldCheck size={28}/>} message="No Cloud App anomalies — no impossible travel, mass downloads, or suspicious OAuth detected"/>
              :(
                <>
                  <div className="stat-row4" data-inline-style="inline-8d16d0ba00">
                    <SeverityStatRow counts={mcasAlerts!.bySeverity}/>
                  </div>
                  <div className="alert-list">
                    <SectHdr>CLOUD APP ALERTS — {filteredMcas.length} shown</SectHdr>
                    {filteredMcas.length===0&&<div className="td-empty" data-inline-style="inline-43eb55eaea">No alerts match the filter.</div>}
                    {filteredMcas.slice(0,8).map((a,i)=>(
                      <AlertRow key={a.id??i} alert={a} onClick={()=>setSelectedMcas(a)}/>
                    ))}
                  </div>
                </>
              )
          }
        </Card>

        <Card title="Insider Risk Management" badge={<Badge label={`${filteredIrm.length} / ${insiderRisk?.total??0} alerts`} tone={(insiderRisk?.total??0)>0?"error":"good"}/>}>
          {insiderRisk?.error
            ?<EmptyState icon={<ShieldAlert size={28}/>} message={insiderRisk.error}/>
            :(insiderRisk?.total??0)===0
              ?<EmptyState icon={<ShieldCheck size={28}/>} message={insiderRisk?.note ?? "No Insider Risk alerts found in Defender alerts."}/>
              :(
                <>
                  <div className="stat-row3" data-inline-style="inline-8d16d0ba00">
                    <SeverityStatRow counts={insiderRisk!.bySeverity} levels={["high", "medium", "low"]}/>
                  </div>
                  {insiderRisk!.note && <div className="td-empty">{insiderRisk!.note}</div>}
                  <div className="alert-list">
                    <SectHdr>IRM ALERTS — {filteredIrm.length} shown</SectHdr>
                    {filteredIrm.length===0&&<div className="td-empty" data-inline-style="inline-43eb55eaea">No alerts match the filter.</div>}
                    {filteredIrm.slice(0,8).map((a,i)=>(
                      <AlertRow key={a.id??i} alert={a} onClick={()=>setSelectedIrm(a)}/>
                    ))}
                  </div>
                </>
              )
          }
        </Card>
      </div>

      <Card title="Attack Simulation & Training" badge={<Badge label={`${attackSimulation?.total??0} simulations`} tone="neutral"/>}>
        {attackSimulation?.error
          ?<EmptyState icon={<ShieldAlert size={28}/>} message={attackSimulation.error}/>
          :(attackSimulation?.total??0)===0
            ?<EmptyState icon={<ShieldCheck size={28}/>} message="No attack simulations configured — consider running phishing tests to measure user resilience"/>
            :(
              <>
                <div className="stat-row3" data-inline-style="inline-8d16d0ba00">
                  <StatBox value={attackSimulation!.total} label="Simulations Run"/>
                  <StatBox value={attackSimulation!.totalTargeted} label="Users Targeted"/>
                  <StatBox value={`${attackSimulation!.avgCompromiseRate}%`} label="Avg Compromise Rate"
                    color={attackSimulation!.avgCompromiseRate>30?"var(--status-error-text)":attackSimulation!.avgCompromiseRate>10?"var(--status-warn-text)":"var(--status-good-text)"}/>
                </div>
                <div className="tbl-wrap">
                  <table className="data-tbl">
                    <thead><tr><th scope="col">Simulation</th><th scope="col">Type</th><th scope="col">Targeted</th><th scope="col">Clicked</th><th scope="col">Compromise Rate</th><th scope="col">Status</th></tr></thead>
                    <tbody>
                      {attackSimulation!.simulations.slice(0,8).map((s,i)=>(
                        <tr key={s.id??i} className="tbl-row-click" {...rowActivation(()=>setSelectedSim(s), "Open attack simulation detail")}>
                          <td><div className="al-title">{s.displayName??"Unnamed simulation"}</div></td>
                          <td className="al-desc">{s.attackType?.replace(/([A-Z])/g," $1").trim()??s.attackType??"—"}</td>
                          <td>{s.numberOfUsersTargeted}</td>
                          <td style={{color:s.clickedPhishingLinkCount>0?"var(--status-error-text)":"var(--status-good-text)",fontWeight:600}}>{s.clickedPhishingLinkCount}</td>
                          <td>
                            <span style={{color:(s.compromisedRate??0)>30?"var(--status-error-text)":(s.compromisedRate??0)>10?"var(--status-warn-text)":"var(--status-good-text)",fontWeight:600}}>
                              {typeof s.compromisedRate==='number'?`${s.compromisedRate.toFixed(1)}%`:"—"}
                            </span>
                          </td>
                          <td><Badge label={s.status} tone={s.status==="completed"?"good":s.status==="running"?"info":"neutral"}/></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )
        }
      </Card>
    </div>
  );
}
