import type { TriggeredAlert } from "./types";

const DAY = 86_400_000;
const SEVERITIES = ["critical", "high", "medium", "low"] as const;
type Severity = typeof SEVERITIES[number];

/** GET /api/triggered-alerts returns the newest 500, so a busy tenant's list can start part-way through a window. */
export const TRIGGERED_CAP = 500;

export type WeekBucket = { start: Date; count: number; worst: Severity | null };
export type SeverityResolution = { severity: Severity; resolved: number; mttrHours: number | null; prevHours: number | null; trend: "faster" | "steady" | "slower" | null };

const at = (iso?: string | null) => iso ? new Date(iso).getTime() : NaN;
const sev = (a: TriggeredAlert) => a.severity.toLowerCase() as Severity;

/** The earliest moment the loaded alerts are complete from: all time, unless the list was cut at the cap. */
export function completeSince(alerts: TriggeredAlert[]): number {
  return alerts.length < TRIGGERED_CAP ? 0 : Math.min(...alerts.map(a => at(a.triggeredAt)));
}

export function weeklyVolume(alerts: TriggeredAlert[], weeks = 12, now = Date.now()): WeekBucket[] {
  return Array.from({ length: weeks }, (_, i) => {
    const start = now - (weeks - i) * 7 * DAY;
    const inWeek = alerts.filter(a => at(a.triggeredAt) > start && at(a.triggeredAt) <= start + 7 * DAY);
    return { start: new Date(start), count: inWeek.length, worst: SEVERITIES.find(s => inWeek.some(a => sev(a) === s)) ?? null };
  });
}

/** Alerts raised in the last `days`, against the `days` before. Null when either window is not fully loaded or there is nothing to compare with. */
export function volumeChangePct(alerts: TriggeredAlert[], days: number, now = Date.now()): number | null {
  if (completeSince(alerts) > now - 2 * days * DAY) return null;
  const between = (from: number, to: number) => alerts.filter(a => at(a.triggeredAt) > from && at(a.triggeredAt) <= to).length;
  const cur = between(now - days * DAY, now), prev = between(now - 2 * days * DAY, now - days * DAY);
  return prev === 0 ? null : Math.round((cur - prev) / prev * 100);
}

/** Mean hours from raised to resolved, for alerts resolved (by a person or automatically) in that window. */
function mttr(alerts: TriggeredAlert[], from: number, to: number): { n: number; hours: number | null } {
  const spans = alerts
    // An alert reopened by an older version still carries the time it was first resolved.
    .filter(a => (a.status === "resolved" || a.status === "auto_resolved") && at(a.resolvedAt) > from && at(a.resolvedAt) <= to && at(a.resolvedAt) >= at(a.triggeredAt))
    .map(a => (at(a.resolvedAt) - at(a.triggeredAt)) / 3_600_000);
  return { n: spans.length, hours: spans.length ? spans.reduce((x, y) => x + y, 0) / spans.length : null };
}

export const overallMttr = (alerts: TriggeredAlert[], days: number, now = Date.now()) => mttr(alerts, now - days * DAY, now);

export function resolutionBySeverity(alerts: TriggeredAlert[], days: number, now = Date.now()): SeverityResolution[] {
  return SEVERITIES.map(severity => {
    const mine = alerts.filter(a => sev(a) === severity);
    const cur = mttr(mine, now - days * DAY, now), prev = mttr(mine, now - 2 * days * DAY, now - days * DAY);
    // Within 10% either way is noise on the handful of alerts most tenants resolve in a month.
    const trend = cur.hours === null || prev.hours === null || prev.hours === 0 ? null
      : cur.hours < prev.hours * 0.9 ? "faster" : cur.hours > prev.hours * 1.1 ? "slower" : "steady";
    return { severity, resolved: cur.n, mttrHours: cur.hours, prevHours: prev.hours, trend };
  });
}

export function fmtHours(h: number | null): string {
  if (h === null) return "—";
  if (h < 1) return `${Math.max(1, Math.round(h * 60))}m`;
  return h < 48 ? `${h.toFixed(1)}h` : `${(h / 24).toFixed(1)}d`;
}
