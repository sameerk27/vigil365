// @vitest-environment jsdom
import React from "react";
import { describe, it, expect } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";
import { LicensesPage } from "./LicensesPage";

const licenses = {
  configured: true, totalPurchased: 110, totalConsumed: 96,
  skus: [{ name: "SPE_E5", purchased: 10, consumed: 10, available: 0 }, { name: "SPE_E3", purchased: 100, consumed: 86, available: 14 }],
  freeSkus: [{ name: "FLOW_FREE", consumed: 40 }],
};
const user = (i: number) => ({ upn: `u${i}@x.test`, hasLicense: true, daysSince: 100 + i });
const rows = () => within(screen.getByRole("table", { name: "Licence inventory" })).getAllByRole("row").slice(1);

describe("LicensesPage", () => {
  it("lists paid licences, largest first, with free ones kept apart", () => {
    render(<LicensesPage licenses={licenses} inactive={null} passwords={null}/>);
    expect(rows()[0]).toHaveTextContent(/Microsoft 365 E3.*SPE_E3.*14 spare/);
    expect(rows()[1]).toHaveTextContent(/SPE_E5.*All assigned/);
    expect(screen.getByText(/Power Automate Free \(40 assigned\)/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Search licences"), { target: { value: "e5" } });
    expect(rows()).toHaveLength(1);
  });

  it("shows a failed read as unknown, not as zero seats", () => {
    render(<LicensesPage licenses={{ configured: true, error: "Permission denied.", skus: [], totalPurchased: 0, totalConsumed: 0 }} inactive={null} passwords={null}/>);
    expect(screen.getByText("Total seats").parentElement).toHaveTextContent("—");
    expect(screen.getByText("Licences couldn't be read")).toBeInTheDocument();
  });

  it("says 'or more' when the inactive list is full, because the API stops at 20", () => {
    const inactive90 = Array.from({ length: 20 }, (_, i) => user(i));
    render(<LicensesPage licenses={licenses} inactive={{ configured: true, inactive90Count: 20, neverSignedInCount: 0, totalUsers: 300, inactive90, neverSignedIn: [] }} passwords={null}/>);
    expect(screen.getByText("20+")).toBeInTheDocument();
    expect(screen.getByText(/There may be more/)).toBeInTheDocument();
  });
});
