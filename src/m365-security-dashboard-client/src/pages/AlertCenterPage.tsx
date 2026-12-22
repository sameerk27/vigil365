import React, { useState, useMemo, useEffect, useCallback } from "react";
import { X, Bell, Activity, CheckCircle, Search, ExternalLink, ArrowRight, AlertTriangle, Trash2 } from "lucide-react";
import { AlertPolicy, TriggeredAlert, NotificationSettings, NotificationLogEntry, Tone, AlertCoverageScorecard, AlertBaselineRule } from "../services/types";
import { acApi, recApi, wbApi, useAuth, crossNavigate, consumeNavTab, getSelectedTenantId, setSelectedTenantId, isMspMode } from "../services/api";
import { showToast, showInstallToast } from "../services/toast";
import { routingApi, queueApi, type TenantRouting } from "../services/tenants";
import { confirmAction } from "../services/confirm";
import { DetailModal, DetailField, Card, Badge, EmptyState, ExportDropdown, CopyButton, LoadingSkeleton, TriageSection, SeverityFilter, InlineError, StateMessage, SortTh, KpiTile, SevMark } from "../components/SharedComponents";
import { CollectionStatusBanner } from "../components/CollectionStatusBanner";
import { CollectionRunHistory } from "../components/CollectionRunHistory";
import { AlertMetricsTab } from "../components/AlertMetricsTab";
import { SuppressionRulesTab } from "../components/SuppressionRulesTab";
import { PolicyDryRun } from "../components/PolicyDryRun";
import { PolicyPackControls } from "../components/PolicyPackControls";
import { FilterPresets } from "../components/FilterPresets";
import { SegmentedTabs, Toggle } from "../components/ui";
import { BaselineTab } from "../components/BaselineTab";
import { SystemMetricsTab } from "../components/SystemMetricsTab";
import { relTime, fmtDate, sevTone, POLICY_CATEGORIES, policyCategoryLabel, severityRank, sevClass } from "../services/utils";
import { PurviewNotice, PurviewSchedule, usePurviewStatus } from "../components/PurviewAuditPanel";

/** Human-readable status labels — raw enums like "auto_resolved" never reach the UI. */
const STATUS_LABELS: Record<string, string> = {
  new: "New", acknowledged: "Acknowledged", snoozed: "Snoozed",
  auto_resolved: "Auto-resolved", resolved: "Resolved",
};
export const fmtStatus = (s: string) => STATUS_LABELS[s] ?? s.replace(/_/g, " ");

type AcTab = "alerts" | "policies" | "templates" | "baseline" | "notifications" | "metrics" | "suppression" | "runs";

// Each template must watch what its description says: a metric ComputeMetricsAsync
// counts, or an audit activity. There is no metric for insider risk or for email alone.
export const POLICY_TEMPLATES_CATALOG: (Pick<AlertPolicy, "name" | "threshold" | "severity" | "category"> &
  { desc: string; metric?: string; activityPattern?: string })[] = [
  { name: "Critical Alerts Monitor",   desc: "Triggers when any critical security alert is detected",              metric: "criticalAlertCount", threshold: 1, severity: "Critical" as const, category: "identity"   as const },
  { name: "MFA Coverage Drop",         desc: "Triggers when 5 or more users are missing MFA" ,                   metric: "mfaMissingCount",    threshold: 5, severity: "High"     as const, category: "identity"   as const },
  { name: "Risky User Detected",       desc: "Triggers immediately when any user is marked as risky",             metric: "riskyUsersCount",    threshold: 1, severity: "High"     as const, category: "identity"   as const },
  { name: "Device Compliance Breach",  desc: "Triggers when non-compliant devices are found",                     metric: "nonCompliantCount",  threshold: 1, severity: "Medium"   as const, category: "devices"    as const },
  { name: "High-Severity Surge",       desc: "Triggers when 3 or more high-severity alerts are open",             metric: "highAlertCount",     threshold: 3, severity: "High"     as const, category: "identity"   as const },
  { name: "Stale Device",             desc: "Triggers when devices haven't checked in for 30+ days",             metric: "staleDeviceCount",   threshold: 1, severity: "Medium"   as const, category: "devices"    as const },
  { name: "Failed Sign-in Surge",      desc: "Triggers when 10 or more failed sign-ins are open",                 metric: "failedSignInCount",  threshold: 10,severity: "High"     as const, category: "identity"   as const },
  { name: "Admin Role Change",         desc: "Triggers when someone is added to a directory role",                activityPattern: "Add member to role", threshold: 1, severity: "Medium" as const, category: "identity" as const },
];

// Delegates to the shared app-wide severity mapping (services/utils.sevTone).
function sevToneAC(s: string): Tone {
  return sevTone(s);
}

function statusTone(s: string): Tone {
  return s === "new" ? "error"
    : s === "acknowledged" ? "warning"
    : s === "snoozed" ? "neutral"
    : s === "auto_resolved" ? "info"
    : "good"; // resolved
}

function AlertEvidenceTimeline({ alert, noteVersion }: { alert: TriggeredAlert; noteVersion: number }) {
  const [notes, setNotes] = useState<import("../services/types").AlertNote[] | null>(null);
  const [notesFailed, setNotesFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    wbApi.listNotes("policy", alert.id).then(items => { if (!cancelled) { setNotes(items); setNotesFailed(false); } })
      .catch(() => { if (!cancelled) setNotesFailed(true); });
    return () => { cancelled = true; };
  }, [alert.id, noteVersion]);

  const events = useMemo(() => {
    const items: { at: string; label: string; detail: string; kind: "trigger" | "action" | "note" }[] = [
      { at: alert.triggeredAt, label: "Alert triggered", detail: `${alert.metricValue} observed; threshold ${alert.threshold}.`, kind: "trigger" },
    ];
    if (alert.acknowledgedAt) items.push({ at: alert.acknowledgedAt, label: "Alert acknowledged", detail: alert.acknowledgedBy ? `By ${alert.acknowledgedBy}.` : "", kind: "action" });
    if (alert.lastEvaluatedAt) items.push({ at: alert.lastEvaluatedAt, label: "Last evaluated", detail: `Current state: ${fmtStatus(alert.status)}.`, kind: "action" });
    if (alert.snoozedUntil) items.push({ at: alert.snoozedUntil, label: "Snooze active until", detail: alert.snoozedBy ? `Set by ${alert.snoozedBy}.` : "", kind: "action" });
    for (const note of notes ?? []) items.push({ at: note.createdAt, label: `Note by ${note.author}`, detail: note.text, kind: "note" });
    return items.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  }, [alert, notes]);

  return (
    <section className="alert-evidence-timeline" aria-label="Alert evidence timeline">
      <div className="dm-section-hdr">Evidence timeline</div>
      {notesFailed && <div className="evidence-event-detail">Notes could not be loaded. Close this alert and open it again to retry.</div>}
      {events.map((event, index) => (
        <div className="evidence-event" key={`${event.kind}-${event.at}-${index}`}>
          <span className={`evidence-dot evidence-${event.kind}`} aria-hidden="true"/>
          <div>
            <div className="evidence-event-meta"><strong>{event.label}</strong><span title={fmtDate(event.at)}>{relTime(event.at)}</span></div>
            {event.detail && <div className="evidence-event-detail">{event.detail}</div>}
          </div>
        </div>
      ))}
    </section>
  );
}

// Seeded rules store "high", ones saved here "High". A select matches exactly, so the
// form showed its first choice, Critical, for every seeded rule.
const sevTitle = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

type MetricOption = { value: string; label: string };
/** What AlertEvaluator.ComputeMetricsAsync counts. Its expiredLicenseCount is always 0, so it is not offered. */
const METRIC_OPTIONS: MetricOption[] = [
  { value: "alertCount", label: "Open alerts" },
  { value: "criticalAlertCount", label: "Open critical security alerts" },
  { value: "highAlertCount", label: "Open high-severity alerts" },
  { value: "riskyUsersCount", label: "Risky users" },
  { value: "mfaMissingCount", label: "Users missing MFA" },
  { value: "failedSignInCount", label: "Failed sign-ins" },
  { value: "nonCompliantCount", label: "Non-compliant devices" },
  { value: "staleDeviceCount", label: "Devices not checked in" },
  { value: "serviceIssueCount", label: "Active M365 service issues" },
];
/** What AlertEvaluator.GetTrendValue can compare with history. Anything else reads as 0 and never fires. */
const TREND_OPTIONS: MetricOption[] = [
  { value: "criticalAlertCount", label: "Critical alerts" },
  { value: "highAlertCount", label: "High-severity alerts" },
  { value: "riskyUsersCount", label: "Risky users" },
  { value: "nonCompliantDevicesCount", label: "Non-compliant devices" },
  { value: "complianceIssuesCount", label: "Compliance issues" },
  { value: "secureScorePct", label: "Secure Score percentage" },
];

