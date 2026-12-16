// @vitest-environment jsdom
import React from "react";
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { TrendsPage } from "./TrendsPage";
import { mockApi } from "../test/apiMock";

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const snap = (capturedAt: string, secureScorePct: number | null, mfaCoveragePct: number | null) => ({
  id: capturedAt, capturedAt, riskyUsersCount: 1, mfaCoveragePct, nonCompliantDevicesCount: 2,
  criticalAlertsCount: 0, highAlertsCount: 1, secureScorePct, complianceIssuesCount: 0,
});

describe("TrendsPage", () => {
  it("shows a reading that failed as not read, never as 0%", async () => {
    mockApi({ "/api/dashboard/trends": { body: [snap(daysAgo(3), 60, 90), snap(daysAgo(2), 62, 91), snap(daysAgo(1), null, null)] } });

    render(<TrendsPage />);

    expect((await screen.findAllByText("Not read")).length).toBeGreaterThan(0);
    expect(screen.getByText(/MFA coverage could not be read at the last collection/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/(^|[^\d.])0(\.0)?%/);
    expect(document.body.textContent).not.toMatch(/Secure Score declined/);
  });
});
