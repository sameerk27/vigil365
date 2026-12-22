import React, { useState, useCallback, useEffect } from "react";
import { CheckCircle, AlertTriangle, ShieldCheck, ChevronRight, Check, X, HelpCircle, Search } from "lucide-react";
import { apiBase, apiFetch, isMspMode } from "../services/api";
import { showInstallToast } from "../services/toast";
import { fmtDate, matchesQuery, relTime } from "../services/utils";
import type { Overview } from "../services/types";
import { Card, Badge, CopyButton, EmptyState, ExportDropdown, InlineError } from "../components/SharedComponents";
import { SetupChecklist } from "../components/SetupChecklist";

const PERM_ORDER = { missing: 0, unknown: 1, granted: 2 };

export function SetupPage({ overview }: { overview?: Overview | null }) {
  const [status, setStatus] = useState<{ configured: boolean; tenantId: string; clientId: string; hasSecret: boolean; hasCertificate?: boolean; authMode?: string; loginInstance?: string; baseUrl?: string } | null>(null);
  const [permissions, setPermissions] = useState<{ permission: string; features: string[]; optional?: boolean; status: "missing" | "granted" | "unknown" }[] | null>(null);
  const [tenantId, setTenantId] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [loginInstance, setLoginInstance] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [errors, setErrors] = useState<{ tenantId?: string; clientId?: string; clientSecret?: string }>({});

  // Failed reads must not look like "Not configured": that invites an Admin to re-enter working credentials.
  const [statusFailed, setStatusFailed] = useState(false);
  const [permsFailed, setPermsFailed] = useState(false);
  const [permSearch, setPermSearch] = useState("");
  const [permStatus, setPermStatus] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const loadStatus = useCallback(async () => {
    setRefreshKey(k => k + 1);
    try {
      const r = await apiFetch(`${apiBase}/api/setup/graph`);
      if (r.ok) {
        const s = await r.json();
        setStatus(s);
        setTenantId(s.tenantId || "");
        setClientId(s.clientId || "");
        setLoginInstance(s.loginInstance || "");
        setBaseUrl(s.baseUrl || "");
        if (s.loginInstance || s.baseUrl) setShowAdvanced(true);
      }
      setStatusFailed(!r.ok);
    } catch { setStatusFailed(true); }
    try {
      const p = await apiFetch(`${apiBase}/api/setup/permissions`);
      if (p.ok) setPermissions((await p.json()).permissions);
      setPermsFailed(!p.ok);
    } catch { setPermsFailed(true); }
  }, []);

  useEffect(() => { loadStatus(); }, [loadStatus]);

  const validate = () => {
    const errs: typeof errors = {};
    if (!tenantId.trim()) errs.tenantId = "Tenant ID is required";
    else if (!/^([0-9a-fA-F-]{36}|[a-zA-Z0-9.-]+\.onmicrosoft\.com)$/.test(tenantId.trim())) errs.tenantId = "Must be a valid GUID or .onmicrosoft.com domain";
    
    if (!clientId.trim()) errs.clientId = "Client ID is required";
    else if (!/^[0-9a-fA-F-]{36}$/.test(clientId.trim())) errs.clientId = "Must be a valid GUID";

    if (!status?.hasSecret && !status?.hasCertificate && !clientSecret.trim()) errs.clientSecret = "Client Secret is required";

    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const save = async () => {
    if (!validate()) return;
    setSaving(true); setResult(null);
    try {
      const r = await apiFetch(`${apiBase}/api/setup/graph`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          tenantId: tenantId.trim(), 
          clientId: clientId.trim(), 
          clientSecret: clientSecret.trim(),
          loginInstance: loginInstance.trim(),
          baseUrl: baseUrl.trim()
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setResult({ ok: false, msg: d.error ?? "Could not save credentials" }); }
      else if (d.testOk) {
        setResult({ ok: true, msg: "Saved and connected to Microsoft Graph successfully." });
        showInstallToast("Graph configured"); // the install's own credentials, whichever client is selected
        setClientSecret("");
        await loadStatus();
      }
      else {
        setResult({ ok: false, msg: `Saved, but the connection test failed: ${d.testError ?? "unknown error"}` });
        await loadStatus();
      }
    } catch { setResult({ ok: false, msg: "Could not reach the API. Nothing was saved." }); }
    finally { setSaving(false); }
  };

  const field = (label: string, value: string, set: (v: string) => void, placeholder: string, type = "text", copyable = false, error?: string) => (
    <div className="policy-field">
      <span className="policy-label" data-inline-style="inline-c82cd24e1a">
        {label}
        {copyable && value.trim() && <CopyButton value={value.trim()} label={label} size={12}/>}
      </span>
      <input aria-label={label} className={`policy-input ${error ? 'err-input' : ''}`} type={type} value={value} placeholder={placeholder} onChange={e => { set(e.target.value); setErrors(prev => ({ ...prev, [label.includes('tenant') ? 'tenantId' : label.includes('client)') ? 'clientId' : 'clientSecret']: undefined })); }} />
      {error && <div className="setup-err">{error}</div>}
    </div>
  );

  const perms = permissions ?? [];
  const missing = perms.filter(p => p.status === "missing").length;
  const granted = perms.filter(p => p.status === "granted").length;
  const shownPerms = perms
    .filter(p => (!permStatus || p.status === permStatus) && matchesQuery(permSearch, p.permission, ...p.features))
    .sort((a, b) => PERM_ORDER[a.status] - PERM_ORDER[b.status] || a.permission.localeCompare(b.permission));
  const lastRun = overview?.lastRun;

  const connection: [string, React.ReactNode][] = [
    ["Graph credentials", statusFailed ? <Badge label="Couldn't be read" tone="neutral"/> : !status ? "—"
      : <Badge label={status.configured ? "Saved" : "Not set up"} tone={status.configured ? "good" : "warning"}/>],
    ["Signs in with", !status || !status.configured ? "—" : status.authMode === "certificate" ? "Certificate" : status.hasSecret ? "Client secret" : "—"],
    ["Permissions", permsFailed ? <Badge label="Couldn't be read" tone="neutral"/>
      : missing ? <Badge label={`${missing} missing`} tone="error"/>
      : granted ? <Badge label={`${granted} working`} tone="good"/> : <Badge label="Not checked yet" tone="neutral"/>],
    ["Last collection", lastRun ? (relTime(lastRun.completedAt ?? lastRun.startedAt) || fmtDate(lastRun.completedAt ?? lastRun.startedAt)) : overview ? "None yet" : "—"],
    ["Edition", <Badge label={isMspMode() ? "MSP" : "Single organisation"} tone="info"/>],
  ];

  return (
    <div className="page">
      <div className="setup-top">
        <SetupChecklist refreshKey={refreshKey} always/>
        <Card title="Connection &amp; app config">
          <dl className="setup-conn">
            {connection.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
          <div className="notice-warn setup-secret-note">
            <AlertTriangle size={15} aria-hidden="true"/>
            <p>Saved credentials are encrypted and never shown again. Vigil365 does not track when they expire: check the date in your Entra app registration and replace them before then.</p>
          </div>
        </Card>
      </div>

      <div className="ov-more-hdr"><span>Configuration</span></div>

      <Card id="graph-setup" title="Microsoft Graph credentials"
        badge={status ? <Badge label={status.configured ? "Saved" : "Not set up"} tone={status.configured ? "good" : "warning"}/> : undefined}>
        {statusFailed && <InlineError title="Couldn't read the current settings" message="Credentials may already be saved. Retry before entering them again." onRetry={loadStatus}/>}
        <p className="rec-intro">
          Enter the details from your Entra app registration. Vigil365 uses them to read your organisation's security
          data through Microsoft Graph. It only reads; it changes nothing.
        </p>
        <div className="setup-form">
          {field("Directory (tenant) ID", tenantId, setTenantId, "00000000-0000-0000-0000-000000000000", "text", true, errors.tenantId)}
          {field("Application (client) ID", clientId, setClientId, "00000000-0000-0000-0000-000000000000", "text", true, errors.clientId)}
          {field(status?.hasSecret ? "Client secret (leave blank to keep current)" : status?.hasCertificate ? "Client secret (not needed: a certificate is in use)" : "Client secret",
            clientSecret, setClientSecret, status?.hasSecret ? "••••••••" : "Paste secret value", "password", false, errors.clientSecret)}
          <button type="button" className="setup-advanced" aria-expanded={showAdvanced} onClick={() => setShowAdvanced(a => !a)}>
            <ChevronRight size={14} aria-hidden="true" className={showAdvanced ? "rec-chev is-open" : "rec-chev"}/>
            National clouds and advanced settings
          </button>
          {showAdvanced && (
            <div className="setup-advanced-body">
              {field("Login instance (authority)", loginInstance, setLoginInstance, "https://login.microsoftonline.com/", "text")}
              {field("Graph base URL", baseUrl, setBaseUrl, "https://graph.microsoft.com/", "text")}
            </div>
          )}
          <div><button className="btn-apply" disabled={saving} onClick={save}>{saving ? "Saving and testing…" : "Save and test connection"}</button></div>
          {result && (
            <div role="status" className={result.ok ? "setup-result is-ok" : "setup-result is-bad"}>
              {result.ok ? <CheckCircle size={15} aria-hidden="true"/> : <AlertTriangle size={15} aria-hidden="true"/>}
              {result.msg}
            </div>
          )}
        </div>
      </Card>

      {(status?.configured || perms.length > 0 || permsFailed) && (
        <Card title="Graph permissions"
          badge={perms.length > 0 ? <Badge label={missing ? `${missing} missing` : `${shownPerms.length} of ${perms.length}`} tone={missing ? "error" : "neutral"}/> : undefined}
          action={perms.length > 0 ? (
            <div className="copilot-filters">
              <label className="search-box">
                <Search size={14} aria-hidden="true"/>
                <input className="search-input" aria-label="Search permissions" value={permSearch} onChange={e => setPermSearch(e.target.value)} placeholder="Permission or use"/>
              </label>
              <select className="filter-sel" aria-label="Filter permissions by status" value={permStatus} onChange={e => setPermStatus(e.target.value)}>
                <option value="">All statuses</option>
                <option value="missing">Missing</option>
                <option value="granted">Working</option>
                <option value="unknown">Not checked</option>
              </select>
              <ExportDropdown header filename="graph-permissions.csv" scopeTotal={perms.length}
                rows={shownPerms.map(p => ({ Permission: p.permission, Optional: p.optional ? "Yes" : "No", Status: p.status, "Used for": p.features.join("; ") }))}/>
            </div>
          ) : undefined}>
          <p className="rec-intro">Worked out from the last collection and from what the dashboard could read. Vigil365 runs without the optional ones, but the features listed beside them stay empty. A failure can have another cause, so check Entra before changing anything.</p>
          {permsFailed ? <InlineError title="Couldn't load permissions" message="Try again in a moment." onRetry={loadStatus}/>
            : perms.length === 0 ? <EmptyState icon={<ShieldCheck size={28}/>} message="Run a collection to check the permissions."/>
            : shownPerms.length === 0 ? <EmptyState message="No permissions match these filters."/>
            : (
              <div className="tbl-wrap">
                <table className="data-tbl">
                  <thead><tr><th scope="col">Permission</th><th scope="col">Status</th><th scope="col">Used for</th></tr></thead>
                  <tbody>
                    {shownPerms.map(p => (
                      <tr key={p.permission}>
                        <td><span className="al-title">{p.permission}</span>{p.optional && <span className="card-note"> Optional</span>}</td>
                        <td>
                          {p.status === "granted" ? <Badge label="Working" tone="good" icon={<Check size={12}/>}/> :
                           p.status === "missing" ? <Badge label="Missing" tone="error" icon={<X size={12}/>}/> :
                           <Badge label="Not checked" tone="neutral" icon={<HelpCircle size={12}/>}/>}
                        </td>
                        <td>{p.features.join(", ")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
        </Card>
      )}
    </div>
  );
}