function PolicyModal({ policy, clientOnly, onSave, onClose }: {
  policy: Partial<AlertPolicy> | null;
  /** MSP non-Admin: a new policy can only belong to the selected client. */
  clientOnly?: boolean;
  onSave: (p: AlertPolicy) => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState<Partial<AlertPolicy>>(() => {
    const initial = policy ?? { enabled: true, severity: "Medium", category: "identity", threshold: 1, triggerCount: 0, notifyEmail: "" };
    return clientOnly && !initial.id ? { ...initial, tenantId: getSelectedTenantId() } : initial;
  });
  const set = (k: keyof AlertPolicy, v: unknown) => setForm(f => ({ ...f, [k]: v }));

  // Whatever the rule already watches stays listed, so an edit never shows a blank
  // choice for it or swaps it for another.
  const withCurrent = (options: MetricOption[]) => !form.metric || options.some(o => o.value === form.metric)
    ? options : [...options, { value: form.metric, label: form.metric }];

  const kind = form.kind ?? "metric";

  // Shared by save and dry-run so the backtest measures exactly the policy that
  // would be saved — a preview of a different shape than the real thing is worse
  // than no preview.
  const buildDraft = (): AlertPolicy => {
    const threshold = Number(form.threshold ?? 1);
    const windowMinutes = Number(form.windowMinutes ?? 60);
    const baselineMultiplier = Number(form.baselineMultiplier ?? 3);
    const baselineDays = Number(form.baselineDays ?? 30);
    return {
      ...(form as AlertPolicy), // keeps what the form does not show, such as the re-notify delay
      id: form.id ?? crypto.randomUUID(),
      name: form.name?.trim() ?? "",
      enabled: form.enabled ?? true,
      category: form.category ?? "identity",
      kind,
      condition: kind === "activity"
        ? `Activity "${form.activityPattern?.trim() ?? ""}" ≥ ${threshold} in ${windowMinutes}m`
        : kind === "anomaly"
        ? `${form.metric} ≥ ${threshold} and ≥ ${baselineMultiplier}× ${baselineDays}d baseline`
        : `${METRIC_OPTIONS.find(o => o.value === form.metric)?.label ?? form.metric} ≥ ${threshold}`,
      metric: kind === "activity" ? "" : (form.metric ?? "criticalAlertCount"),
      activityPattern: kind === "activity" ? (form.activityPattern?.trim() ?? "") : null,
      windowMinutes,
      baselineMultiplier,
      baselineDays,
      threshold,
      severity: sevTitle(form.severity ?? "Medium") as AlertPolicy["severity"],
      notifyEmail: form.notifyEmail ?? "",
      tenantId: form.tenantId ?? null,
      createdAt: form.createdAt ?? new Date().toISOString(),
      lastTriggered: form.lastTriggered,
      triggerCount: form.triggerCount ?? 0,
    };
  };

  const handleSave = () => {
    if (!form.name?.trim()) { showToast("Rule name is required", "error"); return; }
    if (kind === "activity" && !form.activityPattern?.trim()) { showToast("Activity pattern is required for activity policies", "error"); return; }
    if (kind !== "activity" && !form.metric) { showToast("Choose a metric to watch", "error"); return; }
    onSave(buildDraft());
  };

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose]);

  return (
    <div className="detail-modal-backdrop" onClick={onClose}>
      <div className="detail-modal policy-modal" onClick={e => e.stopPropagation()}
        role="dialog" aria-modal="true" aria-label={form.id ? "Edit rule" : "New rule"}>
        <div className="detail-modal-hdr">
          <div className="dm-title">{form.id ? "Edit rule" : "New rule"}</div>
          {!form.id && getSelectedTenantId() && (
            <label className="toggle-label" title={clientOnly
              ? "Only an Admin can create install-wide policies, so this one belongs to the selected client."
              : "Only the currently selected client evaluates this policy. Leave off for an install-wide default every client inherits."}>
              <input type="checkbox" checked={!!form.tenantId} disabled={clientOnly} onChange={e => set("tenantId", e.target.checked ? getSelectedTenantId() : null)} /> This client only
            </label>
          )}
          <button className="modal-close" onClick={onClose} aria-label="Close"><X size={16}/></button>
        </div>
        <div className="detail-modal-body">
          <div className="policy-field">
            <label className="policy-label">Rule name</label>
            <input aria-label="Rule name" className="policy-input" value={form.name ?? ""} onChange={e => set("name", e.target.value)} placeholder="e.g. Critical Alert Monitor"/>
          </div>
          <div className="policy-field">
            <label className="policy-label">Category</label>
            <select aria-label="Category" className="policy-input" value={form.category ?? "identity"} onChange={e => set("category", e.target.value)}>
              {POLICY_CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </div>
          <div className="policy-field">
            <label className="policy-label">Rule type</label>
            <select aria-label="Rule type" className="policy-input" value={kind} onChange={e => set("kind", e.target.value)}>
              <option value="metric">Metric threshold — fire when a count crosses a limit</option>
              <option value="activity">Tenant activity — fire when something happens (audit event)</option>
              <option value="anomaly">Anomaly — fire when a trend spikes above baseline</option>
            </select>
          </div>
          {kind === "activity" ? (
            <>
              <div className="policy-field">
                <label className="policy-label">Activity to Match (* = wildcard, e.g. "*conditional access policy")</label>
                <input aria-label="Activity to match (* = wildcard)" className="policy-input" value={form.activityPattern ?? ""} onChange={e => set("activityPattern", e.target.value)}
                  placeholder='e.g. "Add member to role" or "Consent to application"'/>
              </div>
              <div className="policy-field">
                <label className="policy-label">Time Window (minutes)</label>
                <input aria-label="Time Window (minutes)" type="number" className="policy-input" min={1} value={form.windowMinutes ?? 60} onChange={e => set("windowMinutes", Number(e.target.value))}/>
              </div>
              <div className="policy-field">
                <label className="policy-label">Threshold (fire when &ge; this many matching events in the window)</label>
                <input aria-label="Threshold (fire when ≥ this many matching events in the window)" type="number" className="policy-input" min={1} value={form.threshold ?? 1} onChange={e => set("threshold", Number(e.target.value))}/>
              </div>
            </>
          ) : kind === "anomaly" ? (
            <>
              <div className="policy-field">
                <label className="policy-label">Trend Metric to Watch</label>
                <select aria-label="Trend Metric to Watch" className="policy-input" value={form.metric ?? ""} onChange={e => set("metric", e.target.value)}>
                  <option value="">Select metric…</option>
                  {withCurrent(TREND_OPTIONS).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
              <div className="policy-field">
                <label className="policy-label">Absolute Floor (latest value must be ≥ this)</label>
                <input aria-label="Absolute Floor (latest value must be ≥ this)" type="number" className="policy-input" min={1} value={form.threshold ?? 1} onChange={e => set("threshold", Number(e.target.value))}/>
              </div>
              <div className="policy-field">
                <label className="policy-label">Baseline Multiplier</label>
                <input aria-label="Baseline Multiplier" type="number" className="policy-input" min={1} step={0.5} value={form.baselineMultiplier ?? 3} onChange={e => set("baselineMultiplier", Number(e.target.value))}/>
              </div>
              <div className="policy-field">
                <label className="policy-label">Baseline Lookback (days, excluding last 24h)</label>
                <input aria-label="Baseline Lookback (days, excluding last 24h)" type="number" className="policy-input" min={1} value={form.baselineDays ?? 30} onChange={e => set("baselineDays", Number(e.target.value))}/>
              </div>
            </>
          ) : (
            <>
              <div className="policy-field">
                <label className="policy-label">Metric to Watch</label>
                <select aria-label="Metric to Watch" className="policy-input" value={form.metric ?? ""} onChange={e => set("metric", e.target.value)}>
                  <option value="">Select metric…</option>
                  {withCurrent(METRIC_OPTIONS).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
              <div className="policy-field">
                <label className="policy-label">Threshold (trigger when metric &ge; this value)</label>
                <input aria-label="Threshold (trigger when metric ≥ this value)" type="number" className="policy-input" min={1} value={form.threshold ?? 1} onChange={e => set("threshold", Number(e.target.value))}/>
              </div>
            </>
          )}
          <div className="policy-field">
            <label className="policy-label">Severity</label>
            <select aria-label="Severity" className="policy-input" value={sevTitle(form.severity ?? "Medium")} onChange={e => set("severity", e.target.value)}>
              <option value="Critical">Critical</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>
          </div>
          <div className="policy-field">
            <label className="policy-label">Notify Email (overrides global SMTP recipient for this policy)</label>
            <input aria-label="Notify Email (overrides global SMTP recipient for this policy)" className="policy-input" type="email" value={form.notifyEmail ?? ""} onChange={e => set("notifyEmail", e.target.value)} placeholder="admin@contoso.com"/>
          </div>
        </div>
        <PolicyDryRun buildDraft={buildDraft}/>
        <div className="detail-modal-footer">
          <button className="dm-close-btn" onClick={onClose}>Cancel</button>
          <button className="btn-run" data-inline-style="inline-0e2d4430ae" onClick={handleSave}>Save rule</button>
        </div>
      </div>
    </div>
  );
}

function NotificationSettingsTab() {
  // Server-side the channels (and their test) are Admin-only and the delivery
  // history Analyst-only, so a lower role is told so rather than shown a 403 as
  // an empty "nothing configured" form.
  const { isAdmin, canMutate } = useAuth();
  const [cfg, setCfg] = useState<NotificationSettings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [log, setLog] = useState<NotificationLogEntry[] | null>(null);
  const [logError, setLogError] = useState<string | null>(null);
  const [health, setHealth] = useState<import("../services/types").NotificationHealth | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  // No defaults on failure: the form only ever shows (and saves over) settings
  // that actually loaded.
  const loadSettings = useCallback(async () => {
    if (!isAdmin) return;
    setLoadError(null);
    try { setCfg(await acApi.getSettings()); }
    catch (e) { setCfg(null); setLoadError(e instanceof Error ? e.message : "Request failed"); }
  }, [isAdmin]);
  const loadHistory = useCallback(async () => {
    if (!canMutate) return;
    setLogError(null);
    acApi.getHealth().then(setHealth);
    try { setLog(await acApi.getLog()); }
    catch (e) { setLogError(e instanceof Error ? e.message : "Request failed"); }
  }, [canMutate]);
  useEffect(() => { loadSettings(); loadHistory(); }, [loadSettings, loadHistory]);

  const set = <K extends keyof NotificationSettings>(k: K, v: NotificationSettings[K]) => setCfg(c => c ? { ...c, [k]: v } : c);

  const save = async () => {
    if (!cfg) return;
    setSaving(true);
    const ok = await acApi.saveSettings(cfg);
    setSaving(false);
    showInstallToast(ok ? "Notification settings saved" : "Failed to save", ok ? "success" : "error");
    if (ok) loadSettings();
  };

  const test = async () => {
    setTesting(true);
    const res = await acApi.testNotifications();
    setTesting(false);
    if (res.results?.length) {
      const summary = res.results.map(r => `${r.channel}: ${r.success ? "✓" : "✗"}`).join("  ");
      showInstallToast(`Test sent — ${summary}`, res.ok ? "success" : "error");
    } else {
      showInstallToast(res.message ?? "No channels enabled to test", "error");
    }
    loadHistory(); // not the settings: that would discard unsaved edits
  };

  const digestChip = (key: "teamsDigest"|"emailDigest"|"webhookDigest") => (
    <label className="toggle-label" data-inline-style="inline-94b6caffd5" title="Batch this channel's alerts into a single rollup instead of sending each one instantly.">
      <input type="checkbox" checked={!!cfg?.[key]} onChange={e=>set(key, e.target.checked)}/> Rollup digest
    </label>
  );

  return (
    <>
      {health?.anyFailing && (
        <div className="err-banner" role="alert" data-inline-style="inline-c804002a41">
          <AlertTriangle size={15} data-inline-style="inline-d0bf3b1007"/>
          Notification delivery is failing on: {health.channels.filter(c=>c.consecutiveFailures>=health.threshold).map(c=>`${c.channel} (${c.consecutiveFailures}×)`).join(", ")}. Check the endpoint URL/credentials below.
        </div>
      )}
      {!isAdmin ? (
        <Card title="Notification Channels">
          <StateMessage type="permission" title="Managed by an Admin"
            message={canMutate
              ? "Only an Admin can view or change the install-wide channels (Teams, webhook, email) and delivery rules. Delivery history is below."
              : "Only an Admin can view or change the notification channels, and the delivery history needs the Analyst role."}/>
        </Card>
      ) : loadError ? (
        <Card title="Notification Channels">
          <InlineError title="Couldn't load notification settings" onRetry={loadSettings}
            message={`${loadError}. Nothing is shown, and nothing can be saved, until the saved settings load.`}/>
        </Card>
      ) : !cfg ? (
        <Card title="Notification Channels"><LoadingSkeleton type="table"/></Card>
      ) : (
      <>
      <div className="two-col">
        <Card title="Microsoft Teams / Slack" badge={<label className="toggle-label"><input type="checkbox" checked={cfg.teamsEnabled} onChange={e=>set("teamsEnabled", e.target.checked)}/> Enabled</label>}>
          <div className="policy-field">
            <span className="policy-label">Incoming Webhook URL</span>
            <input aria-label="Incoming Webhook URL" className="policy-input" placeholder="https://outlook.office.com/webhook/…" value={cfg.teamsWebhookUrl ?? ""} onChange={e=>set("teamsWebhookUrl", e.target.value)}/>
          </div>
          <div data-inline-style="inline-5313025c2e">{digestChip("teamsDigest")}</div>
          <p className="hdr-sub">Paste a Teams channel "Incoming Webhook" connector URL (or a Slack incoming webhook). A formatted alert card is posted on each trigger.</p>
        </Card>

        <Card title="Generic Webhook / SIEM" badge={<label className="toggle-label"><input type="checkbox" checked={cfg.webhookEnabled} onChange={e=>set("webhookEnabled", e.target.checked)}/> Enabled</label>}>
          <div className="policy-field">
            <span className="policy-label">Endpoint URL</span>
            <input aria-label="Endpoint URL" className="policy-input" placeholder="https://…  (Sentinel, Splunk HEC, Power Automate)" value={cfg.webhookUrl ?? ""} onChange={e=>set("webhookUrl", e.target.value)}/>
          </div>
          <div data-inline-style="inline-5313025c2e">{digestChip("webhookDigest")}</div>
          <p className="hdr-sub">Each alert is POSTed as JSON. Use for SIEM ingestion or custom automation.</p>
        </Card>
      </div>

      <Card title="Email (SMTP)" badge={<div data-inline-style="inline-2b63254f19">{digestChip("emailDigest")}<label className="toggle-label"><input type="checkbox" checked={cfg.emailEnabled} onChange={e=>set("emailEnabled", e.target.checked)}/> Enabled</label></div>}>
        <div className="settings-grid">
          <div className="policy-field"><span className="policy-label">SMTP Host</span><input aria-label="SMTP Host" className="policy-input" placeholder="smtp.office365.com" value={cfg.smtpHost ?? ""} onChange={e=>set("smtpHost", e.target.value)}/></div>
          <div className="policy-field"><span className="policy-label">Port</span><input aria-label="Port" className="policy-input" type="number" value={cfg.smtpPort} onChange={e=>set("smtpPort", Number(e.target.value))}/></div>
          <div className="policy-field"><span className="policy-label">Use SSL/TLS</span><label className="toggle-label" data-inline-style="inline-5313025c2e"><input type="checkbox" checked={cfg.smtpUseSsl} onChange={e=>set("smtpUseSsl", e.target.checked)}/> Enabled</label></div>
          <div className="policy-field"><span className="policy-label">Username</span><input aria-label="Username" className="policy-input" value={cfg.smtpUsername ?? ""} onChange={e=>set("smtpUsername", e.target.value)}/></div>
          <div className="policy-field"><span className="policy-label">Password</span><input aria-label="Password" className="policy-input" type="password" placeholder={cfg.hasSmtpPassword ? "•••••• (unchanged)" : ""} value={cfg.smtpPassword ?? ""} onChange={e=>set("smtpPassword", e.target.value)}/></div>
          <div className="policy-field"><span className="policy-label">From Address</span><input aria-label="From Address" className="policy-input" placeholder="vigil365@yourdomain.com" value={cfg.fromAddress ?? ""} onChange={e=>set("fromAddress", e.target.value)}/></div>
          <div className="policy-field"><span className="policy-label">Default Recipient</span><input aria-label="Default Recipient" className="policy-input" placeholder="secops@yourdomain.com" value={cfg.defaultRecipient ?? ""} onChange={e=>set("defaultRecipient", e.target.value)}/></div>
        </div>
      </Card>

      <Card title="Delivery Rules" action={<div data-inline-style="inline-a9c77021d6">
        <button className="btn-export" onClick={test} disabled={testing}>{testing ? "Testing…" : "Send test"}</button>
        <button className="btn-run" data-inline-style="inline-0e2d4430ae" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save settings"}</button>
      </div>}>
        <div className="settings-grid">
          <div className="policy-field">
            <span className="policy-label">Minimum severity to notify</span>
            <select aria-label="Minimum severity to notify" className="policy-input" value={cfg.minSeverity} onChange={e=>set("minSeverity", e.target.value)}>
              <option value="low">Low and above</option>
              <option value="medium">Medium and above</option>
              <option value="high">High and above</option>
              <option value="critical">Critical only</option>
            </select>
          </div>
          <div className="policy-field">
            <span className="policy-label">Digest Frequency</span>
            <select aria-label="Digest Frequency" className="policy-input" value={cfg.digestFrequency ?? "daily"} onChange={e=>set("digestFrequency", e.target.value)}>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly (Monday)</option>
            </select>
          </div>
          <div className="policy-field">
            <span className="policy-label">Digest send hour (UTC)</span>
            <input aria-label="Digest send hour (UTC)" className="policy-input" type="number" min={0} max={23} value={cfg.digestHourUtc ?? 8} onChange={e=>set("digestHourUtc", Number(e.target.value))}/>
          </div>
          <div className="policy-field">
            <span className="policy-label">Alert after N consecutive channel failures</span>
            <input aria-label="Alert after N consecutive channel failures" className="policy-input" type="number" min={1} value={cfg.failureAlertThreshold ?? 3} onChange={e=>set("failureAlertThreshold", Number(e.target.value))}/>
          </div>
          <div className="policy-field">
            <span className="policy-label">MSP digest (one email a day, every client, worst first)</span>
            <label className="toggle-label"><input type="checkbox" checked={!!cfg.mspDigestEnabled} onChange={e=>set("mspDigestEnabled", e.target.checked)}/> Enabled — sent to the default recipient when two or more clients are active</label>
          </div>
          <div className="policy-field">
            <span className="policy-label">MSP digest hour (UTC)</span>
            <input aria-label="MSP digest hour (UTC)" className="policy-input" type="number" min={0} max={23} value={cfg.mspDigestHourUtc ?? 7} onChange={e=>set("mspDigestHourUtc", Number(e.target.value))}/>
          </div>
        </div>
        <p className="hdr-sub">Digest channels batch their alerts into one rollup message. If a channel fails to deliver this many times in a row, Vigil365 raises a high-severity delivery-failure alert on the still-working channels.</p>
      </Card>
      </>
      )}

      {/* Routing is Analyst-readable server-side, like the history below. */}
      {getSelectedTenantId() && (canMutate ? <ClientRoutingCard /> : (
        <Card title="This client's routing">
          <StateMessage type="permission" title="Analyst role needed" message="Where this client's alerts go is visible to Analysts and Admins."/>
        </Card>
      ))}

      {canMutate && (
      <Card title="Notification History" badge={log ? <Badge label={`${log.length} sent`} tone="neutral"/> : undefined}>
        {logError ? (
          <InlineError title="Couldn't load notification history" message={logError} onRetry={loadHistory}/>
        ) : !log ? (
          <LoadingSkeleton type="table"/>
        ) : log.length === 0 ? (
          <EmptyState icon={<Bell size={28}/>} message="No notifications sent yet. They appear here once an alert fires with a channel enabled."/>
        ) : (
          <div className="tbl-wrap">
            <table className="data-tbl">
              <thead><tr><th scope="col">Status</th><th scope="col">Channel</th><th scope="col">Rule</th><th scope="col">Target</th><th scope="col">Sent</th><th scope="col">Detail</th></tr></thead>
              <tbody>
                {log.map(l => (
                  <tr key={l.id}>
                    <td><Badge label={l.success ? "Sent" : "Failed"} tone={l.success ? "good" : "error"}/></td>
                    <td data-inline-style="inline-b7b96646ae">{l.channel}</td>
                    <td className="trunc" title={l.policyName}>{l.policyName}</td>
                    <td className="trunc" title={l.target}>{l.target}</td>
                    <td>{relTime(l.sentAt)}</td>
                    <td className="trunc" title={l.error}>{l.error ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      )}
    </>
  );
}


export function AlertCenterPage({ policies, triggeredAlerts, onChanged, deepLinkAlertId, onDeepLinkConsumed }: {
  policies: AlertPolicy[];
  triggeredAlerts: TriggeredAlert[];
  onChanged: () => void | Promise<void>;
  deepLinkAlertId?: string | null;
  onDeepLinkConsumed?: () => void;
}) {
  const { canMutate, isAdmin } = useAuth();
  // Install-wide policies apply to every client, so in MSP mode only an Admin
  // may change them (the server enforces it); a client's own policy needs Analyst.
  const mspAnalyst = isMspMode() && !isAdmin;
  const canEditPolicy = (p: AlertPolicy) => canMutate && !(mspAnalyst && !p.tenantId);

  // The product is alert-first: land an analyst in the open, worst-first queue.
  // A cross-navigation may request a specific tab (e.g. "show me the collection
  // runs"); honour it on mount instead of dropping them on the default.
  const purview = usePurviewStatus();
  const [tab, setTab] = useState<AcTab>(() => (consumeNavTab("alertcenter") as AcTab) ?? "policies");

  // Later cross-navigations arrive while this page is already mounted.
  useEffect(() => {
    const listener = (e: Event) => {
      const target = (e as CustomEvent<{ page: string; tab?: string }>).detail;
      if (target?.page === "alertcenter" && target.tab) {
        consumeNavTab("alertcenter");
        setTab(target.tab as AcTab);
      }
    };
    window.addEventListener("nav-seed-update", listener);
    return () => window.removeEventListener("nav-seed-update", listener);
  }, []);
  const [search, setSearch] = useState("");
  const [sevFilter, setSevFilter] = useState("");
  const [catFilter, setCatFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("new");
  const [dateFilter, setDateFilter] = useState<string>("");
  const [assignedFilter, setAssignedFilter] = useState("");
  const [ageFilter, setAgeFilter] = useState("");
  const [editPolicy, setEditPolicy] = useState<Partial<AlertPolicy> | null>(null);
  // MSP: per-client overrides of install-wide policies, keyed by policy id.
  const clientSelected = !!getSelectedTenantId();
  const [overrides, setOverrides] = useState<Record<string, { enabled: boolean | null; threshold: number | null }>>({});
  const loadOverrides = useCallback(async () => {
    if (!clientSelected) return;
    const rows = await acApi.getTenantOverrides();
    setOverrides(Object.fromEntries(rows.map(o => [o.policyId, { enabled: o.enabled, threshold: o.threshold }])));
  }, [clientSelected]);
  useEffect(() => { loadOverrides(); }, [loadOverrides]);
  const [showModal, setShowModal] = useState(false);
  const [selectedTriggered, setSelectedTriggered] = useState<TriggeredAlert | null>(null);
  const [noteVersion, setNoteVersion] = useState(0);

  // Notification permalink (#/alertcenter?alert={guid}): open that alert's
  // detail directly once the data is available.
  useEffect(() => {
    if (!deepLinkAlertId) return;
    const id = deepLinkAlertId.toLowerCase();
    const target = triggeredAlerts.find(a => a.id.toLowerCase() === id);
    if (target) {
      setTab("alerts");
      setSelectedTriggered(target);
      onDeepLinkConsumed?.();
      return;
    }
    const gone = () => {
      // The link came from a Teams card or email and the alert is not in the
      // loaded set — usually resolved since, or aged out. Silently swallowing it
      // left the user staring at the queue wondering if the link was broken.
      // No client name: the alert is not open in the selected one, or any other.
      setTab("alerts");
      showToast(
        "That alert is no longer in the active queue — it may have been resolved or aged out. Showing all alerts instead.",
        "info", undefined, { client: null });
      onDeepLinkConsumed?.();
    };
    if (!isMspMode()) {
      if (triggeredAlerts.length > 0) gone();
      return;
    }
    // MSP: notification links carry no client, so the alert may belong to a
    // client other than the selected one (which may have no alerts at all).
    // The cross-client queue knows: switch to that client and reopen the link.
    let cancelled = false;
    queueApi.list().then(r => {
      if (cancelled) return;
      const elsewhere = r.ok ? r.value.items.find(i => i.id.toLowerCase() === id && i.tenantId !== getSelectedTenantId()) : undefined;
      if (elsewhere) {
        onDeepLinkConsumed?.();
        setSelectedTenantId(elsewhere.tenantId);
        window.location.hash = `#/alertcenter?alert=${elsewhere.id}`;
        window.location.reload();
      } else if (triggeredAlerts.length > 0) gone();
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deepLinkAlertId, triggeredAlerts]);

  const refresh = () => { onChanged(); };

  // The Dashboard tab's KPI tiles, 7-day bar chart and category donut were
  // removed in the redesign — the Overview page already carries those. Their
  // derived values (enabledCount, last7, catCounts, …) went with them.
  const assignees = useMemo(() => [...new Set(triggeredAlerts.map(a => a.assignedTo).filter((email): email is string => !!email))].sort(), [triggeredAlerts]);

  // ── Active alerts: filter → sort → paginate ──────────────────────────────
  const [sortBy, setSortBy] = useState<"severity" | "policyName" | "triggeredAt" | "status" | "assignedTo">("severity");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [pageNum, setPageNum] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const PAGE_SIZE = 25;

  const toggleSort = (col: typeof sortBy) => {
    if (sortBy === col) setSortDir(d => d === "asc" ? "desc" : "asc");
    else { setSortBy(col); setSortDir(col === "triggeredAt" ? "desc" : "asc"); }
    setPageNum(1);
  };

  const sortLabel: Record<typeof sortBy, string> = {
    severity: "severity",
    policyName: "policy name",
    triggeredAt: "triggered time",
    status: "status",
    assignedTo: "assignee",
  };
  const sortAnnouncement = `Active alerts sorted by ${sortLabel[sortBy]}, ${sortDir === "asc" ? "ascending" : "descending"}`;

  const filteredTA = useMemo(() => {
    let items = triggeredAlerts;
    if (search) { const q = search.toLowerCase(); items = items.filter(a => a.policyName.toLowerCase().includes(q) || a.condition.toLowerCase().includes(q)); }
    if (sevFilter) items = items.filter(a => a.severity === sevFilter);
    if (catFilter) items = items.filter(a => a.category === catFilter);
    if (statusFilter) items = items.filter(a => a.status === statusFilter);
    if (dateFilter) items = items.filter(a => a.triggeredAt.startsWith(dateFilter));
    if (assignedFilter) items = items.filter(a => a.assignedTo === assignedFilter);
    if (ageFilter) {
      const now = Date.now();
      items = items.filter(a => {
        const ageHours = (now - new Date(a.triggeredAt).getTime()) / 3_600_000;
        return ageFilter === "under4" ? ageHours < 4
          : ageFilter === "4to24" ? ageHours >= 4 && ageHours < 24
          : ageFilter === "over24" ? ageHours >= 24
          : ageFilter === "overdue" ? a.status === "new" && ageHours >= 24
          : true;
      });
    }
    const statusRank: Record<string, number> = { new: 0, acknowledged: 1, snoozed: 2, auto_resolved: 3, resolved: 4 };
    const dir = sortDir === "asc" ? 1 : -1;
    return [...items].sort((a, b) => {
      switch (sortBy) {
        case "severity":   return (severityRank(a.severity) - severityRank(b.severity)) * dir;
        case "policyName": return a.policyName.localeCompare(b.policyName) * dir;
        case "status":     return ((statusRank[a.status] ?? 5) - (statusRank[b.status] ?? 5)) * dir;
        case "assignedTo": return (a.assignedTo ?? "￿").localeCompare(b.assignedTo ?? "￿") * dir;
        default:           return (new Date(a.triggeredAt).getTime() - new Date(b.triggeredAt).getTime()) * dir;
      }
    });
  }, [triggeredAlerts, search, sevFilter, catFilter, statusFilter, dateFilter, assignedFilter, ageFilter, sortBy, sortDir]);

  const pageCount = Math.max(1, Math.ceil(filteredTA.length / PAGE_SIZE));
  const safePage = Math.min(pageNum, pageCount);
  const pagedTA = useMemo(() => filteredTA.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE), [filteredTA, safePage]);

  /** SLA age: how long an alert has waited. Overdue = still "new" after 24h. */
  const slaAge = (a: TriggeredAlert) => {
    const ms = Date.now() - new Date(a.triggeredAt).getTime();
    const h = Math.floor(ms / 3600000);
    const label = h < 1 ? `${Math.max(1, Math.floor(ms / 60000))}m` : h < 48 ? `${h}h` : `${Math.floor(h / 24)}d`;
    return { label, overdue: a.status === "new" && h >= 24 };
  };

  const toggleSelect = (id: string) => setSelected(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const pageAllSelected = pagedTA.length > 0 && pagedTA.every(a => selected.has(a.id));
  const togglePageAll = () => setSelected(prev => {
    const next = new Set(prev);
    if (pageAllSelected) pagedTA.forEach(a => next.delete(a.id));
    else pagedTA.forEach(a => next.add(a.id));
    return next;
  });

  const [bulkBusy, setBulkBusy] = useState(false);
  const bulkAction = async (action: "acknowledge" | "resolve") => {
    setBulkBusy(true);
    try {
      const targets = filteredTA.filter(a => selected.has(a.id) && a.status !== "resolved" && a.status !== "auto_resolved");
      let ok = 0;
      // Resolved meanwhile (another analyst, or automatically): the server
      // answers 409. Those are closed, not failed — never "still open".
      let alreadyResolved = 0;
      // Keyed by id, not policyName — several alerts can share a policy name.
      const failedIds = new Set<string>();
      const failed: string[] = [];
      for (const a of targets) {
        const r = action === "acknowledge" ? await acApi.acknowledge(a.id) : await acApi.resolve(a.id);
        if (r.ok) ok++;
        else if (r.alreadyResolved) alreadyResolved++;
        else { failedIds.add(a.id); failed.push(a.policyName); }
      }

      // Counting only successes meant "Acknowledged 7 alerts" after 3 silently
      // failed — the analyst believes the queue is clear when it is not.
      const verb = action === "acknowledge" ? "Acknowledged" : "Resolved";
      const counted = ok + alreadyResolved === targets.length ? `${ok} alert${ok !== 1 ? "s" : ""}` : `${ok} of ${targets.length}`;
      const resolvedNote = alreadyResolved > 0
        ? ` ${alreadyResolved} ${alreadyResolved === 1 ? "was" : "were"} already resolved.` : "";
      if (failed.length === 0) {
        showToast(`${verb} ${counted}${resolvedNote ? `.${resolvedNote}` : ""}`, alreadyResolved > 0 ? "info" : "success");
      } else {
        const names = failed.slice(0, 3).join(", ");
        const more = failed.length > 3 ? ` and ${failed.length - 3} more` : "";
        showToast(
          `${verb} ${counted}.${resolvedNote} Failed: ${names}${more}. Those alerts are still open.`,
          "error");
      }

      // Keep failed alerts selected so the analyst can retry without re-finding
      // them; clear only what actually succeeded.
      setSelected(failedIds);
      await onChanged();
    } finally { setBulkBusy(false); }
  };

  const undoTo = async (id: string) => {
    if (await acApi.reopen(id)) { showToast("Alert reopened"); await onChanged(); }
    else showToast("Could not reopen alert", "error");
  };

  // A refusal is said, and the list refreshed either way: an alert resolved
  // meanwhile (409) must stop offering Acknowledge/Resolve.
  const acknowledge = async (id: string) => {
    const r = await acApi.acknowledge(id);
    if (r.ok) showToast("Alert acknowledged", "success", { label: "Undo", onAction: () => undoTo(id) });
    else showToast(r.error ?? "Could not acknowledge the alert", r.alreadyResolved ? "info" : "error");
    await onChanged();
  };

  const resolve = async (id: string) => {
    const r = await acApi.resolve(id);
    if (r.ok) showToast("Alert resolved", "success", { label: "Undo", onAction: () => undoTo(id) });
    else showToast(r.error ?? "Could not resolve the alert", r.alreadyResolved ? "info" : "error");
    await onChanged();
  };

  const snooze = async (id: string, durationHours: 4 | 24 | 168) => {
    if (await acApi.snooze(id, durationHours)) { showToast(`Snoozed for ${durationHours}h`); await onChanged(); }
    else showToast("Could not snooze the alert", "error");
  };

  const unsnooze = async (id: string) => {
    if (await acApi.unsnooze(id)) { showToast("Snooze cleared"); await onChanged(); }
    else showToast("Could not clear the snooze", "error");
  };

  const handleSavePolicy = async (p: AlertPolicy) => {
    const exists = policies.some(x => x.id === p.id);
    // MSP: a policy drafted as "this client only" is created in the selected tenant's scope.
    const res = exists ? await acApi.updatePolicy(p) : await acApi.createPolicy(p, p.tenantId ? "tenant" : "default");
    // A refused save keeps the form open: closing it threw the edits away.
    if (!res.ok) { showToast(res.error ?? "Could not save the rule", "error"); return; }
    setShowModal(false);
    showToast("Rule saved");
    await onChanged();
  };

  const handleDeletePolicy = async (id: string) => {
    const policy = policies.find(p => p.id === id);
    const ok = await confirmAction({
      title: "Delete alert policy?",
      message: policy
        ? `"${policy.name}" will stop evaluating and no new alerts will be raised for it. Alerts it already triggered are kept.`
        : "This policy will stop evaluating. Alerts it already triggered are kept.",
      confirmLabel: "Delete policy",
      danger: true,
    });
    if (!ok) return;
    const res = await acApi.deletePolicy(id);
    if (res.ok) { showToast("Rule deleted"); await onChanged(); }
    else showToast(res.error ?? "Failed to delete policy", "error");
  };

  const togglePolicy = async (id: string) => {
    const p = policies.find(x => x.id === id);
    if (!p) return;
    const res = await acApi.updatePolicy({ ...p, enabled: !p.enabled });
    if (res.ok) await onChanged();
    else showToast(res.error ?? `Failed to ${p.enabled ? "disable" : "enable"} policy`, "error");
  };

  const useTemplate = (t: typeof POLICY_TEMPLATES_CATALOG[0]) => {
    setEditPolicy({
      name: t.name,
      category: t.category,
      kind: t.activityPattern ? "activity" : "metric",
      metric: t.metric ?? "",
      activityPattern: t.activityPattern,
      threshold: t.threshold,
      severity: t.severity,
      condition: t.desc,
      enabled: true,
      notifyEmail: "",
      triggerCount: 0,
    });
    setShowModal(true);
    setTab("policies");
  };

  return (
    <div className="page">
      {showModal && (
        <PolicyModal
          policy={editPolicy}
          clientOnly={mspAnalyst}
          onSave={handleSavePolicy}
          onClose={() => { setShowModal(false); setEditPolicy(null); }}
        />
      )}
      {selectedTriggered && (
        <DetailModal title={selectedTriggered.policyName} onClose={() => setSelectedTriggered(null)}>
              <DetailField label="Rule ID" value={selectedTriggered.policyId} copy/>
              <DetailField label="Severity" value={selectedTriggered.severity.charAt(0).toUpperCase() + selectedTriggered.severity.slice(1)}/>
              <DetailField label="Category" value={policyCategoryLabel(selectedTriggered.category)}/>
              <DetailField label="Condition" value={selectedTriggered.condition}/>
              <DetailField label="Metric Value" value={String(selectedTriggered.metricValue)}/>
              <DetailField label="Threshold" value={String(selectedTriggered.threshold)}/>
              <DetailField label="Status" value={selectedTriggered.status.replace(/_/g, " ").replace(/^./, c => c.toUpperCase())}/>
              <DetailField label="Triggered" value={`${relTime(selectedTriggered.triggeredAt)} (${fmtDate(selectedTriggered.triggeredAt)})`} title={fmtDate(selectedTriggered.triggeredAt)}/>
              {selectedTriggered.acknowledgedAt && <DetailField label="Acknowledged" value={`${relTime(selectedTriggered.acknowledgedAt)} (${fmtDate(selectedTriggered.acknowledgedAt)})`} title={fmtDate(selectedTriggered.acknowledgedAt)}/>}
              {selectedTriggered.snoozedUntil && <DetailField label="Snoozed until" value={`${relTime(selectedTriggered.snoozedUntil)} (${fmtDate(selectedTriggered.snoozedUntil)})`} title={fmtDate(selectedTriggered.snoozedUntil)}/>}
               {selectedTriggered.lastEvaluatedAt && <DetailField label="Last evaluated" value={`${relTime(selectedTriggered.lastEvaluatedAt)} (${fmtDate(selectedTriggered.lastEvaluatedAt)})`} title={fmtDate(selectedTriggered.lastEvaluatedAt)}/>}
               <AlertEvidenceTimeline alert={selectedTriggered} noteVersion={noteVersion}/>
               {/* Triage is the primary action — it comes before the entity list,
                   never below it (a long entity list buried it off-screen). */}
               <TriageSection kind="policy" targetId={selectedTriggered.id} assignedTo={selectedTriggered.assignedTo} showNotes={false} onNoteAdded={() => setNoteVersion(v => v + 1)} onSaved={() => { onChanged(); }}/>
              {selectedTriggered.affectedEntities && (() => {
                try {
                  const parsed = JSON.parse(selectedTriggered.affectedEntities) as {
                    id: number;
                    userPrincipalName?: string;
                    deviceName?: string;
                    title?: string;
                    portalUrl?: string;
                    detectedAt?: string;
                    externalId?: string;
                  }[];
                  // Only rows that actually identify something are worth a table
                  // row; metric-count matches with no entity detail are noise.
                  const meaningful = (parsed ?? []).filter(e => e.userPrincipalName || e.deviceName || (e.title && e.title !== "System"));
                  const MAX_SHOWN = 6;
                  const entities = meaningful.slice(0, MAX_SHOWN);
                  if ((parsed?.length ?? 0) > 0 && meaningful.length === 0) {
                    return (
                      <div data-inline-style="inline-d04f4ababb">
                        {parsed.length} matching record{parsed.length !== 1 ? "s" : ""} — no entity-level detail is available for this metric.
                      </div>
                    );
                  }
                  if (entities.length > 0) {
                    return (
                      <div data-inline-style="inline-ff270db33d">
                        <div data-inline-style="inline-0395267c0d">Affected Entities ({meaningful.length})</div>
                        <div data-inline-style="inline-bd2dc3a1da">
                          <table data-inline-style="inline-f767132568">
                            <thead>
                              <tr data-inline-style="inline-564a3c3e76">
                                <th scope="col" data-inline-style="inline-3f4b724c43">Entity</th>
                                <th scope="col" data-inline-style="inline-3f4b724c43">Details</th>
                                <th scope="col" data-inline-style="inline-3f4b724c43">Detected At</th>
                                <th scope="col" data-inline-style="inline-3184f97af8">Actions</th>
                              </tr>
                            </thead>
                            <tbody>
                              {entities.map((e, idx) => {
                                const name = e.userPrincipalName || e.deviceName || "System";
                                const typeLabel = e.userPrincipalName ? "User" : e.deviceName ? "Device" : "Other";
                                const isCopyable = !!(e.userPrincipalName || e.deviceName);
                                return (
                                  <tr key={e.id || idx} style={{ borderBottom: idx < entities.length - 1 ? "1px solid var(--color-border-subtle)" : "none" }}>
                                    <td style={{ padding: "8px 12px" }}>
                                      <div style={{ fontWeight: 500, color: "var(--color-text)", display: "flex", alignItems: "center", gap: 4 }}>
                                        <span title={name} style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{name}</span>
                                        {isCopyable && <CopyButton value={name} label={typeLabel} size={11}/>}
                                      </div>
                                      <div data-inline-style="inline-405b98fd97">
                                        {typeLabel}
                                        {e.externalId && <> · <span title={e.externalId}>{e.externalId.length > 16 ? e.externalId.slice(0, 16) + "…" : e.externalId}</span></>}
                                      </div>
                                    </td>
                                    <td data-inline-style="inline-aee7a84582" title={e.title}>{e.title}</td>
                                    <td data-inline-style="inline-3f9e637a11" title={e.detectedAt ? fmtDate(e.detectedAt) : undefined}>{e.detectedAt ? `${relTime(e.detectedAt)} (${fmtDate(e.detectedAt)})` : "N/A"}</td>
                                    <td data-inline-style="inline-6457a71ac2">
                                      {e.userPrincipalName && (
                                        <button
                                          onClick={() => { setSelectedTriggered(null); crossNavigate({ page: "identity", search: e.userPrincipalName! }); }}
                                          title={`View ${e.userPrincipalName} in Identity`}
                                          data-inline-style="inline-3e8fdbf290">
                                          Identity <ArrowRight size={10}/>
                                        </button>
                                      )}
                                      {!e.userPrincipalName && e.deviceName && (
                                        <button
                                          onClick={() => { setSelectedTriggered(null); crossNavigate({ page: "devices", search: e.deviceName! }); }}
                                          title={`View ${e.deviceName} in Devices`}
                                          data-inline-style="inline-3e8fdbf290">
                                          Devices <ArrowRight size={10}/>
                                        </button>
                                      )}
                                      {e.portalUrl && (
                                        <a href={e.portalUrl} target="_blank" rel="noopener noreferrer" data-inline-style="inline-77bb2699b3">
                                          Portal <ExternalLink size={10}/>
                                        </a>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                        {meaningful.length > MAX_SHOWN && (
                          <div data-inline-style="inline-5eaedbb850">
                            +{meaningful.length - MAX_SHOWN} more matching entit{meaningful.length - MAX_SHOWN === 1 ? "y" : "ies"} — export or open the source page for the full list.
                          </div>
                        )}
                      </div>
                    );
                  }
                } catch (e) {
                  console.error("Failed to parse affected entities", e);
                }
                return null;
              })()}
        </DetailModal>
      )}

      {/* Inner tabs — segmented pill control (design README §"eight inner tabs"). */}
      <SegmentedTabs<AcTab>
        ariaLabel="Alert Center views"
        active={tab}
        onChange={t => { setTab(t); if (t === "alerts") refresh(); }}
        tabs={[
          { id: "policies", label: "Rules" },
          { id: "alerts", label: "Alerts", count: triggeredAlerts.filter(a => a.status === "new").length },
          { id: "templates", label: "Templates" },
          { id: "baseline", label: "Baseline" },
          { id: "suppression", label: "Suppressions" },
          { id: "notifications", label: "Notifications" },
          { id: "runs", label: "Collection runs" },
          { id: "metrics", label: "Metrics" },
        ]}
      />

      {/* ── TAB: Baseline (drift against a captured baseline) ── */}
      {/* The server reads it to Analysts only; a Viewer's 403 read as "No baseline yet". */}
      {tab === "baseline" && (canMutate ? <BaselineTab/> : (
        <Card title="Tenant Baseline">
          <StateMessage type="permission" title="Analyst role needed" message="The baseline and its drift are visible to Analysts and Admins."/>
        </Card>
      ))}

      {/* ── TAB: Notifications ── */}
      {tab === "notifications" && <NotificationSettingsTab/>}

      {/* ── TAB: Suppression ── */}
      {tab === "suppression" && <SuppressionRulesTab policies={policies}/>}

      {/* ── TAB: Metrics — real system metrics, then alert-ops metrics ── */}
      {tab === "metrics" && <><SystemMetricsTab/><AlertMetricsTab/></>}

      {/* ── TAB: Collection Runs ── */}
      {tab === "runs" && <CollectionRunHistory/>}

      {/* ── TAB: Active Alerts ── */}
      {tab === "alerts" && (
        <>
          <CollectionStatusBanner refreshKey={triggeredAlerts.length}/>
          <Card title="Active Alerts" badge={<Badge label={`${filteredTA.length} shown`} tone="neutral"/>}
            action={
            <div data-inline-style="inline-a0c5370730">
              <label className="search-box">
                <Search size={14}/>
                <input className="search-input" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search policy…"/>
              </label>
              <input type="date" className="filter-sel" value={dateFilter} onChange={e=>setDateFilter(e.target.value)} title="Filter by date" aria-label="Filter by date"/>
              <SeverityFilter value={sevFilter} onChange={setSevFilter}/>
              <select className="filter-sel" aria-label="Filter by category" value={catFilter} onChange={e=>setCatFilter(e.target.value)}>
                <option value="">All categories</option>
                {POLICY_CATEGORIES.map(c=><option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
              <select className="filter-sel" aria-label="Filter by status" value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}>
                <option value="">All statuses</option>
                <option value="new">New</option>
                <option value="acknowledged">Acknowledged</option>
                <option value="snoozed">Snoozed</option>
                <option value="auto_resolved">Auto-resolved</option>
                <option value="resolved">Resolved</option>
              </select>
              <select className="filter-sel" aria-label="Filter by owner" value={assignedFilter} onChange={e=>setAssignedFilter(e.target.value)}>
                <option value="">All owners</option>
                {assignees.map(email => <option key={email} value={email}>{email}</option>)}
              </select>
              <select className="filter-sel" aria-label="Filter by age" value={ageFilter} onChange={e=>setAgeFilter(e.target.value)}>
                <option value="">Any age</option>
                <option value="under4">Under 4 hours</option>
                <option value="4to24">4–24 hours</option>
                <option value="over24">Over 24 hours</option>
                <option value="overdue">Unacknowledged over 24 hours</option>
              </select>
              <FilterPresets pageKey="alert-center" filters={{ search, sevFilter, catFilter, statusFilter, dateFilter, assignedFilter, ageFilter }} onLoad={f => {
                setSearch(f.search ?? ""); setSevFilter(f.sevFilter ?? ""); setCatFilter(f.catFilter ?? "");
                setStatusFilter(f.statusFilter ?? ""); setDateFilter(f.dateFilter ?? ""); setAssignedFilter(f.assignedFilter ?? ""); setAgeFilter(f.ageFilter ?? ""); setPageNum(1);
              }}/>
              <ExportDropdown header rows={filteredTA.map(a=>({ Policy:a.policyName, Severity:a.severity, Category:a.category, Condition:a.condition, MetricValue:a.metricValue, Threshold:a.threshold, Triggered:a.triggeredAt, Status:a.status }))} filename="triggered-alerts.csv"/>
              {(search||sevFilter||catFilter||statusFilter||dateFilter||assignedFilter||ageFilter)&&<button className="btn-apply" data-inline-style="inline-84a31235d6" onClick={()=>{setSearch("");setSevFilter("");setCatFilter("");setStatusFilter("");setDateFilter("");setAssignedFilter("");setAgeFilter("");setPageNum(1);}}>Clear</button>}
            </div>
            }>
          {canMutate && selected.size > 0 && (
            <div className="bulk-bar">
              <span className="bulk-count">{selected.size} selected</span>
              <button className="btn-ack" disabled={bulkBusy} onClick={() => bulkAction("acknowledge")}>Acknowledge</button>
              <button className="btn-resolve" disabled={bulkBusy} onClick={() => bulkAction("resolve")}>Resolve</button>
              <button className="btn-export" data-inline-style="inline-8d467d8c7d" onClick={() => setSelected(new Set())}>Clear selection</button>
            </div>
          )}
          {filteredTA.length === 0 ? (
            // Filters hiding every alert (the default status filter is "New") is not an all-clear.
            triggeredAlerts.length > 0
              ? <EmptyState message={`No alerts match these filters — ${triggeredAlerts.length} alert${triggeredAlerts.length !== 1 ? "s are" : " is"} hidden by them.`}/>
              : <EmptyState icon={<CheckCircle size={28} color="var(--status-good-icon)"/>} message="No alerts triggered yet. Your policies are monitoring the environment."/>
          ) : (
            <>
            <div className="tbl-wrap">
              <table className="data-tbl">
                <caption className="sr-only">Active alerts. Select a column heading to change the sort order.</caption>
                <thead>
                  <tr>
                    {canMutate && <th scope="col" data-inline-style="inline-5c2c2a81c2">
                      <input type="checkbox" checked={pageAllSelected} onChange={togglePageAll} aria-label="Select all alerts on this page"/>
                    </th>}
                    <SortTh label="Severity"  col="severity"   sortBy={sortBy} sortDir={sortDir} onSort={toggleSort}/>
                    <SortTh label="Rule"    col="policyName" sortBy={sortBy} sortDir={sortDir} onSort={toggleSort}/>
                    <th scope="col">Condition</th>
                    <th scope="col">Value</th>
                    <SortTh label="Triggered" col="triggeredAt" sortBy={sortBy} sortDir={sortDir} onSort={toggleSort}/>
                    <th scope="col" title="How long this alert has waited. Red = unacknowledged for over 24h.">Age</th>
                    <SortTh label="Status"    col="status"     sortBy={sortBy} sortDir={sortDir} onSort={toggleSort}/>
                    <SortTh label="Assigned"  col="assignedTo" sortBy={sortBy} sortDir={sortDir} onSort={toggleSort}/>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedTA.map(a => {
                    const sla = slaAge(a);
                    return (
                    // The row holds its own controls, so it cannot also be a button
                    // (nested-interactive): a click anywhere opens it, and keyboard
                    // and screen-reader users open it from the policy name.
                    <tr key={a.id} className="clickable" onClick={() => setSelectedTriggered(a)}>
                      {canMutate && <td onClick={e=>e.stopPropagation()}>
                        <input type="checkbox" checked={selected.has(a.id)} onChange={() => toggleSelect(a.id)} aria-label={`Select ${a.policyName}`}/>
                      </td>}
                      <td><SevMark level={a.severity}/></td>
                      <td data-inline-style="inline-7ba9bad628">
                        <button type="button" className="card-link-btn" aria-label={`Open triggered alert ${a.policyName}`}
                          onClick={e => { e.stopPropagation(); setSelectedTriggered(a); }}>{a.policyName}</button>
                      </td>
                      <td data-inline-style="inline-af7da65b76">{a.condition}</td>
                      <td data-inline-style="inline-3d9df89ef8">{a.metricValue} <span data-inline-style="inline-3984b68182">/ {a.threshold}</span></td>
                      <td className="al-date">{relTime(a.triggeredAt)}</td>
                      <td className="al-date" style={sla.overdue ? { color:"var(--status-error-text)", fontWeight:700 } : undefined}
                        title={sla.overdue ? "Unacknowledged for over 24 hours" : undefined}>{sla.label}</td>
                      <td><Badge label={fmtStatus(a.status)} tone={statusTone(a.status)}/>
                        {a.snoozedUntil && new Date(a.snoozedUntil) > new Date() && (
                          <div data-inline-style="inline-a1430751ce">snoozed until {relTime(a.snoozedUntil)}</div>
                        )}
                      </td>
                      <td className="al-date">{a.assignedTo ? a.assignedTo.split("@")[0] : "—"}</td>
                      <td onClick={e=>e.stopPropagation()} data-inline-style="inline-4f34ecc34f">
                        {!canMutate && <span data-inline-style="inline-b53327a69e">—</span>}
                        {canMutate && a.status === "new" && <button className="btn-ack" onClick={()=>acknowledge(a.id)}>Acknowledge</button>}
                        {canMutate && a.status !== "resolved" && a.status !== "auto_resolved" && (
                          <select className="filter-sel" data-inline-style="inline-ceabc00151" defaultValue=""
                            onChange={e => { const h = Number(e.target.value); if (h) snooze(a.id, h as 4|24|168); e.currentTarget.value = ""; }}
                            title="Snooze for…" aria-label={`Snooze ${a.policyName} for…`}>
                            <option value="" disabled>Snooze…</option>
                            <option value="4">4h</option>
                            <option value="24">24h</option>
                            <option value="168">7d</option>
                          </select>
                        )}
                        {canMutate && a.snoozedUntil && new Date(a.snoozedUntil) > new Date() && (
                          <button className="btn-apply" data-inline-style="inline-6ba117109b"
                            onClick={() => unsnooze(a.id)}
                            title={`Snoozed until ${a.snoozedUntil}`}>Unsnooze</button>
                        )}
                        {canMutate && a.status !== "resolved" && a.status !== "auto_resolved" && <button className="btn-resolve" onClick={()=>resolve(a.id)}>Resolve</button>}
                      </td>
                    </tr>
                  );})}
                </tbody>
              </table>
            </div>
            <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{sortAnnouncement}</div>
            <div className="tbl-footer">
              <span>Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filteredTA.length)} of {filteredTA.length}</span>
              <div data-inline-style="inline-3633e433a1">
                <button className="btn-export" data-inline-style="inline-3e2b0a153b" disabled={safePage <= 1} onClick={() => setPageNum(p => p - 1)}>‹ Prev</button>
                <span data-inline-style="inline-7271ab91ae">Page {safePage} of {pageCount}</span>
                <button className="btn-export" data-inline-style="inline-3e2b0a153b" disabled={safePage >= pageCount} onClick={() => setPageNum(p => p + 1)}>Next ›</button>
              </div>
            </div>
            </>
          )}
          </Card>
        </>
      )}

      {/* ── TAB: Policies ── */}
      {tab === "policies" && (() => {
        const enabled = policies.filter(p => p.enabled).length;
        const catCount = new Set(policies.map(p => p.category)).size;
        const weekAgo = Date.now() - 7 * 864e5;
        const fired7 = triggeredAlerts.filter(a => new Date(a.triggeredAt).getTime() >= weekAgo);
        const distinctFired = new Set(fired7.map(a => a.policyName)).size;
        const noisiest = (() => {
          const m = new Map<string, number>();
          for (const a of fired7) m.set(a.policyName, (m.get(a.policyName) ?? 0) + 1);
          let top: [string, number] = ["—", 0];
          for (const [k, v] of m) if (v > top[1]) top = [k, v];
          return top;
        })();
        return (
        <>
        <ExportDropdown header filename="alert-policies.csv" rows={policies.map(p => ({
          Name: p.name, Category: policyCategoryLabel(p.category), Condition: p.condition, Severity: p.severity, Status: p.enabled ? "On" : "Off",
        }))}/>
        <PurviewNotice status={purview}/>
        {/* Board "Rules & Notifications" leads with a four-up KPI row. Two of the
            board's tiles (Notifications 24h, Channels) are backed by the
            notification log/settings, which load on the Notifications tab, not
            here — so this row keeps the policy-scoped metrics it can back live
            (see docs/PIXEL_MATCH_PLAN.md). */}
        <div className="kpi-row kpi-row-4">
          <KpiTile label="Active rules" value={enabled} sub={`of ${policies.length}`}/>
          <KpiTile label="Muted" value={policies.length - enabled} tone={policies.length - enabled > 0 ? "warning" : "neutral"}
            sub={policies.length - enabled > 0 ? "turned off" : undefined}/>
          <KpiTile label="Alerts 7 days" value={fired7.length}
            sub={fired7.length ? `from ${distinctFired} ${distinctFired === 1 ? "rule" : "rules"}` : undefined}/>
          <KpiTile label="Busiest rule 7 days" value={noisiest[1]} sub={noisiest[1] > 0 ? noisiest[0] : "no alerts"}/>
        </div>
        <Card title="Alert rules"
          action={canMutate ? (
            <div data-inline-style="inline-f8df590e45">
              <PolicyPackControls onChanged={onChanged}/>
              <button className="btn-apply" onClick={() => { setEditPolicy(null); setShowModal(true); }}>New rule</button>
            </div>
          ) : undefined}>
          {policies.length === 0 ? (
            <EmptyState icon={<Bell size={28}/>} message="No rules yet. Create one or use a template."/>
          ) : (
            <div className="tbl-wrap">
              <table className="data-tbl">
                <thead>
                  <tr>
                    <th scope="col">Rule</th><th scope="col">Condition</th><th scope="col">Severity</th><th scope="col">Category</th>
                    {clientSelected && <th scope="col">This client</th>}
                    <th scope="col">Last alert</th><th scope="col">Alerts</th><th scope="col">Enabled</th>
                    {canMutate && <th scope="col"><span className="sr-only">Actions</span></th>}
                  </tr>
                </thead>
                <tbody>
                  {policies.map(p => (
                    <tr key={p.id}>
                      <td>{p.name}{p.tenantId && <> <Badge label="This client" tone="info"/></>}</td>
                      <td>{p.condition}</td>
                      <td><SevMark level={p.severity}/></td>
                      <td>{policyCategoryLabel(p.category)}</td>
                      {clientSelected && (
                        <td>{p.tenantId ? <span className="al-date">Client rule</span>
                          : isAdmin ? <PolicyOverrideControl policy={p} override={overrides[p.id]} onChanged={loadOverrides}/>
                          : <span className="al-date">{overrideText(overrides[p.id])}</span>}</td>
                      )}
                      <td className="al-date">{p.lastTriggered ? relTime(p.lastTriggered) : "Never"}</td>
                      <td>{p.triggerCount}</td>
                      <td>{canEditPolicy(p)
                        ? <Toggle checked={p.enabled} ariaLabel={`Enabled: ${p.name}`} onChange={() => togglePolicy(p.id)}/>
                        : <Badge label={p.enabled ? "On" : "Off"} tone={p.enabled ? "good" : "neutral"}/>}</td>
                      {canMutate && (
                        <td className="report-actions-cell">
                          {canEditPolicy(p) && <>
                            <button className="icon-btn" onClick={() => { setEditPolicy(p); setShowModal(true); }}>Edit</button>
                            <button className="icon-btn" aria-label={`Delete ${p.name}`} title="Delete" onClick={() => handleDeletePolicy(p.id)}><Trash2 size={13}/></button>
                          </>}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <PurviewSchedule status={purview}/>
        </>
        );
      })()}

      {/* ── TAB: Templates ── */}
      {tab === "templates" && (
        <Card title="Rule templates" badge={<Badge label={`${POLICY_TEMPLATES_CATALOG.length} templates`} tone="neutral"/>}>
          <p className="template-intro">
            Templates are pre-tuned policies you can apply in one click. Applying one creates its rule as an
            editable copy — the threshold stays yours after the first edit, and re-applying never overwrites it.
          </p>
          <div className="template-grid">
            {POLICY_TEMPLATES_CATALOG.map((t, i) => {
              const applied = policies.some(p => p.name === t.name);
              return (
              <div key={i} className="template-card">
                <div className="template-card-head">
                  <span className={`tmpl-dot ${sevClass(t.severity)}`}/>
                  <div className="template-card-title">{t.name}</div>
                  <Badge label={applied ? "Applied" : "Not applied"} tone={applied ? "good" : "neutral"}/>
                </div>
                <div className="template-card-desc">{t.desc}</div>
                <div className="template-card-footer">
                  <div data-inline-style="inline-95e7b1fc4c">
                    <Badge label={t.severity} tone={sevToneAC(t.severity)}/>
                    <Badge label={policyCategoryLabel(t.category)} tone="neutral"/>
                  </div>
                  {canMutate && (
                    <button className="btn-run" data-inline-style="inline-ead46142c8" onClick={() => useTemplate(t)}>
                      {applied ? "Re-apply" : "Use Template"}
                    </button>
                  )}
                </div>
              </div>
              );
            })}
          </div>
        </Card>
      )}
    </div>
  );
}


// ─── MSP: per-client routing (shown only with a client selected) ───────────────
function ClientRoutingCard() {
  const { isAdmin } = useAuth();
  const [r, setR] = useState<TenantRouting | null>(null);
  const [webhookUrl, setWebhookUrl] = useState<string>("");
  // The saved webhook is write-only (never sent back), so an empty field means
  // "keep it"; removing it needs its own control, which sends "" (= clear).
  const [removeWebhook, setRemoveWebhook] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await routingApi.get();
    if (res.ok) { setR(res.value); setError(null); setWebhookUrl(""); setRemoveWebhook(false); } else setError(res.error);
  }, []);
  useEffect(() => { load(); }, [load]);
  // Was silently blank on failure (MSP_V12_PLAN.md U12).
  if (error) return <Card title="This client's routing"><InlineError title="Couldn't load this client's routing" message={error} onRetry={load}/></Card>;
  if (!r) return <Card title="This client's routing"><LoadingSkeleton type="table"/></Card>;
  const set = <K extends keyof TenantRouting>(k: K, v: TenantRouting[K]) => setR(x => x ? { ...x, [k]: v } : x);

  const save = async () => {
    if (!r.notifyMsp && !r.notifyClient) { showToast("Alerts must go somewhere: the MSP, the client, or both", "error"); return; }
    setSaving(true);
    const res = await routingApi.save({
      notifyMsp: r.notifyMsp, notifyClient: r.notifyClient, recipientEmail: r.recipientEmail, teamsWebhookUrl: r.teamsWebhookUrl,
      webhookUrl: removeWebhook ? "" : webhookUrl === "" ? null : webhookUrl, minSeverity: r.minSeverity,
    });
    setSaving(false);
    showToast(res.ok ? "Client routing saved" : res.error, res.ok ? "success" : "error");
    if (res.ok) load();
  };

  return (
    <Card title="This client's routing"
      badge={<Badge label={r.notifyMsp && r.notifyClient ? "MSP + client" : r.notifyClient ? "Client only" : "MSP only"} tone="info"/>}
      action={isAdmin ? <button className="btn-run" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save routing"}</button> : undefined}>
      {!isAdmin && <p className="al-date">Read-only — only an Admin can change routing.</p>}
      <p className="hdr-sub">Where alerts for the selected client go. The MSP's channels above are the default; the client's own destinations are used when enabled here.</p>
      <div className="settings-grid">
        <div className="policy-field"><span className="policy-label">Notify the MSP</span><label className="toggle-label"><input type="checkbox" disabled={!isAdmin} checked={r.notifyMsp} onChange={e=>set("notifyMsp", e.target.checked)}/> MSP default recipient and channels</label></div>
        <div className="policy-field"><span className="policy-label">Notify the client</span><label className="toggle-label"><input type="checkbox" disabled={!isAdmin} checked={r.notifyClient} onChange={e=>set("notifyClient", e.target.checked)}/> Client's own destinations below</label></div>
        <div className="policy-field"><span className="policy-label">Client recipient email(s)</span><input aria-label="Client recipient email(s)" className="policy-input" disabled={!isAdmin} placeholder="it@client.example, soc@client.example" value={r.recipientEmail ?? ""} onChange={e=>set("recipientEmail", e.target.value)}/></div>
        <div className="policy-field"><span className="policy-label">Client Teams webhook (optional)</span><input aria-label="Client Teams webhook (optional)" className="policy-input" disabled={!isAdmin}
          // Non-Admins are not sent the URL (it lets its holder post into the client's channel), only whether one is set.
          placeholder={!isAdmin ? (r.hasTeamsWebhookUrl ? "Set (only an Admin can see it)" : "Not set") : "https://…webhook.office.com/…"}
          value={r.teamsWebhookUrl ?? ""} onChange={e=>set("teamsWebhookUrl", e.target.value)}/></div>
        <div className="policy-field"><span className="policy-label">Client webhook URL (optional)</span><input aria-label="Client webhook URL (optional)" className="policy-input" disabled={!isAdmin || removeWebhook}
          placeholder={!isAdmin ? (r.hasWebhookUrl ? "Set (only an Admin can see it)" : "Not set")
            : removeWebhook ? "Removed when you save routing" : r.hasWebhookUrl ? "•••••• (unchanged; type to replace)" : "https://…"} value={webhookUrl} onChange={e=>setWebhookUrl(e.target.value)}/>
          {isAdmin && r.hasWebhookUrl && (
            <button type="button" className="btn-export" onClick={() => { setRemoveWebhook(v => !v); setWebhookUrl(""); }}>
              {removeWebhook ? "Keep the saved webhook" : "Remove webhook"}
            </button>
          )}
        </div>
        <div className="policy-field">
          <span className="policy-label">Minimum severity for this client</span>
          <select aria-label="Minimum severity for this client" className="policy-input" disabled={!isAdmin} value={r.minSeverity ?? ""} onChange={e=>set("minSeverity", e.target.value || null)}>
            <option value="">Inherit the MSP setting</option>
            <option value="low">Low and above</option>
            <option value="medium">Medium and above</option>
            <option value="high">High and above</option>
            <option value="critical">Critical only</option>
          </select>
        </div>
      </div>
    </Card>
  );
}

// Read-only summary of a client override, for non-admins (MSP_V12_PLAN.md U13).
function overrideText(o: { enabled: boolean | null; threshold: number | null } | undefined): string {
  if (o?.enabled === false) return "Off for this client";
  if (o?.threshold != null) return `Threshold ${o.threshold}`;
  return "Inherits";
}

// ─── MSP: per-client override of an install-wide policy ──────────────────────
function PolicyOverrideControl({ policy, override, onChanged }: {
  policy: AlertPolicy;
  override: { enabled: boolean | null; threshold: number | null } | undefined;
  onChanged: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const off = override?.enabled === false;
  const threshold = override?.threshold ?? null;
  // Typed into a local draft and saved on blur or Enter. Saving per keystroke
  // stored 2 on the way to 25, and the field locked mid-save and lost the 5.
  const [draft, setDraft] = useState(threshold == null ? "" : String(threshold));
  useEffect(() => { setDraft(threshold == null ? "" : String(threshold)); }, [threshold]);
  const apply = async (next: { enabled?: boolean | null; threshold?: number | null }) => {
    setBusy(true);
    const ok = await acApi.setTenantOverride(policy.id, { enabled: next.enabled === undefined ? (off ? false : null) : next.enabled, threshold: next.threshold === undefined ? threshold : next.threshold });
    setBusy(false);
    if (ok) await onChanged(); else showToast("Could not save the client override", "error");
    return ok;
  };
  const commitThreshold = async () => {
    const saved = threshold == null ? "" : String(threshold);
    const value = draft.trim() === "" ? null : Math.max(1, Math.round(Number(draft)));
    if (Number.isNaN(value)) { setDraft(saved); return; }
    if (value === threshold) { setDraft(saved); return; }
    setDraft(value == null ? "" : String(value));
    // A refused save must not leave the unsaved number on screen as if it applied.
    if (!await apply({ threshold: value })) setDraft(saved);
  };
  return (
    <span className="override-ctl" title="Applies to the selected client only; the install-wide policy is unchanged">
      <label className="toggle-label"><input type="checkbox" disabled={busy} checked={off} onChange={e => apply({ enabled: e.target.checked ? false : null })}/> Off for this client</label>
      <input className="policy-input override-threshold" type="number" min={1} disabled={off} placeholder={String(policy.threshold)}
        aria-label={`${policy.name} threshold for this client`}
        value={draft} onChange={e => setDraft(e.target.value)} onBlur={commitThreshold}
        onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}/>
    </span>
  );
}
