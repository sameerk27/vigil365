import React, { useEffect, useMemo, useState } from "react";
import { Search, Sparkles, EyeOff, Lightbulb, AlertTriangle } from "lucide-react";
import { apiBase, apiFetch } from "../services/api";
import { fmtDay } from "../services/utils";
import { Card, Badge, EmptyState, LoadingSkeleton, ExportDropdown, KpiTile, ProgressBar, SortTh } from "../components/SharedComponents";
import type { Tone } from "../services/types";

type CopilotUser = { name: string; upn: string | null; lastActivity: string | null; apps: string[]; status: "Active" | "Inactive" | "Never used" | string };
type CopilotUsage = {
  configured: boolean;
  error?: string;
  /** The usage report stopped part-way: the users and counts are only those read. */
  partial?: boolean;
  /** Why seat numbers are missing (licences unreadable), or null. */
  seatsError?: string | null;
  reportRefreshDate?: string | null;
  licensedUsers?: number;
  active?: number;
  inactive?: number;
  neverUsed?: number;
  seats?: number | null;
  assignedSeats?: number | null;
  unusedSeats?: number | null;
  skus?: { partNumber: string; purchased: number; assigned: number }[];
  namesConcealed?: boolean;
  apps?: { name: string; active: number }[];
  users?: CopilotUser[];
  activeDays?: number;
};

const statusTone = (s: string): Tone => (s === "Active" ? "good" : s === "Never used" ? "neutral" : "warning");

type SortCol = "name" | "lastActivity" | "status";
// Who needs a look first when sorted by status: people who never used their seat, then idle ones.
const STATUS_RANK: Record<string, number> = { "Never used": 0, Inactive: 1, Active: 2 };

/**
 * Copilot usage: who holds a Microsoft 365 Copilot seat, who uses it and in which apps,
 * and how many paid seats do nothing. From the Copilot usage report (Reports.Read.All)
 * and the tenant's licences; no extra permission.
 */
