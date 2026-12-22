// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { UserManagementPage } from "./UserManagementPage";
import { AuthContext, setEditionMode } from "../services/api";
import { mockApi } from "../test/apiMock";

const admin = { email: "admin@x.test", name: "Admin", role: "Admin" as const, isAdmin: true, canMutate: true };
const user = { email: "admin@x.test", displayName: "Admin", role: "Admin", createdAt: "2026-09-01T00:00:00Z", lastSeenAt: "2026-10-02T00:00:00Z" };
const entry = { id: 7, timestamp: "2026-10-02T08:00:00Z", actorEmail: "admin@x.test", action: "token.revoke", targetType: "api_token", targetId: "t1" };

const page = () => render(<AuthContext.Provider value={admin}><UserManagementPage/></AuthContext.Provider>);
const activityLog = () => screen.getByText("Activity Log").closest(".card") as HTMLElement;

beforeEach(() => setEditionMode("Single"));

describe("UserManagementPage load failures (cli-13)", () => {
  it("a failed activity-log read is an error with Retry, never 'No activity recorded yet.'", async () => {
    let fail = true;
    mockApi({
      "GET /api/tenants": { body: [] },
      "GET /api/tenants/assignments": { body: {} },
      "GET /api/api-tokens": { body: [] },
      "GET /api/admin/users": { body: [user] },
      "GET /api/admin/audit-log": () => fail ? { status: 500, body: {} } : { body: [entry] },
    });
    page();
    expect(await screen.findByText("Couldn't load the activity log")).toBeInTheDocument();
    expect(screen.queryByText("No activity recorded yet.")).toBeNull();
    // The users list loaded fine and is still shown.
    expect(screen.getByRole("cell", { name: user.email })).toBeInTheDocument();

    fail = false;
    await userEvent.click(within(activityLog()).getByRole("button", { name: /Retry/ }));
    expect(await screen.findByText("token.revoke")).toBeInTheDocument();
    expect(screen.queryByText("Couldn't load the activity log")).toBeNull();
  });

  it("an unreachable API is an error for the users and the activity log, not two empty lists", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    page();
    expect(await screen.findByText("Couldn't load the activity log")).toBeInTheDocument();
    expect(screen.getByText("Couldn't load users")).toBeInTheDocument();
    expect(screen.queryByText("No activity recorded yet.")).toBeNull();
    expect(screen.queryByText("No users yet.")).toBeNull();
  });
});

describe("UserManagementPage audit export", () => {
  const routes = (exportReply: { headers?: Record<string, string> }) => ({
    "GET /api/tenants": { body: [] },
    "GET /api/tenants/assignments": { body: {} },
    "GET /api/api-tokens": { body: [] },
    "GET /api/admin/users": { body: [user] },
    "GET /api/admin/audit-log": { body: [entry] },
    "GET /api/admin/audit-log/export": { body: "Id\n", ...exportReply },
  });

  it("says when the export holds only the newest entries", async () => {
    const toasts: { message: string; type?: string }[] = [];
    const { registerToastHandler } = await import("../services/toast");
    registerToastHandler(t => toasts.push(t));
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} }));
    mockApi(routes({ headers: { "X-Vigil-Export-Total": "150000", "X-Vigil-Export-Rows": "100000" } }));
    page();

    await userEvent.click(await screen.findByRole("button", { name: "Export CSV" }));

    await vi.waitFor(() => expect(toasts.at(-1)?.message).toMatch(/newest 100,000 of 150,000 entries/));
    expect(toasts.at(-1)?.type).toBe("info");
  });
});

describe("UserManagementPage headline figures", () => {
  it("counts roles and active tokens, and marks an invited user who hasn't signed in", async () => {
    mockApi({
      "GET /api/tenants": { body: [] },
      "GET /api/tenants/assignments": { body: {} },
      "GET /api/api-tokens": { body: [
        { id: "t1", name: "SIEM", prefix: "a", scopes: "alerts:read", createdAt: "2026-09-01T00:00:00Z" },
        { id: "t2", name: "Old", prefix: "b", scopes: "alerts:read", createdAt: "2025-09-01T00:00:00Z", expiresAt: "2026-01-01T00:00:00Z" },
      ] },
      "GET /api/admin/users": { body: [user, { ...user, email: "new@x.test", displayName: "New", role: "Analyst", lastSeenAt: "0001-01-01T00:00:00+00:00" }] },
      "GET /api/admin/audit-log": { body: [entry] },
    });
    page();
    expect(within(await screen.findByRole("row", { name: /new@x\.test/ })).getByText("Invited")).toBeInTheDocument();
    expect(screen.getByText("App users").parentElement).toHaveTextContent("21 not signed in yet");
    expect(screen.getByText("Analysts").parentElement).toHaveTextContent("1");
    await vi.waitFor(() => expect(screen.getByText("API tokens").parentElement).toHaveTextContent(/^API tokens1$/));

    await userEvent.type(screen.getByLabelText("Search the activity log"), "nothing");
    expect(screen.getByText(/No entries match these filters/)).toBeInTheDocument();
  });
});

describe("UserManagementPage activity log", () => {
  it("hides routine clean-up until asked, and shows 25 entries at a time", async () => {
    const people = Array.from({ length: 30 }, (_, i) => ({ ...entry, id: 100 + i }));
    mockApi({
      "GET /api/tenants": { body: [] }, "GET /api/tenants/assignments": { body: {} }, "GET /api/api-tokens": { body: [] },
      "GET /api/admin/users": { body: [user] },
      "GET /api/admin/audit-log": { body: [{ ...entry, id: 1, actorEmail: "system", action: "retention.prune" }, ...people] },
    });
    page();
    expect(await within(activityLog()).findByText("30 of 31")).toBeInTheDocument();
    const rows = () => within(activityLog()).getAllByRole("row").length - 1;
    expect(rows()).toBe(25);
    expect(within(activityLog()).queryByText("retention.prune")).toBeNull();
    await userEvent.click(within(activityLog()).getByRole("button", { name: "Show more" }));
    expect(rows()).toBe(30);
    await userEvent.selectOptions(within(activityLog()).getByLabelText("Filter the activity log"), "all");
    expect(within(activityLog()).getByText("retention.prune")).toBeInTheDocument();
  });
});
