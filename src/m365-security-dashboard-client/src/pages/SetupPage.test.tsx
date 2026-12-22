// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SetupPage } from "./SetupPage";
import { setEditionMode } from "../services/api";
import { mockApi } from "../test/apiMock";

const step = (key: string, label: string, done: boolean, page = "overview") => ({ key, label, done, hint: `Hint for ${label}.`, page });
const setupStatus = (collected: boolean) => ({ complete: false, completedCount: 2, totalCount: 3, steps: [
  step("graph", "Connect Microsoft Graph", true, "setup"), step("collection", "Run the first collection", collected), step("permissions", "Grant all required permissions", true),
] });
const graph = { configured: true, tenantId: "00000000-0000-0000-0000-00000000000a", clientId: "00000000-0000-0000-0000-00000000000b", hasSecret: false, hasCertificate: true, authMode: "certificate" };
const permissions = (status: string) => ({ hasRun: status !== "unknown", permissions: [
  { permission: "Policy.Read.All", features: ["Conditional Access"], status }, { permission: "Reports.Read.All", features: ["MFA status"], status: status === "missing" ? "granted" : status },
] });

beforeEach(() => setEditionMode("Single"));

describe("SetupPage", () => {
  it("does not tick permissions before anything has been collected", async () => {
    mockApi({ "GET /api/setup/status": { body: setupStatus(false) }, "GET /api/setup/graph": { body: graph }, "GET /api/setup/permissions": { body: permissions("unknown") } });
    render(<SetupPage/>);
    expect(await screen.findByText("1 of 3 complete")).toBeInTheDocument();
    expect(screen.getByText("Checked when the first collection finishes.")).toBeInTheDocument();
    expect(await screen.findByText("Not checked yet")).toBeInTheDocument();
  });

  it("lists missing permissions first", async () => {
    mockApi({ "GET /api/setup/status": { body: setupStatus(true) }, "GET /api/setup/graph": { body: graph }, "GET /api/setup/permissions": { body: permissions("missing") } });
    render(<SetupPage/>);
    const rows = within(await screen.findByRole("table")).getAllByRole("row").slice(1);
    expect(rows[0]).toHaveTextContent(/Policy\.Read\.All.*Missing/);
  });

  it("a certificate install can save without a client secret", async () => {
    const api = mockApi({ "GET /api/setup/status": { body: setupStatus(true) }, "GET /api/setup/graph": { body: graph }, "GET /api/setup/permissions": { body: permissions("granted") },
      "POST /api/setup/graph": { body: { saved: true, testOk: true } } });
    render(<SetupPage/>);
    await screen.findByText("Certificate");
    await userEvent.click(screen.getByRole("button", { name: "Save and test connection" }));
    expect(await screen.findByText(/connected to Microsoft Graph successfully/)).toBeInTheDocument();
    expect(api.calls.some(c => c.method === "POST" && c.path === "/api/setup/graph")).toBe(true);
  });

  it("a failed read is not shown as 'Not set up'", async () => {
    mockApi({ "GET /api/setup/graph": { status: 500, body: {} } });
    render(<SetupPage/>);
    expect(await screen.findByText("Couldn't read the current settings")).toBeInTheDocument();
    expect(screen.queryByText("Not set up")).toBeNull();
    expect(await screen.findByText("Couldn't load the checklist")).toBeInTheDocument();
  });
});
