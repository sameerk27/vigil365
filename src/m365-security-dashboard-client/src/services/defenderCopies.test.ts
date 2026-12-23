import { describe, it, expect } from "vitest";
import { liveOnlyCount } from "./defenderCopies";
import type { SecurityAlert } from "./types";

const stored = (alertType: string, externalId: string, service = "DefenderXdr") => ({ service, alertType, externalId }) as SecurityAlert;

describe("liveOnlyCount", () => {
  it("counts only Defender items the collector has not stored", () => {
    const live = { alerts: [{ id: "da1" }, { id: "da2" }, { id: "da3" }], incidents: [{ id: "7" }, { id: "8" }] };
    expect(liveOnlyCount([stored("Alert", "da1"), stored("MalwareDetection", "da2"), stored("Incident", "7")], live)).toBe(2);
  });

  it("does not take an incident or another service's row for an alert with the same id", () => {
    expect(liveOnlyCount([stored("Incident", "7"), stored("Alert", "7", "EntraId")], { alerts: [{ id: "7" }], incidents: [] })).toBe(1);
  });
});
