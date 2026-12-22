// @vitest-environment jsdom
import React from "react";
import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ServiceHealthPage } from "./ServiceHealthPage";
import { matchSvcIssue, serviceStatuses } from "../components/ServiceHealthGrid";

const issue = (title: string, severity: string, detectedAt: string) => ({ title, severity, detectedAt });
const health = { total: 3, issues: [
  issue("Microsoft Teams: Messages are delayed", "Medium", "2026-12-20T08:00:00Z"),
  issue("Exchange Online: Outlook add-in for Teams fails", "High", "2026-12-19T08:00:00Z"),
  issue("Power BI: Reports load slowly", "Medium", "2026-12-18T08:00:00Z"),
] };
// Clickable rows carry the button role, so read them from the table body.
const rows = () => [...screen.getAllByRole("table")[0].querySelectorAll("tbody tr")];

describe("service matching", () => {
  it("goes by the service Microsoft named, not words in the title", () => {
    expect(matchSvcIssue("Exchange Online", health.issues[1].title)).toBe(true);
    expect(matchSvcIssue("Microsoft Teams", health.issues[1].title)).toBe(false);
    expect(matchSvcIssue("Microsoft Entra", "Microsoft Defender for Identity: Sensors offline")).toBe(false);
  });
  it("adds a service outside the fixed list when it has an issue", () => {
    const all = serviceStatuses(health.issues);
    expect(all).toHaveLength(9);
    expect(all.at(-1)).toMatchObject({ name: "Power BI", status: "Advisory" });
  });
});

describe("ServiceHealthPage", () => {
  it("lists incidents before advisories, and filters by type", () => {
    render(<ServiceHealthPage serviceHealth={health}/>);
    expect(rows()[0]).toHaveTextContent(/Outlook add-in for Teams fails.*Exchange Online.*Incident/);
    fireEvent.change(screen.getByLabelText("Filter by type"), { target: { value: "Advisory" } });
    expect(rows()).toHaveLength(2);
  });
  it("does not claim services are fine when the data hasn't loaded", () => {
    render(<ServiceHealthPage serviceHealth={null}/>);
    expect(screen.getAllByText(/current status is unknown/).length).toBeGreaterThan(0);
    expect(screen.getByText("Incidents").parentElement).toHaveTextContent("—");
  });
});
