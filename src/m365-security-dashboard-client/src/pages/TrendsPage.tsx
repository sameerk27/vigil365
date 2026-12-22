import React, { useEffect, useState, useMemo } from "react";
import { TrendingUp, TrendingDown, Minus, Info, Shield, Users, Smartphone, ShieldAlert, Activity, Download, Printer, FileText, ChevronDown, ChevronUp, BarChart3, AlertTriangle, CheckCircle } from "lucide-react";
import { HeaderSlot, Card, KpiTile, SevMark, LineChart, StateMessage, LoadingSkeleton, InlineError, Badge } from "../components/SharedComponents";
import { useAuth, apiFetch, apiBase, clientFileName } from "../services/api";
import { fmtDate } from "../services/utils";
import { selectTrendWindow } from "../services/trendWindow";
import { completeSince, fmtHours, overallMttr, resolutionBySeverity, volumeChangePct, weeklyVolume, type WeekBucket } from "../services/alertTrends";
import type { TriggeredAlert } from "../services/types";

type TrendSnapshot = {
  id: string;
  capturedAt: string;
  riskyUsersCount: number;
  // Null when that collection could not read it in full: shown as a gap, never as 0.
  mfaCoveragePct: number | null;
  nonCompliantDevicesCount: number;
  criticalAlertsCount: number;
  highAlertsCount: number;
  secureScorePct: number | null;
  complianceIssuesCount: number;
};

// ─── Metric Configuration ─────────────────────────────────────────────────────
const METRICS = [
  { key: "secureScorePct" as const, label: "Secure Score", unit: "%", color: "var(--chart-secure)", icon: Shield, lowerIsBetter: false, isPct: true, description: "Microsoft Secure Score percentage — measures overall security configuration posture across Identity, Devices, Apps, and Data." },
  { key: "riskyUsersCount" as const, label: "Risky Users", unit: "", color: "var(--chart-risk)", icon: Users, lowerIsBetter: true, isPct: false, description: "Users flagged by Azure AD Identity Protection with medium or high risk levels due to compromised credentials, leaked credentials, or anomalous sign-in patterns." },
  { key: "nonCompliantDevicesCount" as const, label: "Non-Compliant Devices", unit: "", color: "var(--chart-device)", icon: Smartphone, lowerIsBetter: true, isPct: false, description: "Devices failing one or more Intune compliance policies (e.g., missing encryption, outdated OS, no PIN, jailbroken)." },
  { key: "mfaCoveragePct" as const, label: "MFA Coverage", unit: "%", color: "var(--chart-mfa)", icon: CheckCircle, lowerIsBetter: false, isPct: true, description: "Percentage of enabled users registered for Multi-Factor Authentication. Target: ≥99% for all users." },
  { key: "criticalAlertsCount" as const, label: "Critical Alerts", unit: "", color: "var(--chart-critical)", icon: ShieldAlert, lowerIsBetter: true, isPct: false, description: "Active unresolved security alerts with Critical severity from Microsoft 365 Defender, Azure AD, and Intune." },
  { key: "highAlertsCount" as const, label: "High Alerts", unit: "", color: "var(--chart-high)", icon: AlertTriangle, lowerIsBetter: true, isPct: false, description: "Active unresolved security alerts with High severity across all integrated Microsoft 365 security services." },
  { key: "complianceIssuesCount" as const, label: "Compliance Issues", unit: "", color: "var(--chart-compliance)", icon: FileText, lowerIsBetter: true, isPct: false, description: "DLP policy violations, Insider Risk alerts, and Microsoft Purview compliance findings requiring attention." },
] as const;

const NOT_READ = "Not read";

/** A metric value for display; a reading that failed is said to be missing, not shown as 0. */
function fmtMetric(v: number | null | undefined, isPct: boolean): string {
  if (v === null || v === undefined) return NOT_READ;
  return isPct ? v.toFixed(1) : String(v);
}

const RANGES = [7, 30, 90];
const TREND_PILL = { faster: ["Improving", "good"], steady: ["Steady", "neutral"], slower: ["Slower", "warning"] } as const;

