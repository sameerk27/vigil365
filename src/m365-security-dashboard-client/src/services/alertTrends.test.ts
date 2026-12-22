import { describe, it, expect } from "vitest";
import { completeSince, fmtHours, overallMttr, resolutionBySeverity, volumeChangePct, weeklyVolume, TRIGGERED_CAP } from "./alertTrends";
import type { TriggeredAlert } from "./types";

const NOW = new Date("2026-12-22T12:00:00Z").getTime();
const ago = (days: number, hours = 0) => new Date(NOW - days * 86_400_000 + hours * 3_600_000).toISOString();
const alert = (severity: string, raisedDaysAgo: number, resolvedAfterHours?: number): TriggeredAlert => ({
  id: `${severity}-${raisedDaysAgo}-${resolvedAfterHours}`, policyId: "p", policyName: "Rule", severity, category: "identity", condition: "", metricValue: 1, threshold: 1,
  triggeredAt: ago(raisedDaysAgo), status: resolvedAfterHours === undefined ? "new" : "resolved",
  resolvedAt: resolvedAfterHours === undefined ? undefined : ago(raisedDaysAgo, resolvedAfterHours),
});

describe("alert trends", () => {
  it("counts alerts by week, oldest first, and marks each week with its worst severity", () => {
    const weeks = weeklyVolume([alert("low", 1), alert("Critical", 2), alert("medium", 8)], 3, NOW);
    expect(weeks.map(w => [w.count, w.worst])).toEqual([[0, null], [1, "medium"], [2, "critical"]]);
  });

  it("compares mean resolve time with the window before, by severity", () => {
    const rows = resolutionBySeverity([alert("high", 5, 2), alert("high", 6, 4), alert("high", 40, 6), alert("low", 3, 10), alert("low", 45, 10)], 30, NOW);
    expect(rows.find(r => r.severity === "high")).toMatchObject({ resolved: 2, mttrHours: 3, prevHours: 6, trend: "faster" });
    expect(rows.find(r => r.severity === "low")).toMatchObject({ resolved: 1, trend: "steady" });
    // Nothing resolved is unknown, not "0 hours".
    expect(rows.find(r => r.severity === "critical")).toMatchObject({ resolved: 0, mttrHours: null, prevHours: null, trend: null });
  });

  it("an unresolved alert never counts towards the mean", () => {
    expect(overallMttr([alert("high", 5, 2), alert("high", 5)], 30, NOW)).toEqual({ n: 1, hours: 2 });
  });

  it("gives no change figure when there is nothing to compare with, or the list was cut short", () => {
    expect(volumeChangePct([alert("high", 5), alert("high", 6), alert("high", 40)], 30, NOW)).toBe(100);
    expect(volumeChangePct([alert("high", 5)], 30, NOW)).toBeNull();
    const capped = Array.from({ length: TRIGGERED_CAP }, () => alert("low", 10));
    expect(completeSince(capped)).toBe(new Date(ago(10)).getTime());
    expect(volumeChangePct(capped, 30, NOW)).toBeNull();
  });

  it("writes short spans in minutes and long ones in days", () => {
    expect([fmtHours(null), fmtHours(0.5), fmtHours(6.42), fmtHours(60)]).toEqual(["—", "30m", "6.4h", "2.5d"]);
  });
});
