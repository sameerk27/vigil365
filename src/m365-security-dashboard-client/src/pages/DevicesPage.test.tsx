// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import { DevicesPage } from "./DevicesPage";

const alert = (id: number, deviceName: string, isResolved: boolean) => ({
  id, alertType: "NonCompliantDevice", service: "Intune", severity: "High", title: `Non-compliant device: ${deviceName}`, deviceName,
  detectedAt: "2026-11-01T00:00:00Z", lastUpdatedAt: "2026-11-01T00:00:00Z", isResolved,
}) as never;
const devices = (totalDevices: number) => ({ nonCompliant: 0, notCheckedIn: 0, totalDevices, compliancePct: 100, nonCompliantDevices: [], osBuckets: [] }) as never;

describe("DevicesPage", () => {
  it("leaves a resolved device off the non-compliant list", () => {
    const { container } = render(<DevicesPage devices={devices(2)} alerts={[alert(1, "PC-OPEN", false), alert(2, "PC-FIXED", true)]} mdeVulnerabilities={null} onAlertClick={vi.fn()}/>);
    expect(container.textContent).toContain("PC-OPEN");
    expect(container.textContent).not.toContain("PC-FIXED");
  });

  it("does not call an empty tenant compliant", () => {
    const { container } = render(<DevicesPage devices={devices(0)} alerts={[]} mdeVulnerabilities={null} onAlertClick={vi.fn()}/>);
    expect(container.textContent).toContain("No managed devices found");
    expect(container.textContent).not.toContain("All devices are compliant");
  });

  it("says the device total could not be read rather than inventing one", () => {
    const unread = { nonCompliant: 2, notCheckedIn: 0, totalDevices: null, compliancePct: null, nonCompliantDevices: [], osBuckets: [],
      notes: ["The total number of managed devices could not be read: permission denied."] } as never;
    const { container } = render(<DevicesPage devices={unread} alerts={[]} mdeVulnerabilities={null} onAlertClick={vi.fn()}/>);
    expect(container.textContent).toContain("Device total could not be read");
    expect(container.textContent).toContain("The total number of managed devices could not be read");
    expect(container.textContent).not.toContain("No managed devices found");
    expect(container.textContent).not.toMatch(/\d+(\.\d)?%/); // no compliance rate from a guessed total
  });

  it("adds up versions into one row per platform", () => {
    const mixed = { nonCompliant: 1, notCheckedIn: 0, totalDevices: 10, compliancePct: 90, nonCompliantDevices: [],
      osBuckets: [{ os: "Windows", version: "11", count: 5 }, { os: "macOS", version: "15", count: 2 }, { os: "Windows", version: "10", count: 3 }] } as never;
    const { getByText } = render(<DevicesPage devices={mixed} alerts={[]} mdeVulnerabilities={null} onAlertClick={vi.fn()}/>);
    const row = getByText("80%").closest("tr");
    expect(row?.textContent).toBe("Windows880%");
  });
});
