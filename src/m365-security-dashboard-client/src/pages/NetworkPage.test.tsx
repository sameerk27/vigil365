// @vitest-environment jsdom
import React from "react";
import { describe, it, expect } from "vitest";
import { render, fireEvent, screen, within } from "@testing-library/react";
import { NetworkPage } from "./NetworkPage";

const data = {
  configured: true, total: 2, countries: 1, failures: 1, byCountry: [],
  recent: [
    { upn: "anna@x.test", app: "Teams", created: "2026-11-02T00:00:00Z", city: "Pune", country: "IN", success: true },
    { upn: "bilal@x.test", app: "Outlook", created: "2026-11-01T00:00:00Z", city: "Delhi", country: "IN", success: false },
  ],
} as never;

describe("NetworkPage sign-ins", () => {
  it("searches and filters by result", () => {
    render(<NetworkPage serviceHealth={null} signInLocations={data}/>);
    expect(screen.getByText("anna")).toBeTruthy();
    expect(screen.getByText("bilal")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Search sign-ins"), { target: { value: "pune" } });
    expect(screen.getByText("anna")).toBeTruthy();
    expect(screen.queryByText("bilal")).toBeNull();

    fireEvent.change(screen.getByLabelText("Search sign-ins"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Filter sign-ins by result"), { target: { value: "failed" } });
    expect(screen.queryByText("anna")).toBeNull();
    expect(screen.getByText("bilal")).toBeTruthy();
  });

  it("lists apps with failures first, and never calls an unloaded service status healthy", () => {
    render(<NetworkPage serviceHealth={null} signInLocations={data}/>);
    const rows = within(screen.getByRole("table", { name: "Sign-ins by app" })).getAllByRole("row").slice(1);
    expect(rows[0]).toHaveTextContent(/Outlook.*All failed/);
    expect(rows[1]).toHaveTextContent(/Teams.*No failures/);
    expect(screen.getByText(/current status is unknown/)).toBeInTheDocument();
    expect(screen.queryByText("No open issue")).toBeNull();
  });
});