export function CopilotPage() {
  const [data, setData] = useState<CopilotUsage | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [sortBy, setSortBy] = useState<SortCol>("lastActivity");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  const onSort = (col: SortCol) => {
    if (sortBy === col) setSortDir(d => d === "asc" ? "desc" : "asc");
    else { setSortBy(col); setSortDir(col === "lastActivity" ? "desc" : "asc"); }
  };

  useEffect(() => {
    let cancelled = false;
    apiFetch(`${apiBase}/api/dashboard/copilot`)
      .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
      .then((d: CopilotUsage) => { if (!cancelled) setData(d); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, []);

  const users = useMemo(() => {
    const q = search.trim().toLowerCase();
    const dir = sortDir === "asc" ? 1 : -1;
    return (data?.users ?? [])
      .filter(u =>
        (!status || u.status === status) &&
        (!q || u.name.toLowerCase().includes(q) || (u.upn ?? "").toLowerCase().includes(q)))
      .sort((a, b) => {
        // Never-used users have no date: they sort as the oldest.
        const by = sortBy === "name" ? a.name.localeCompare(b.name)
          : sortBy === "status" ? (STATUS_RANK[a.status] ?? 9) - (STATUS_RANK[b.status] ?? 9)
          : (a.lastActivity ?? "").localeCompare(b.lastActivity ?? "");
        return by * dir || a.name.localeCompare(b.name);
      });
  }, [data, search, status, sortBy, sortDir]);

  if (failed) return <div className="page"><EmptyState message="Could not load Copilot usage: the API request failed. Refresh to retry."/></div>;
  if (data === null) return <div className="page"><LoadingSkeleton type="table"/></div>;
  if (!data.configured) return <div className="page"><EmptyState icon={<Sparkles size={28}/>} message="Connect Microsoft Graph in Setup to see Copilot usage."/></div>;
  if (data.error) return <div className="page"><EmptyState icon={<Sparkles size={28}/>} message={`Copilot usage could not be read: ${data.error}`}/></div>;

  const days = data.activeDays ?? 30;
  const licensed = data.licensedUsers ?? 0;
  const idle = (data.inactive ?? 0) + (data.neverUsed ?? 0);
  const share = (n: number) => (licensed > 0 ? Math.round((n / licensed) * 100) : 0);

  if (licensed === 0) {
    return (
      <div className="page">
        <EmptyState icon={<Sparkles size={28}/>}
          message="No Copilot usage to show. Users appear here once they hold a Microsoft 365 Copilot licence, and the report can take a few days to fill."/>
      </div>
    );
  }

  return (
    <div className="page">
      {data.partial && (
        <div className="notice-warn" role="status">
          <AlertTriangle size={16} aria-hidden="true"/>
          <div>
            <strong>Only part of the usage report could be read</strong>
            <p>The counts below cover the {licensed} users Microsoft returned before the report stopped, not the whole tenant. Refresh to try again.</p>
          </div>
        </div>
      )}
      {data.seatsError && (
        <div className="notice-warn" role="status">
          <AlertTriangle size={16} aria-hidden="true"/>
          <div>
            <strong>Seat numbers aren't shown</strong>
            <p>{data.seatsError}</p>
          </div>
        </div>
      )}
      {data.namesConcealed && (
        <div className="notice-warn" role="status">
          <EyeOff size={16} aria-hidden="true"/>
          <div>
            <strong>User names are hidden in this tenant's usage reports</strong>
            <p>Users show as codes. A Global Administrator can turn this off in the Microsoft 365 admin center's report settings. The counts are still correct.</p>
          </div>
        </div>
      )}

      <div className="kpi-row kpi-row-4">
        <KpiTile label="Licensed users" value={licensed} sub={data.seats != null ? `of ${data.seats} seats bought` : data.seatsError ? "seats bought unknown" : "in the usage report"}/>
        <KpiTile label={`Active in ${days} days`} value={data.active ?? 0} sub={`${share(data.active ?? 0)}% of licensed users`}/>
        <KpiTile label={`Inactive ${days}+ days`} value={idle} tone={idle > 0 ? "warning" : "good"} sub={`${data.neverUsed ?? 0} never used it`}/>
        <KpiTile label="Unused seats" value={data.unusedSeats ?? "—"} tone={data.unusedSeats == null ? "neutral" : data.unusedSeats > 0 ? "warning" : "good"}
          sub={data.unusedSeats != null ? "bought, not assigned" : data.seatsError ? "licences couldn't be read" : "no Copilot licence found"}/>
      </div>

      <div className="two-col">
        <Card title="Usage by app" badge={<Badge label={`share of licensed users, last ${days} days`} tone="neutral"/>}>
          <div className="copilot-apps">
            {(data.apps ?? []).map(a => (
              <div key={a.name} className="copilot-app-row">
                <span>{a.name}</span>
                <ProgressBar pct={share(a.active)} color="var(--accent)"/>
                <span className="copilot-app-count" title={`${a.active} of ${licensed} licensed users`}>{share(a.active)}%</span>
              </div>
            ))}
          </div>
        </Card>
        <Card title="Recommendation">
          {idle > 0 ? (
            <div className="copilot-rec">
              <Lightbulb size={16} aria-hidden="true"/>
              <div>
                <strong>{idle} licensed user{idle === 1 ? " hasn't" : "s haven't"} used Copilot in {days} days</strong>
                <p>
                  Reassign or remove those licences.
                  {data.unusedSeats ? ` With the ${data.unusedSeats} unassigned seat${data.unusedSeats === 1 ? "" : "s"}, ${idle + data.unusedSeats} paid seats are doing nothing.` : ""}
                </p>
                <button className="btn-export" onClick={() => setStatus("Inactive")}>Show inactive users</button>
              </div>
            </div>
          ) : (
            <p className="copilot-muted">Every licensed user has used Copilot in the last {days} days.</p>
          )}
        </Card>
      </div>

      <Card title="Licensed users"
        badge={<Badge label={data.reportRefreshDate ? `report from ${fmtDay(data.reportRefreshDate)}` : `${licensed} users`} tone="neutral"/>}
        action={
          <div className="copilot-filters">
            <label className="search-box">
              <Search size={14}/>
              <input className="search-input" aria-label="Search users" value={search} onChange={e => setSearch(e.target.value)} placeholder="Name or email"/>
            </label>
            <select className="filter-sel" aria-label="Filter by status" value={status} onChange={e => setStatus(e.target.value)}>
              <option value="">All licensed users</option>
              <option value="Active">Active</option>
              <option value="Inactive">Inactive {days}+ days</option>
              <option value="Never used">Never used</option>
            </select>
            <ExportDropdown header rows={users.map(u => ({ User: u.name, Email: u.upn ?? "", LastActivity: u.lastActivity ?? "", Apps: u.apps.join("; "), Status: u.status }))}
              filename="copilot-usage.csv" scopeTotal={data.users?.length}/>
          </div>
        }>
        {users.length === 0 ? (
          <EmptyState message="No users match these filters."/>
        ) : (
          <div className="tbl-wrap">
            <table className="data-tbl">
              <thead>
                <tr>
                  <SortTh label="User" col="name" sortBy={sortBy} sortDir={sortDir} onSort={onSort}/>
                  <SortTh label="Last activity" col="lastActivity" sortBy={sortBy} sortDir={sortDir} onSort={onSort}/>
                  <th scope="col">Apps used in {days} days</th>
                  <SortTh label="Status" col="status" sortBy={sortBy} sortDir={sortDir} onSort={onSort}/>
                </tr>
              </thead>
              <tbody>
                {users.map(u => (
                  <tr key={(u.upn ?? u.name) + u.lastActivity}>
                    <td className={data.namesConcealed ? "mono-cell" : undefined}>{u.name}{u.upn && u.upn !== u.name && !data.namesConcealed ? <span className="copilot-upn">{u.upn}</span> : null}</td>
                    <td className="al-date">{u.lastActivity ? fmtDay(u.lastActivity) : "Never"}</td>
                    <td className="al-date">{u.apps.length ? u.apps.join(", ") : "None"}</td>
                    <td><Badge label={u.status === "Inactive" ? `Inactive ${days}+ days` : u.status} tone={statusTone(u.status)}/></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
