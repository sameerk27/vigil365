import React, { useState, useEffect, useCallback, useMemo } from "react";
import { FileText, Mail, Plus, Play, Trash2, Clock, Download } from "lucide-react";
import { ReportSchedule, DigestPreview } from "../services/types";
import { reportApi, useAuth, clientFileName, isMspMode } from "../services/api";
import { fmtDate, fmtShort, relTime } from "../services/utils";
import { ExportDropdown, Card, Badge, EmptyState, LoadingSkeleton, InlineError, KpiTile, StateMessage } from "../components/SharedComponents";
import { showToast } from "../services/toast";
import { confirmAction } from "../services/confirm";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function blankSchedule(): Partial<ReportSchedule> {
  return { name: "Weekly executive digest", cadence: "weekly", dayOfWeek: 1, dayOfMonth: 1, hourUtc: 7, recipients: "", includeCsv: true, includePdf: true, enabled: true };
}

function cadenceLabel(s: ReportSchedule): string {
  if (s.cadence === "daily") return `Daily at ${String(s.hourUtc).padStart(2, "0")}:00 UTC`;
  if (s.cadence === "monthly") return `Monthly on day ${s.dayOfMonth} at ${String(s.hourUtc).padStart(2, "0")}:00 UTC`;
  return `Weekly on ${DAYS[s.dayOfWeek]} at ${String(s.hourUtc).padStart(2, "0")}:00 UTC`;
}

const recipientsOf = (s: ReportSchedule) => s.recipients.split(/[,;\n]/).map(r => r.trim()).filter(Boolean);
/** The server's status reads "sent to N recipients" when the mail went out; anything else is the reason it didn't. */
const wasSent = (s: ReportSchedule) => !!s.lastRunAt && /^sent\b/i.test(s.lastRunStatus ?? "");

