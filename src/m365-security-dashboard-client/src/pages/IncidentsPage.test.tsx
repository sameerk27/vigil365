// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IncidentsPage } from "./IncidentsPage";
import type { SecurityAlert } from "../services/types";

const alert = (id: number, isResolved: boolean) => ({
  id, alertType: "MfaStatus", service: "EntraId", severity: "High", title: `Alert ${id}`,
  detectedAt: "2026-11-01T00:00:00Z", lastUpdatedAt: "2026-11-01T00:00:00Z", isResolved,
}) as unknown as SecurityAlert;

describe("IncidentsPage", () => {
  it("counts only open alerts in the tile that says unresolved", () => {
    const { container } = render(
      <IncidentsPage alerts={[alert(1, false), alert(2, true), alert(3, true)]} alertsTotal={3}
        serviceHealth={null} defenderAlerts={null} securityIncidents={null} onAlertClick={vi.fn()}/>
    );
    expect(container.textContent).toMatch(/HIGH ALERTS\s*1\s*High severity, unresolved/);
  });

  const queue = () => within(screen.getByRole("region", { name: "Alert queue" }));
  // A clickable row has the button role, so rows are read from the table itself.
  const titles = () => [...screen.getByRole("region", { name: "Alert queue" }).querySelectorAll("tbody tr")].map(r => r.children[1].textContent);
  const show = (alerts: SecurityAlert[], serviceHealth: any = null, onAlertClick = vi.fn(), total = alerts.length) =>
    render(<IncidentsPage alerts={alerts} alertsTotal={total} serviceHealth={serviceHealth} defenderAlerts={null} securityIncidents={null} onAlertClick={onAlertClick}/>);

  it("lists each Microsoft service issue once", async () => {
    const mail = { ...alert(1, false), service: "ExchangeOnline", alertType: "MailFlowIssue", externalId: "EX1", title: "Exchange issue: Slow mail" } as SecurityAlert;
    const stored = [
      { ...alert(2, false), service: "ServiceHealth", severity: "Medium", externalId: "EX1", title: "Exchange Online: Slow mail" },
      { ...alert(3, false), service: "ServiceHealth", severity: "Medium", externalId: "TM1", title: "Microsoft Teams: Calls drop" },
    ] as SecurityAlert[];
    const open = vi.fn();
    show([mail, ...stored], { total: 2, issues: stored.map(a => ({ id: a.id, externalId: a.externalId, title: a.title, severity: a.severity, detectedAt: a.detectedAt })) }, open);
    expect(titles()).toEqual(["Exchange issue: Slow mail", "Microsoft Teams: Calls drop"]);
    // The advisory still opens the stored alert, so it can be assigned and noted.
    await userEvent.click(screen.getByText("Microsoft Teams: Calls drop"));
    expect(open).toHaveBeenCalledWith(stored[1]);
    await userEvent.click(screen.getByText("Advisories (2)"));
    expect(titles()).toHaveLength(2);
  });

  it("still lists service issues when the service health panel failed to load", () => {
    show([{ ...alert(2, false), service: "ServiceHealth", title: "Microsoft Teams: Calls drop" } as SecurityAlert]);
    expect(titles()).toEqual(["Microsoft Teams: Calls drop"]);
  });

  describe("Defender items collected as well as read live", () => {
    const stored = (id: number, alertType: string, externalId: string, extra = {}) =>
      ({ ...alert(id, false), service: "DefenderXdr", alertType, externalId, title: `Stored ${externalId}`, ...extra }) as SecurityAlert;
    const live: any = { configured: true, total: 1, alerts: [{ id: "da1", title: "Live da1", severity: "high", status: "new", createdDateTime: "2026-11-01T00:00:00Z" }] };
    const incidents: any = { configured: true, total: 1, incidents: [{ id: "7", displayName: "Live 7", severity: "high", status: "active", createdDateTime: "2026-11-01T00:00:00Z" }] };
    const render2 = (alerts: SecurityAlert[]) => render(<IncidentsPage alerts={alerts} alertsTotal={alerts.length} serviceHealth={null}
      defenderAlerts={live} securityIncidents={incidents} onAlertClick={vi.fn()}/>);

    it("lists each one once, and keeps every copy on its own tab", async () => {
      render2([stored(1, "Alert", "da1"), stored(2, "Incident", "7"), stored(3, "MalwareDetection", "da9")]);
      expect(titles().sort()).toEqual(["Live 7", "Live da1", "Stored da9"]);
      await userEvent.click(screen.getByText("Vigil365 (3)"));
      expect(titles()).toHaveLength(3);
      await userEvent.click(screen.getByText("Defender (1)"));
      expect(titles()).toEqual(["Live da1"]);
    });

    it("shows the stored copy when someone has triaged it", () => {
      render2([stored(1, "Alert", "da1", { assignedTo: "ana@x.test" }), stored(2, "Incident", "7", { disposition: "escalated" })]);
      expect(titles().sort()).toEqual(["Stored 7", "Stored da1"]);
    });
  });

  it("starts worst first and sorts by a clicked column", async () => {
    show([{ ...alert(1, false), severity: "Low", title: "B" }, { ...alert(2, false), title: "C" }, { ...alert(3, false), severity: "Critical", title: "D" }] as SecurityAlert[]);
    expect(titles()).toEqual(["D", "C", "B"]);
    await userEvent.click(queue().getByRole("button", { name: "Alert" }));
    expect(titles()).toEqual(["B", "C", "D"]);
  });

  it("says when more alerts are open than are listed, and not because of resolved ones", () => {
    const { container, unmount } = show([alert(1, false)], null, vi.fn(), 1200);
    expect(container.textContent).toContain("Showing the newest 1 of 1,200 open alerts.");
    unmount();
    expect(show([alert(1, false), alert(2, true)], null, vi.fn(), 1).container.textContent).not.toContain("Showing the newest");
  });
});
