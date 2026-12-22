// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import { EmailPage } from "./EmailPage";

const alert = (id: number, isResolved: boolean) => ({
  id, alertType: "MailFlowIssue", service: "ExchangeOnline", severity: "High", title: `Issue ${id}`,
  detectedAt: "2026-11-01T00:00:00Z", lastUpdatedAt: "2026-11-01T00:00:00Z", isResolved,
}) as never;

describe("EmailPage", () => {
  it("counts only open mail flow issues as active", () => {
    const { container } = render(<EmailPage alerts={[alert(1, false), alert(2, true), alert(3, true)]} emailProtection={null} onAlertClick={vi.fn()}/>);
    expect(container.textContent).toMatch(/Mail flow issues\s*1\s*Active delivery/);
  });

  it("shows a targeted user's alerts when their row is clicked", () => {
    Element.prototype.scrollIntoView = vi.fn();
    const mdo = (id: string, userPrincipalName: string) => ({ id, title: `Alert ${id}`, severity: "high", status: "new", category: "Phishing", createdDateTime: "2026-11-01T00:00:00Z", userPrincipalName });
    const data = { configured: true, total: 2, byCategory: { Phishing: 2 }, bySeverity: { high: 2 }, trend: [],
      alerts: [mdo("one", "finance@contoso.test"), mdo("two", "ceo@contoso.test")], topTargetedUsers: [{ user: "finance@contoso.test", count: 1 }] } as never;
    const { container, getByText } = render(<EmailPage alerts={[]} emailProtection={data} onAlertClick={vi.fn()}/>);
    fireEvent.click(getByText("finance@contoso.test"));
    expect(container.textContent).toContain("Alert one");
    expect(container.textContent).not.toContain("Alert two");
  });

  it("does not report zero alerts when Defender could not be read", () => {
    const data = { configured: true, error: "Permission missing.", total: 0, byCategory: {}, bySeverity: {}, alerts: [] } as never;
    const { container } = render(<EmailPage alerts={[]} emailProtection={data} onAlertClick={vi.fn()}/>);
    expect(container.textContent).toMatch(/Defender alerts\s*—/);
    expect(container.textContent).not.toContain("No Defender for Office 365 alerts");
  });
});
