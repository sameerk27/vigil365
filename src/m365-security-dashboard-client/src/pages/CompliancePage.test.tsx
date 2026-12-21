// @vitest-environment jsdom
import React from "react";
import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { CompliancePage } from "./CompliancePage";

const none = { secureScore: null, overview: null, dlpAlerts: null, purview: null, mcasAlerts: null, insiderRisk: null, attackSimulation: null };

describe("CompliancePage", () => {
  it("shows areas with no data as not assessed, never as 0%", () => {
    render(<CompliancePage {...none}/>);
    expect(screen.getAllByText("Not assessed")).toHaveLength(6);
    expect(screen.getByText(/No control could be assessed yet/)).toBeInTheDocument();
    expect(screen.queryByText("0%")).toBeNull();
  });

  it("lists only assessed controls that fail, with what was found", () => {
    const secureScore = { configured: true, currentScore: 45, maxScore: 100, percentage: 45, trend: [] };
    const dlpAlerts = { configured: true, total: 0, bySeverity: {}, bySource: {}, alerts: [] };
    render(<CompliancePage {...none} secureScore={secureScore} dlpAlerts={dlpAlerts}/>);
    const rows = within(screen.getByRole("table")).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(1); // DLP passes; the other fourteen have no data
    expect(rows[0]).toHaveTextContent("Secure Score at 45%");
  });
});
