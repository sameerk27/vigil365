import React, { useCallback, useEffect, useState } from "react";
import { Search, ListChecks } from "lucide-react";
import { apiBase, apiFetch } from "../services/api";
import { relTime, fmtDate } from "../services/utils";
import { Card, KpiTile, Badge, EmptyState, LoadingSkeleton, ExportDropdown } from "../components/SharedComponents";
import type { Tone } from "../services/types";
import { ACTIVITY_SOURCES } from "../services/purview";

/**
 * The audit `result` is a free-text string from Microsoft; map the values we see
 * to the board's richer status vocabulary (success / blocked / partial / else)
 * rather than a flat pass/fail. Unknown strings fall through to error so a
 * genuine failure is never dressed up as benign.
 */
function resultTone(result: string): Tone {
  const r = result.toLowerCase();
  if (r === "success" || r === "succeeded") return "good";
  if (r.includes("block") || r.includes("partial") || r.includes("pending")) return "warning";
  return "error";
}

type AuditEventRow = {
  id: number;
  activity: string;
  category?: string;
  /** "directoryAudit" (Entra ID) or "purviewAudit" (Copilot agents, Power Platform). */
  source?: string;
  actorUpn?: string;
  actorApp?: string;
  targetName?: string;
  result?: string;
  occurredAt: string;
};

type Page = { total: number; page: number; pageSize: number; items: AuditEventRow[] };

/**
 * Tenant Activity: the collected audit events that power activity-based alert
 * policies — Entra directory audit, plus Copilot agent and Power Platform events
 * from the Purview audit log. Answers "what changed in the tenant?" without
 * opening the Entra or Power Platform admin portals.
 */
export function ActivityFeedPage() {
  const [data, setData] = useState<Page | null>(null);
  const [error, setError] = useState(false);
  const [search, setSearch] = useState("");
  const [days, setDays] = useState(7);
  const [source, setSource] = useState("");
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    setError(false);
    try {
      const qs = new URLSearchParams({ days: String(days), page: String(page), pageSize: "50" });
      if (search.trim()) qs.set("search", search.trim());
      if (source) qs.set("source", source);
      const r = await apiFetch(`${apiBase}/api/audit-events?${qs}`);
      if (!r.ok) throw new Error(String(r.status));
      setData(await r.json());
    } catch {
      setError(true);
    }
  }, [search, days, source, page]);

  // Debounce search typing; immediate on page/days change.
  useEffect(() => {
    const t = setTimeout(load, search ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  // Headline counts for the last 24 hours, whatever the table is filtered to. One row each: only the total is read.
  const [day, setDay] = useState<{ all?: number; entra?: number; purview?: number; failed?: boolean }>({});
  useEffect(() => {
    let cancelled = false;
    const total = async (src: string) => {
      const r = await apiFetch(`${apiBase}/api/audit-events?days=1&pageSize=1${src ? `&source=${src}` : ""}`);
      if (!r.ok) throw new Error(String(r.status));
      return (await r.json() as Page).total;
    };
    Promise.all([total(""), total("entra"), total("purviewAudit")])
      .then(([all, entra, purview]) => { if (!cancelled) setDay({ all, entra, purview }); })
      .catch(() => { if (!cancelled) setDay({ failed: true }); });
    return () => { cancelled = true; };
  }, []);
  const dayValue = (n?: number) => n ?? "—";

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="page">
      <div className="kpi-row kpi-row-4">
        <KpiTile label="Events 24h" value={dayValue(day.all)} sub={day.failed ? "couldn't be read" : undefined}/>
        <KpiTile label="Entra ID changes 24h" value={dayValue(day.entra)}/>
        <KpiTile label="Copilot & Power Platform 24h" value={dayValue(day.purview)}/>
        <KpiTile label={`Events ${days === 1 ? "24h" : `${days} days`}, filtered`} value={data ? data.total : "—"}/>
      </div>

      <Card title="Tenant activity"
        action={
          <div data-inline-style="inline-a0c5370730">
            <label className="search-box" data-inline-style="inline-b33e69fdee">
              <Search size={14}/>
              <input className="search-input" value={search}
                onChange={e => { setPage(1); setSearch(e.target.value); }}
                placeholder="Search activity, actor, target…"/>
            </label>
            <select className="filter-sel" aria-label="Filter by source" value={source} onChange={e => { setPage(1); setSource(e.target.value); }}>
              {ACTIVITY_SOURCES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
            <select className="filter-sel" aria-label="Period" value={days} onChange={e => { setPage(1); setDays(Number(e.target.value)); }}>
              <option value={1}>Last 24 hours</option>
              <option value={7}>Last 7 days</option>
              <option value={30}>Last 30 days</option>
              <option value={90}>Last 90 days</option>
            </select>
            <ExportDropdown header rows={(data?.items ?? []).map(e => ({
              Occurred: e.occurredAt, Activity: e.activity, Category: e.category ?? "",
              Source: e.source === "purviewAudit" ? "Purview audit" : "Entra directory audit",
              Actor: e.actorUpn ?? e.actorApp ?? "", Target: e.targetName ?? "", Result: e.result ?? "",
            }))} filename="tenant-activity.csv" scopeTotal={data?.total}/>
          </div>
        }>
        {error ? (
          <EmptyState message="Could not load tenant activity — the API request failed. Refresh to retry."/>
        ) : data === null ? (
          <LoadingSkeleton type="table"/>
        ) : data.items.length === 0 ? (
          <EmptyState icon={<ListChecks size={28}/>}
            message={search ? `No activity matches "${search}" in the selected range.` : "No tenant activity collected yet — events appear after the next collection cycle."}/>
        ) : (
          <>
            <div className="tbl-wrap">
              <table className="data-tbl">
                <thead>
                  <tr>
                    <th scope="col">Time</th><th scope="col">Actor</th><th scope="col">Action</th>
                    <th scope="col">Target</th><th scope="col">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map(e => (
                    <tr key={e.id}>
                      <td className="al-date" title={fmtDate(e.occurredAt)}>{relTime(e.occurredAt) || fmtDate(e.occurredAt)}</td>
                      <td className="cell-strong">{e.actorUpn ?? e.actorApp ?? "—"}</td>
                      <td title={e.category ?? undefined}>{e.activity}</td>
                      <td className="trunc cell-cap" title={e.targetName ?? undefined}>{e.targetName ?? "—"}</td>
                      <td>{e.result ? <Badge label={e.result.charAt(0).toUpperCase() + e.result.slice(1)} tone={resultTone(e.result)}/> : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div data-inline-style="inline-e169eaa636">
              <span data-inline-style="inline-af7da65b76">
                {(data.page - 1) * data.pageSize + 1}–{Math.min(data.page * data.pageSize, data.total)} of {data.total}
              </span>
              <div data-inline-style="inline-3633e433a1">
                <button className="btn-export" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</button>
                <button className="btn-export" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>Next</button>
              </div>
            </div>
          </>
        )}
      </Card>
      <p className="pp-muted pp-note">
        Entra directory-audit events collected each cycle, plus Copilot agent, Power Automate, Power Apps and Power Platform
        admin events from the Purview audit log (hourly, when AuditLogsQuery.Read.All is granted). To be alerted when an
        activity happens again, add a rule under Alerts → Rules &amp; Notifications (type: Tenant activity).
      </p>
    </div>
  );
}