export function ReportsPage() {
  // Server: reading schedules and the preview needs Analyst; changing or
  // sending a schedule needs Admin. Controls follow the same lines.
  const { canMutate, isAdmin } = useAuth();
  const [schedules, setSchedules] = useState<ReportSchedule[] | null>(null);
  const [schedulesError, setSchedulesError] = useState<string | null>(null);
  // undefined while loading; null when the preview could not be built.
  const [preview, setPreview] = useState<DigestPreview | null | undefined>(undefined);
  const [windowDays, setWindowDays] = useState(7);
  const [editing, setEditing] = useState<Partial<ReportSchedule> | null>(null);
  const [busy, setBusy] = useState(false);

  const loadSchedules = useCallback(async () => {
    if (!canMutate) return;
    setSchedulesError(null);
    try { setSchedules(await reportApi.list()); }
    catch (e) { setSchedulesError(e instanceof Error ? e.message : "Request failed"); }
  }, [canMutate]);
  const loadPreview = useCallback(async (days: number) => {
    if (!canMutate) return;
    setPreview(undefined);
    setPreview(await reportApi.preview(days));
  }, [canMutate]);

  useEffect(() => { loadSchedules(); }, [loadSchedules]);
  useEffect(() => { loadPreview(windowDays); }, [windowDays, loadPreview]);

  const save = async () => {
    if (!editing) return;
    if (!editing.recipients?.trim()) { showToast("Add at least one recipient email", "error"); return; }
    setBusy(true);
    const result = editing.id ? await reportApi.update(editing as ReportSchedule) : await reportApi.create(editing);
    setBusy(false);
    if (result.ok) { showToast(editing.id ? "Schedule updated" : "Schedule created", "success"); setEditing(null); loadSchedules(); }
    else showToast(result.error ?? "Could not save the schedule", "error");
  };

  const remove = async (s: ReportSchedule) => {
    const ok = await confirmAction({
      title: "Delete report schedule?",
      message: `"${s.name}" will stop sending. Reports already delivered are unaffected.`,
      confirmLabel: "Delete schedule",
      danger: true,
    });
    if (!ok) return;
    if (await reportApi.remove(s.id)) { showToast("Schedule deleted", "success"); loadSchedules(); }
    else showToast("Could not delete the schedule", "error");
  };

  const runNow = async (s: ReportSchedule) => {
    setBusy(true);
    const r = await reportApi.runNow(s.id);
    setBusy(false);
    // A refused or unreachable request is not an SMTP problem; the server's own
    // status (e.g. an SMTP error) comes back in r.status.
    showToast(r.ok ? `Sent — ${r.status}` : `Failed — ${r.status ?? "the report could not be sent"}`, r.ok ? "success" : "error");
    loadSchedules();
  };

  const toggleEnabled = async (s: ReportSchedule) => {
    const updated = await reportApi.update({ ...s, enabled: !s.enabled });
    if (updated.ok) loadSchedules();
    else showToast(updated.error ?? `Could not ${s.enabled ? "disable" : "enable"} the schedule`, "error");
  };

  const downloadCsv = () => {
    if (!preview?.csv) return;
    const blob = new Blob([preview.csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    // MSP mode: the client's name leads the filename, as on every other export.
    a.href = url; a.download = clientFileName(`vigil365-digest-${preview.generatedAt.slice(0, 10)}.csv`); a.click();
    URL.revokeObjectURL(url);
  };

  const stats = useMemo(() => {
    if (!schedules) return null;
    // MSP mode: a schedule with no client is never sent, so it doesn't count as active.
    const active = schedules.filter(x => x.enabled && !(isMspMode() && !x.tenantId));
    return {
      active: active.length,
      idle: schedules.length - active.length,
      recipients: new Set(active.flatMap(recipientsOf).map(r => r.toLowerCase())).size,
      formats: [active.some(x => x.includePdf) && "PDF", active.some(x => x.includeCsv) && "CSV"].filter(Boolean).join(" · "),
      lastSent: schedules.filter(wasSent).map(x => x.lastRunAt!).sort().at(-1) ?? null,
    };
  }, [schedules]);

  return (
    <div className="page">
      {canMutate && (
        <div className="kpi-row kpi-row-4">
          <KpiTile label="Scheduled reports" value={stats?.active ?? "—"} sub={!stats ? "" : stats.idle ? `${stats.idle} not sending` : "all sending"}/>
          <KpiTile label="Recipients" value={stats?.recipients ?? "—"} sub="different addresses"/>
          <KpiTile label="Attachments" value={stats?.formats || "—"} sub="on active schedules"/>
          <KpiTile label="Last sent" value={stats?.lastSent ? relTime(stats.lastSent) : "—"} sub={stats?.lastSent ? fmtDate(stats.lastSent) : stats ? "nothing sent yet" : ""}/>
        </div>
      )}

      {canMutate && schedules && (
        <ExportDropdown header filename="report-schedules.csv" rows={schedules.map(s => ({
          Report: s.name, Schedule: cadenceLabel(s), Recipients: s.recipients ?? "", Enabled: s.enabled ? "Yes" : "No",
          LastRun: s.lastRunAt ?? "", LastResult: s.lastRunStatus ?? "",
        }))}/>
      )}

      {/* ── Schedules ────────────────────────────────────────────────────────── */}
      {canMutate && (
      <Card title="Delivery schedules" id="report-schedules" action={
        isAdmin && !editing && <button className="btn-apply report-new-schedule" onClick={() => setEditing(blankSchedule())}><Plus size={13} className="report-inline-icon"/>New schedule</button>
      }>
        {editing && (
          <div className="report-editor">
            <div className="report-editor-grid">
              <label>Name<input value={editing.name ?? ""} onChange={e => setEditing({ ...editing, name: e.target.value })}/></label>
              <label>Cadence
                <select value={editing.cadence} onChange={e => setEditing({ ...editing, cadence: e.target.value as ReportSchedule["cadence"] })}>
                  <option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option>
                </select>
              </label>
              {editing.cadence === "weekly" && (
                <label>Day of week
                  <select value={editing.dayOfWeek} onChange={e => setEditing({ ...editing, dayOfWeek: Number(e.target.value) })}>
                    {DAYS.map((d, i) => <option key={i} value={i}>{d}</option>)}
                  </select>
                </label>
              )}
              {editing.cadence === "monthly" && (
                <label>Day of month<input type="number" min={1} max={28} value={editing.dayOfMonth} onChange={e => setEditing({ ...editing, dayOfMonth: Number(e.target.value) })}/></label>
              )}
              <label>Hour (UTC)<input type="number" min={0} max={23} value={editing.hourUtc} onChange={e => setEditing({ ...editing, hourUtc: Number(e.target.value) })}/></label>
            </div>
            <label className="report-wide-field">Recipients (comma, semicolon, or newline separated)
              <input value={editing.recipients ?? ""} placeholder="ciso@contoso.com, soc@contoso.com" onChange={e => setEditing({ ...editing, recipients: e.target.value })}/>
            </label>
            <div className="report-editor-actions">
              <label className="inline-check"><input type="checkbox" checked={editing.includePdf ?? true} onChange={e => setEditing({ ...editing, includePdf: e.target.checked })}/>Attach PDF</label>
              <label className="inline-check"><input type="checkbox" checked={editing.includeCsv ?? true} onChange={e => setEditing({ ...editing, includeCsv: e.target.checked })}/>Attach CSV</label>
              <label className="inline-check"><input type="checkbox" checked={editing.enabled ?? true} onChange={e => setEditing({ ...editing, enabled: e.target.checked })}/>Enabled</label>
              <div className="report-editor-buttons">
                <button className="btn-export" onClick={() => setEditing(null)}>Cancel</button>
                <button className="btn-apply" disabled={busy} onClick={save}>{editing.id ? "Save" : "Create"}</button>
              </div>
            </div>
          </div>
        )}

        {schedulesError ? (
          <InlineError title="Couldn't load report schedules" message={schedulesError} onRetry={loadSchedules}/>
        ) : schedules === null ? <LoadingSkeleton /> : schedules.length === 0 && !editing ? (
          <EmptyState message={isAdmin ? "No schedules yet — create one to email the executive digest on a recurring cadence." : "No report schedules have been configured."}/>
        ) : (
          <div className="tbl-wrap"><table className="data-tbl">
            <thead><tr><th scope="col">Report</th><th scope="col">Schedule</th><th scope="col">Recipients</th><th scope="col">Attachments</th><th scope="col">Last run</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {schedules?.map(s => {
                // MSP mode: a schedule made before the install became MSP belongs to
                // no client, and the server never sends it (run-now refuses it too).
                const unassigned = isMspMode() && !s.tenantId;
                return (
                <tr key={s.id} className={s.enabled && !unassigned ? "report-row" : "report-row is-disabled"}>
                  <td><b>{s.name}</b>{!s.enabled && <span className="report-disabled-label">(disabled)</span>}
                    {unassigned && <> <Badge label="No client" tone="warning"/>
                      <div className="report-muted-cell">Not assigned to a client, so it is never sent. Delete it and create it again with the client selected.</div></>}</td>
                  <td className="report-nowrap"><Clock size={12} className="report-inline-icon report-muted-icon"/>{cadenceLabel(s)}</td>
                  <td className="report-muted-cell"><Mail size={12} className="report-inline-icon"/>{s.recipients || "—"}</td>
                  <td><Badge label={[s.includePdf ? "PDF" : null, s.includeCsv ? "CSV" : null].filter(Boolean).join(" + ") || "HTML"} tone="neutral"/></td>
                  <td className="report-muted-cell">{s.lastRunAt
                    ? <>{fmtShort(s.lastRunAt)} <Badge label={wasSent(s) ? "Sent" : "Not sent"} tone={wasSent(s) ? "good" : "error"}/>{s.lastRunStatus && <div>{s.lastRunStatus}</div>}</>
                    : "Never"}</td>
                  <td className="report-actions-cell">
                    {isAdmin && <>
                      {!unassigned && <button className="icon-btn" title="Send now" disabled={busy} onClick={() => runNow(s)}><Play size={14}/></button>}
                      {!unassigned && <button className="icon-btn" title={s.enabled ? "Disable" : "Enable"} onClick={() => toggleEnabled(s)}><Clock size={14}/></button>}
                      {!unassigned && <button className="icon-btn" title="Edit" onClick={() => setEditing(s)}>Edit</button>}
                      <button className="icon-btn btn-danger-icon" title="Delete" onClick={() => remove(s)}><Trash2 size={14}/></button>
                    </>}
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table></div>
        )}
      </Card>
      )}
      {canMutate && <div className="ov-more-hdr"><span>More detail</span></div>}

      <p className="page-intro"><FileText size={15} className="report-inline-icon"/>
        <b>What this page does:</b> it emails a weekly/daily/monthly executive summary of your security posture
        (the preview below is exactly what recipients get). Create a schedule, add recipients, and Vigil365
        sends it automatically — using the SMTP settings under <b>Alerts → Rules &amp; Notifications</b>.
        Read-only; nothing is changed in your tenant.</p>

      {/* ── Live preview of the executive digest ─────────────────────────────── */}
      <Card title="Executive digest — preview" id="digest-preview" action={canMutate &&
        <div className="digest-preview-actions">
          <label className="digest-window-label">Window
            <select value={windowDays} onChange={e => setWindowDays(Number(e.target.value))} className="filter-sel digest-window-select">
              <option value={1}>1 day</option><option value={7}>7 days</option><option value={30}>30 days</option>
            </select>
          </label>
          {preview?.csv && <button className="btn-export digest-download" onClick={downloadCsv}><Download size={13} className="report-inline-icon"/>CSV</button>}
        </div>
      }>
        {!canMutate ? (
          <StateMessage type="permission" title="Analyst role needed" message="The executive digest and its schedules are visible to Analysts and Admins."/>
        ) : preview === undefined ? <LoadingSkeleton /> : preview === null ? (
          <InlineError title="Couldn't build the digest preview" onRetry={() => loadPreview(windowDays)}/>
        ) : !preview.hasData ? (
          <EmptyState message="No data yet — trend metrics and alerts appear once the collector has run at least once."/>
        ) : (
          <div className="digest-preview-grid">
            <div>
              <div className="dm-section-hdr">Posture</div>
              {preview.metrics.length === 0 ? (
                <p className="digest-empty-muted">No posture snapshot captured yet.</p>
              ) : (
                <table className="digest-metric-table">
                  <tbody>
                    {preview.metrics.map(m => {
                      const worse = m.delta != null && Math.abs(m.delta) >= 0.05 && (m.higherIsWorse ? m.delta > 0 : m.delta < 0);
                      const better = m.delta != null && Math.abs(m.delta) >= 0.05 && !worse;
                      return (
                        <tr key={m.label}>
                          <td>{m.label}</td>
                          <td><b>{m.value}</b></td>
                          <td className={`digest-delta ${worse ? "is-worse" : better ? "is-better" : "is-neutral"}`}>
                            {m.delta == null || Math.abs(m.delta) < 0.05 ? "—" : `${m.delta > 0 ? "▲" : "▼"} ${Math.abs(m.delta).toFixed(1)}${m.deltaLabel ? " " + m.deltaLabel : ""}`}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
            <div>
              <div className="dm-section-hdr">Top open alerts</div>
              {preview.topAlerts.length === 0 ? (
                <p className="digest-empty-good">No open alerts.</p>
              ) : (
                <ul className="digest-alert-list">
                  {preview.topAlerts.map((a, i) => (
                    <li key={i} className="digest-alert">
                      <div className="digest-alert-line">
                        <Badge label={a.severity.toUpperCase()} tone={a.severity === "critical" || a.severity === "high" ? "error" : a.severity === "medium" ? "warning" : "info"}/>
                        <Badge label={(a.category || "UNKNOWN").toUpperCase()} tone="neutral"/>
                        <span className="digest-alert-name">{a.policyName}</span>
                      </div>
                      <div className="digest-alert-line">
                        <span className="digest-alert-cond">{a.condition}</span>
                        <Badge label={a.status || "new"} tone="neutral" />
                        <span className="report-muted-cell">{a.assignedTo ? `Assigned to ${a.assignedTo}` : "Unassigned"}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
