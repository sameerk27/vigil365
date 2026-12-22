import React, { useState, useEffect } from "react";
import { Database, AlertTriangle } from "lucide-react";
import { apiBase, apiFetch, crossNavigate } from "../services/api";
import { Card, Badge, EmptyState, RelativeTime } from "./SharedComponents";

interface CollectionRunInfo {
  id: number;
  startedAt: string;
  completedAt: string | null;
  status: string; // Started | Completed | Failed
  alertsUpserted: number;
  sourceFailures: number;
  error?: string | null;
  sourceFailureDetails?: string | null;
}

export function CollectionHealthCard({ refreshKey }: { refreshKey: number }) {
  const [runs, setRuns] = useState<CollectionRunInfo[] | null>(null);
  const [err, setErr] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setErr(false);
    apiFetch(`${apiBase}/api/collector/runs`)
      .then(r => r.ok ? r.json() : Promise.reject())
      .then((d: CollectionRunInfo[]) => { if (!cancelled) setRuns(d); })
      .catch(() => { if (!cancelled) setErr(true); });
    return () => { cancelled = true; };
  }, [refreshKey]);

  const finished = (runs ?? []).filter(r => r.status !== "Started");
  const last = finished[0];
  const failures: { source: string; error: string }[] = (() => {
    if (!last?.sourceFailureDetails) return [];
    try { return JSON.parse(last.sourceFailureDetails); } catch { return []; }
  })();
  const durationMs = last?.completedAt ? new Date(last.completedAt).getTime() - new Date(last.startedAt).getTime() : 0;
  const healthy = !!last && last.sourceFailures === 0 && last.status === "Completed";
  const tone: "good"|"warning"|"error" = !last ? "warning" : last.status === "Failed" ? "error" : last.sourceFailures > 0 ? "warning" : "good";

  return (
    <Card title="Collection health"
      className="act-collection-card"
      badge={<Badge label={!last ? "No runs" : healthy ? "Healthy" : last.status === "Failed" ? "Failed" : `${last.sourceFailures} source issue${last.sourceFailures!==1?"s":""}`} tone={tone}/>}
      action={
        // The card summarises; the Collection Runs tab has the full history and
        // the untruncated error text. Without this the card is a dead end —
        // a 403 renders as '403 Forbidden: {"error":{"c…' with nowhere to go.
        <button type="button" className="card-link-btn"
          onClick={() => crossNavigate({ page: "alertcenter", tab: "runs" })}>
          View runs →
        </button>
      }>
      {err ? (
        <EmptyState message="Could not load collection status"/>
      ) : !runs ? (
        <EmptyState message="Loading collection status…"/>
      ) : !last ? (
        <EmptyState icon={<Database size={22}/>} message="No collection has run yet"/>
      ) : (
        <>
          <dl className="coll-rows">
            <div><dt>Last run</dt><dd><RelativeTime iso={last.completedAt ?? last.startedAt}/> · {last.alertsUpserted.toLocaleString("en-GB")} alert{last.alertsUpserted === 1 ? "" : "s"}</dd></div>
            <div><dt>Duration</dt><dd>{last.completedAt ? `${(durationMs / 1000).toFixed(1)}s` : "—"}</dd></div>
            <div><dt>Source failures</dt><dd className={last.sourceFailures > 0 ? "txt-error" : "txt-good"}>{last.sourceFailures > 0 ? last.sourceFailures : "None"}</dd></div>
          </dl>
          {failures.length > 0 && (
            <div className="coll-warn">
              <AlertTriangle size={15} aria-hidden="true"/>
              <div>
                {failures.length === 1 ? "One source" : `${failures.length} sources`} failed on the last run. Counts may understate.
                {failures.map((f, i) => (
                  <button key={i} type="button" title={f.error} onClick={() => crossNavigate({ page: "alertcenter", tab: "runs" })}>
                    <b>{f.source}</b> {f.error}
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
