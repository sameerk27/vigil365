// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { RecommendationsPage } from "./RecommendationsPage";
import { setEditionMode } from "../services/api";
import { mockApi } from "../test/apiMock";

const rec = (id: string, title: string, severity: string, affectedCount: number) => ({
  id, category: "Identity", title, severity, affectedCount, whyItMatters: `Why ${title}.`, remediationSteps: ["Open the portal."],
  portalBladeName: "Entra", portalDeepLink: "https://entra.microsoft.com/",
});
const api = (over = {}) => ({
  "GET /api/recommendations": { body: [rec("r1", "Register MFA", "high", 12), rec("r2", "Review risky users", "critical", 2)] },
  "GET /api/dashboard/ca-gaps": { body: { configured: true, policyCount: 1, findings: [{ severity: "medium", title: "No device rule", detail: "d", recommendation: "Add one." }] } },
  "GET /api/dashboard/sharing-posture": { body: { configured: true, findings: [] } },
  ...over,
});
const rows = () => within(screen.getByRole("table")).getAllByRole("row").slice(1);

beforeEach(() => setEditionMode("Single"));

describe("RecommendationsPage", () => {
  it("lists every source in one table, most severe first, and sorts by header", async () => {
    mockApi(api());
    render(<RecommendationsPage/>);
    await screen.findByText("No device rule");
    expect(rows().map(r => r.textContent)).toEqual([
      expect.stringContaining("Review risky users"), expect.stringContaining("Register MFA"), expect.stringContaining("No device rule")]);
    fireEvent.click(screen.getByRole("button", { name: "Affected" }));
    expect(rows()[0]).toHaveTextContent("Register MFA");
  });

  it("opens a recommendation to show why it matters and how to fix it", async () => {
    mockApi(api());
    render(<RecommendationsPage/>);
    const toggle = await screen.findByRole("button", { name: "Register MFA" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Why Register MFA.")).toBeInTheDocument();
    expect(screen.getByText("Open the portal.")).toBeInTheDocument();
  });

  it("says when a source could not be read instead of implying nothing to fix", async () => {
    mockApi(api({ "GET /api/dashboard/ca-gaps": { status: 500, body: {} } }));
    render(<RecommendationsPage/>);
    expect(await screen.findByRole("note")).toHaveTextContent("Conditional Access gap analysis could not be read");
  });
});
