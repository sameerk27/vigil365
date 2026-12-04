import { describe, it, expect } from "vitest";
import { panelName } from "./panelNames";

describe("panelName", () => {
  it("names a dashboard card as the admin knows it", () => {
    expect(panelName("https://vigil.example/api/dashboard/privileged-roles")).toBe("Privileged roles");
    expect(panelName("/api/dashboard/licenses?x=1")).toBe("Licences");
  });
  it("falls back to the path for an endpoint it does not know", () => {
    expect(panelName("/api/dashboard/something-new")).toBe("/api/dashboard/something-new");
  });
});