/** Alerts raised per week, each bar in the colour of that week's worst severity. */
function WeeklyBars({ weeks }: { weeks: WeekBucket[] }) {
  const max = Math.max(...weeks.map(w => w.count), 1);
  const day = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return (
    <>
      <svg className="week-bars" viewBox="0 0 560 120" preserveAspectRatio="none" role="img"
        aria-label={`Alerts per week, oldest first: ${weeks.map(w => w.count).join(", ")}`}>
        {weeks.map((w, i) => {
          const h = w.count === 0 ? 1 : Math.max(4, w.count / max * 112);
          return (
            <rect key={i} className={`week-${w.worst ?? "none"}`} x={10 + i * 46} width="30" y={120 - h} height={h} rx="3">
              <title>{`Week from ${day(w.start)}: ${w.count} alert${w.count === 1 ? "" : "s"}`}</title>
            </rect>
          );
        })}
      </svg>
      <div className="week-axis"><span>{day(weeks[0].start)}</span><span>Busiest week: {max === 1 && weeks.every(w => !w.count) ? 0 : max}</span><span>This week</span></div>
    </>
  );
}

export function TrendsPage({ triggeredAlerts = [] }: { triggeredAlerts?: TriggeredAlert[] }) {
  const [snapshots, setSnapshots] = useState<TrendSnapshot[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [timeRange, setTimeRange] = useState<number>(30);
  const [showTable, setShowTable] = useState(false);

  useEffect(() => {
    let active = true;
    const fetchTrends = async () => {
      try {
        const res = await apiFetch(`${apiBase}/api/dashboard/trends`);
        if (!res.ok) throw new Error("Failed to load trends data");
        const data = await res.json();
        if (active) { setSnapshots(data); setLoading(false); }
      } catch (err: any) {
        if (active) { setError(err.message); setLoading(false); }
      }
    };
    fetchTrends();
    return () => { active = false; };
  }, []);

  // A window holding fewer than two snapshots cannot be plotted. Substituting
  // the last two silently — which is what this used to do — draws a line
  // labelled "7 days" out of data captured outside those 7 days. selectTrendWindow
  // reports when it fell back so every place that states the range can say so.
  const { items: filteredSnapshots, usingFallback } = useMemo(
    () => selectTrendWindow(snapshots, timeRange, s => s.capturedAt),
    [snapshots, timeRange]);

  const reversedSnapshots = useMemo(() => [...filteredSnapshots].reverse(), [filteredSnapshots]);

  // ─── Computed analytics ───────────────────────────────────────────────────────
  const latest = filteredSnapshots[filteredSnapshots.length - 1];
  const oldest = filteredSnapshots[0];
  const previous = filteredSnapshots.length > 1 ? filteredSnapshots[filteredSnapshots.length - 2] : null;

  const getDelta = (cur: number | null | undefined, prev: number | null | undefined) => {
    if (cur == null || prev == null || prev === cur) return { diff: 0, pctChange: 0 };
    const diff = cur - prev;
    const pctChange = prev !== 0 ? (diff / prev) * 100 : diff > 0 ? 100 : -100;
    return { diff, pctChange };
  };

  const getPeriodDelta = (cur: number | null | undefined, old: number | null | undefined) => {
    if (cur == null || old == null) return { diff: 0, pctChange: 0 };
    const diff = cur - old;
    const pctChange = old !== 0 ? (diff / old) * 100 : diff > 0 ? 100 : diff < 0 ? -100 : 0;
    return { diff, pctChange };
  };

  // ─── Auto-generated insights ──────────────────────────────────────────────────
  const insights = useMemo(() => {
    if (!latest || !oldest || filteredSnapshots.length < 2) return [];
    const result: { type: "good" | "warning" | "critical" | "info"; text: string }[] = [];

    // Secure Score
    const ssNow = latest.secureScorePct, ssThen = oldest.secureScorePct;
    if (ssNow != null && ssThen != null) {
      const ssDelta = getPeriodDelta(ssNow, ssThen);
      if (ssDelta.diff > 0) result.push({ type: "good", text: `Secure Score improved by ${ssDelta.diff.toFixed(1)} points over the selected period (${ssThen.toFixed(1)}% → ${ssNow.toFixed(1)}%).` });
      else if (ssDelta.diff < 0) result.push({ type: "critical", text: `Secure Score declined by ${Math.abs(ssDelta.diff).toFixed(1)} points over the selected period (${ssThen.toFixed(1)}% → ${ssNow.toFixed(1)}%). Review recent security configuration changes.` });
    }

    // Risky Users
    const ruDelta = getPeriodDelta(latest.riskyUsersCount, oldest.riskyUsersCount);
    if (latest.riskyUsersCount > 0 && ruDelta.diff > 0) result.push({ type: "critical", text: `Risky users increased by ${ruDelta.diff} (${ruDelta.pctChange > 0 ? "+" : ""}${ruDelta.pctChange.toFixed(0)}%). Investigate Identity Protection findings and enforce password resets.` });
    else if (latest.riskyUsersCount === 0) result.push({ type: "good", text: "No risky users detected — Identity Protection posture is clean." });

    // MFA
    const mfa = latest.mfaCoveragePct;
    if (mfa == null) result.push({ type: "info", text: "MFA coverage could not be read at the last collection. Check Collection Health for the reason." });
    else if (mfa < 95) result.push({ type: "warning", text: `MFA coverage is at ${mfa.toFixed(1)}%, below the recommended 95% threshold. ${(100 - mfa).toFixed(1)}% of users remain unprotected.` });
    else if (mfa >= 99) result.push({ type: "good", text: `MFA coverage is at ${mfa.toFixed(1)}% — excellent coverage across the organisation.` });

    // Device compliance
    if (latest.nonCompliantDevicesCount > 5) result.push({ type: "warning", text: `${latest.nonCompliantDevicesCount} devices are non-compliant. Review Intune compliance policies and enforce remediation.` });
    else if (latest.nonCompliantDevicesCount === 0) result.push({ type: "good", text: "All managed devices are compliant with Intune policies." });

    // Critical alerts trend
    if (latest.criticalAlertsCount > 0) result.push({ type: "critical", text: `${latest.criticalAlertsCount} critical alert${latest.criticalAlertsCount > 1 ? "s" : ""} currently active. Immediate investigation recommended.` });

    // Data coverage — state what is actually plotted, not what was requested.
    result.push(usingFallback
      ? { type: "warning", text: `Not enough history for the last ${timeRange} days — showing the ${filteredSnapshots.length} most recent snapshots instead, which fall outside that window. Trend figures below cover only that shorter span.` }
      : { type: "info", text: `Showing ${filteredSnapshots.length} data points over ${timeRange} days. One snapshot is captured per collection cycle (15 minutes by default).` });

    return result;
  }, [filteredSnapshots, latest, oldest, timeRange, usingFallback]);

  // ─── Export CSV ────────────────────────────────────────────────────────────────
  const exportCsv = () => {
    if (!filteredSnapshots.length) return;
    const headers = ["Date", ...METRICS.map(m => m.label)].join(",");
    const rows = filteredSnapshots.map(s =>
      [s.capturedAt.substring(0, 10), ...METRICS.map(m => s[m.key] ?? "")].join(",")
    );
    const csv = [headers, ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.setAttribute("href", url);
    // MSP mode: the client's name leads the filename, as on every other export.
    a.setAttribute("download", clientFileName(`vigil365-trends-${timeRange}days-${new Date().toISOString().slice(0,10)}.csv`));
    a.click();
    window.URL.revokeObjectURL(url);
  };

  // Snapshots whose reading failed are left out of the line rather than drawn at 0.
  const toChartData = (key: keyof TrendSnapshot) => filteredSnapshots
    .filter(s => s[key] !== null)
    .map(s => ({ date: s.capturedAt.substring(0, 10), value: s[key] as number }));

  // ─── Loading state ────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="page">
        <div data-inline-style="inline-fec3619ed0"><LoadingSkeleton type="card" /></div>
        {/* One slot per metric, derived — a hardcoded five made the layout jump
            when the seven real tiles arrived. */}
        <div className="kpi-row">{METRICS.map(m => <LoadingSkeleton key={m.key} type="kpi" />)}</div>
        <div data-inline-style="inline-321d1ea5c6"><LoadingSkeleton type="card" /></div>
        <div className="mid-row" data-inline-style="inline-b034d55537"><LoadingSkeleton type="card" /><LoadingSkeleton type="card" /><LoadingSkeleton type="card" /></div>
      </div>
    );
  }

  if (error) return <div className="page"><InlineError title="Failed to load Trends" message={error} /></div>;

  if (snapshots.length === 0) {
    return (
      <div className="page">
        <Card title="Trends & History">
          <StateMessage type="empty" title="No history yet" message="Run a collection cycle to capture the first trend snapshot. Historical data is captured automatically on each cycle." icon={<TrendingUp size={32} color="var(--color-muted)"/>} />
        </Card>
      </div>
    );
  }

  // ─── Board figures ────────────────────────────────────────────────────────────
  const scoreFirst = filteredSnapshots.find(s => s.secureScorePct !== null)?.secureScorePct ?? null;
  const scoreNow = latest?.secureScorePct ?? null;
  const scoreMove = scoreFirst === null || scoreNow === null ? null : Math.round((scoreNow - scoreFirst) * 10) / 10;
  const alertMove = volumeChangePct(triggeredAlerts, timeRange);
  const resolve = overallMttr(triggeredAlerts, timeRange);
  const openNow = triggeredAlerts.filter(a => a.status !== "resolved" && a.status !== "auto_resolved").length;
  const bySeverity = resolutionBySeverity(triggeredAlerts, timeRange);
  const alertsFrom = completeSince(triggeredAlerts);
  const signed = (n: number, unit = "") => `${n > 0 ? "+" : ""}${n}${unit}`;

  // ─── Helper components ────────────────────────────────────────────────────────
  const KpiCard = ({ metric }: { metric: typeof METRICS[number] }) => {
    const cur = latest?.[metric.key] as number | null | undefined;
    const prev = previous?.[metric.key] as number | null | undefined;
    const periodOld = oldest?.[metric.key] as number | null | undefined;
    const { diff } = getDelta(cur, prev);
    const periodDelta = getPeriodDelta(cur, periodOld);
    const improving = metric.lowerIsBetter ? diff <= 0 : diff >= 0;
    const periodImproving = metric.lowerIsBetter ? periodDelta.diff <= 0 : periodDelta.diff >= 0;
    const ArrowIcon = diff > 0 ? TrendingUp : diff < 0 ? TrendingDown : Minus;
    const dirColor = diff === 0 ? "var(--color-muted)" : improving ? "var(--pill-good-fg)" : "var(--pill-err-fg)";
    // Colour by meaning (better/worse), not raw sign — a fall in a lower-is-better
    // metric still reads as good. Classes carry the hue so no inline style is needed.
    const deltaCls = diff === 0 ? "trends-delta-flat" : improving ? "trends-delta-better" : "trends-delta-worse";
    const periodCls = periodDelta.diff === 0 ? "trends-delta-flat" : periodImproving ? "trends-delta-better" : "trends-delta-worse";

    return (
      <div className="trends-kpi-card" title={metric.description}>
        <div className="trends-kpi-head">
          {/* Design signature: a dot mark carries the metric's colour instead
              of an icon tile. The hue comes from the --chart-* palette, keyed by
              the metric's data-metric attribute (CSP forbids an inline background). */}
          <span className="trends-kpi-dot" data-metric={metric.key} aria-hidden="true" />
          <span data-inline-style="inline-7b438bee7b">{metric.label}</span>
        </div>
        <div data-inline-style="inline-228481f666">
          {fmtMetric(cur, metric.isPct)}{cur != null && metric.unit && <span data-inline-style="inline-a02a17fba3">{metric.unit}</span>}
        </div>
        <div data-inline-style="inline-a93a24d0aa">
          <ArrowIcon size={14} color={dirColor} />
          <span className={deltaCls}>
            {diff === 0 ? "No change" : `${diff > 0 ? "+" : ""}${metric.isPct ? diff.toFixed(1) : diff}`}
          </span>
          {/* Snapshots are one collection cycle apart (~15 min by default), so
              this is the most recent sample-to-sample move, not a trend. Saying
              "vs previous" invited reading normal jitter as direction. */}
          <span data-inline-style="inline-26de0ebb15" title="Change since the previous snapshot — one collection cycle, not a trend">
            vs last snapshot
          </span>
        </div>
        <div className="trends-kpi-period">
          <span className={periodCls}>
            {periodDelta.diff === 0 ? "Flat" : `${periodDelta.diff > 0 ? "+" : ""}${periodDelta.pctChange.toFixed(1)}%`}
          </span> over {timeRange}d
        </div>
      </div>
    );
  };

  const InsightRow = ({ insight }: { insight: { type: string; text: string } }) => {
    const iconMap: Record<string, React.ReactNode> = {
      good: <CheckCircle size={14} color="var(--pill-good-fg)" />,
      warning: <AlertTriangle size={14} color="var(--sev-medium)" />,
      critical: <ShieldAlert size={14} color="var(--sev-critical)" />,
      info: <Info size={14} color="var(--accent-light)" />,
    };
    return (
      <div className={`trends-insight trends-insight--${insight.type}`}>
        <span className="trends-insight-ico">{iconMap[insight.type]}</span>
        <span>{insight.text}</span>
      </div>
    );
  };

  return (
    <div className="page trends-page">

      {/* ─── Report Header (visible always, styled for print) ─── */}
      <div className="trends-report-header print-only" data-inline-style="inline-6e22c58a7a">
        <h1 data-inline-style="inline-4ab7779bc6">Vigil365 — Security Trends & History Report</h1>
        <p data-inline-style="inline-f0d87d4de4">
          Generated {new Date().toLocaleDateString("en-GB", { weekday: "long", year: "numeric", month: "long", day: "numeric" })} · Period: {usingFallback ? `${filteredSnapshots.length} most recent snapshots (insufficient history for ${timeRange} days)` : `Last ${timeRange} days`} · {filteredSnapshots.length} data points
        </p>
      </div>

      <HeaderSlot>
        <button onClick={exportCsv} className="btn-export" title="Export all trend data as CSV">
          <Download size={14} /> Export CSV
        </button>
      </HeaderSlot>

      {/* Matches the "Trends" board. Reopened alerts are not counted anywhere, so the fourth tile is what is still open
          (docs/PIXEL_MATCH_PLAN.md). */}
      <div className="kpi-row kpi-row-4 no-print">
        <KpiTile label={`Secure score change ${timeRange}d`} value={scoreMove === null ? "—" : signed(scoreMove, " pts")}
          tone={scoreMove === null || scoreMove === 0 ? "neutral" : scoreMove > 0 ? "good" : "error"}/>
        <KpiTile label={`Alerts change ${timeRange}d`} value={alertMove === null ? "—" : signed(alertMove, "%")}
          tone={alertMove === null || alertMove === 0 ? "neutral" : alertMove < 0 ? "good" : "warning"}
          sub={alertMove === null ? "no earlier period to compare" : undefined}/>
        <KpiTile label="Mean time to resolve" value={fmtHours(resolve.hours)} sub={resolve.n === 0 ? `none resolved in ${timeRange} days` : undefined}/>
        <KpiTile label="Still open" value={openNow} tone={openNow > 0 ? "warning" : "neutral"}/>
      </div>

      <div className="two-col no-print">
        <Card title={`Secure score — ${timeRange} days`}
          action={
            <div className="ui-segtabs" role="group" aria-label="Period">
              {RANGES.map(days => (
                <button key={days} type="button" aria-pressed={timeRange === days} onClick={() => setTimeRange(days)}
                  className={`ui-segtab${timeRange === days ? " active" : ""}`}>{days}d</button>
              ))}
            </div>
          }>
          <div className="trend-chart"><LineChart data={toChartData("secureScorePct")} color="var(--accent)" /></div>
          {usingFallback && <p className="map-note">Not enough history for {timeRange} days: this shows the {filteredSnapshots.length} most recent readings.</p>}
        </Card>
        <Card title="Alert volume — weekly"><WeeklyBars weeks={weeklyVolume(triggeredAlerts)}/></Card>
      </div>

      <Card title="Resolution time by severity" className="no-print" action={<span className="card-note">Lower is better · vs previous {timeRange} days</span>}>
        <div className="tbl-wrap">
          <table className="data-tbl" aria-label="Resolution time by severity">
            <thead><tr><th scope="col">Severity</th><th scope="col">Resolved {timeRange}d</th><th scope="col">Mean now</th><th scope="col">Mean before</th><th scope="col">Trend</th></tr></thead>
            <tbody>
              {bySeverity.map(r => (
                <tr key={r.severity}>
                  <td><SevMark level={r.severity}/></td>
                  <td>{r.resolved}</td>
                  <td>{fmtHours(r.mttrHours)}</td>
                  <td>{fmtHours(r.prevHours)}</td>
                  <td>{r.trend ? <Badge label={TREND_PILL[r.trend][0]} tone={TREND_PILL[r.trend][1]}/> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {alertsFrom > 0 && (
        <p className="pp-muted pp-note no-print">Vigil365 loads the newest 500 alerts, so alert figures before {fmtDate(new Date(alertsFrom).toISOString())} are incomplete.</p>
      )}

      <div className="ov-more-hdr no-print"><span>More detail</span></div>
      <div className="posture-toolbar no-print">
        <span className="posture-read">{filteredSnapshots.length} readings · last {latest?.capturedAt ? fmtDate(latest.capturedAt) : "—"}</span>
        <button onClick={() => window.print()} className="btn-export" title="Print or save as PDF"><Printer size={13} /> Print report</button>
      </div>

      {/* ─── Executive Summary KPI Row ─── */}
      <div className="trends-kpi-grid">
        {METRICS.map(m => <KpiCard key={m.key} metric={m} />)}
      </div>

      {/* ─── Risk Metrics Grid ─── */}
      <h3 data-inline-style="inline-004b7689b0">
        <Activity size={16} color="var(--color-primary)" /> Risk & Compliance Metrics
      </h3>
      <div className="trends-chart-grid">
        {METRICS.slice(1).map(m => (
          <div key={m.key} className="trends-chart-card">
            <div className="trends-chart-head">
              <div className="trends-chart-labelwrap">
                <div className="trends-chart-dot" data-metric={m.key} />
                <span className="trends-chart-labeltxt">{m.label}</span>
              </div>
              <div data-inline-style="inline-360f4d7d08">
                <span data-inline-style="inline-3c624a053a">
                  {fmtMetric(latest?.[m.key] as number | null | undefined, m.isPct)}
                </span>
                {m.unit && latest?.[m.key] != null && <span data-inline-style="inline-af7da65b76">{m.unit}</span>}
              </div>
            </div>
            <p data-inline-style="inline-63b7e5b6b6">{m.description}</p>
            <div data-inline-style="inline-367739a4c5">
              <LineChart data={toChartData(m.key)} color={m.color} />
            </div>
          </div>
        ))}
      </div>

      {/* ─── Automated Insights ─── */}
      <h3 data-inline-style="inline-004b7689b0">
        <Info size={16} color="var(--color-primary)" /> Automated Insights
      </h3>
      <div className="trends-insights">
        {insights.map((insight, i) => <InsightRow key={i} insight={insight} />)}
      </div>

      {/* ─── Historical Data Table ─── */}
      <div className="no-print">
        <button onClick={() => setShowTable(!showTable)}
          className={`trends-hist-toggle${showTable ? " is-open" : ""}`}>
          {showTable ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          Historical Data Table ({filteredSnapshots.length} records)
        </button>
      </div>
      {showTable && (
        <div data-inline-style="inline-94a4ef55d7">
          <table className="trends-hist-tbl">
            <thead>
              <tr>
                <th scope="col">Date</th>
                {METRICS.map(m => <th key={m.key} scope="col">{m.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {reversedSnapshots.map((s, i) => (
                <tr key={s.id}>
                  <td>{fmtDate(s.capturedAt)}</td>
                  {METRICS.map(m => {
                    const val = s[m.key] as number | null;
                    const prevRow = i < reversedSnapshots.length - 1 ? reversedSnapshots[i + 1] : null;
                    const prevVal = prevRow ? prevRow[m.key] as number | null : null;
                    const diff = val !== null && prevVal !== null ? val - prevVal : 0;
                    const improving = diff === 0 ? null : m.lowerIsBetter ? diff < 0 : diff > 0;
                    return (
                      <td key={m.key}>
                        <span className="trends-hist-val">{fmtMetric(val, m.isPct)}{val !== null && m.unit}</span>
                        {diff !== 0 && (
                          <span className={`trends-hist-diff ${improving ? "is-better" : "is-worse"}`}>
                            {diff > 0 ? "▲" : "▼"}{m.isPct ? Math.abs(diff).toFixed(1) : Math.abs(diff)}
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ─── Print-only data table (always included in PDF) ─── */}
      <div className="print-only" data-inline-style="inline-6e22c58a7a">
        <h3 data-inline-style="inline-cb5894d92d">Historical Data</h3>
        <table className="trends-print-tbl">
          <thead>
            <tr>
              <th scope="col">Date</th>
              {METRICS.map(m => <th key={m.key} scope="col">{m.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {reversedSnapshots.slice(0, 30).map((s) => (
              <tr key={s.id}>
                <td>{fmtDate(s.capturedAt)}</td>
                {METRICS.map(m => (
                  <td key={m.key}>
                    {fmtMetric(s[m.key] as number | null, m.isPct)}{s[m.key] !== null && m.unit}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
