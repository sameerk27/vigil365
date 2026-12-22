import { describe, it, expect } from "vitest";
import { readAlertFeed, uniqueById, type AlertPage } from "./alertFeed";
import type { SecurityAlert } from "./types";

const alert = (id: number, isResolved = false) => ({ id, isResolved }) as SecurityAlert;
const range = (from: number, n: number) => Array.from({ length: n }, (_, i) => alert(from + i));

/** A server with this many open alerts and one resolved one. */
const server = (open: number, asked: string[] = [], failing?: string) => async (query: string): Promise<AlertPage | null> => {
  asked.push(query);
  if (failing && query.includes(failing)) return null;
  const q = new URLSearchParams(query);
  if (q.get("resolved") === "true") return { items: [alert(90_000, true)], total: 1 };
  const start = (Number(q.get("page")) - 1) * 200;
  return { items: range(start + 1, Math.max(0, Math.min(200, open - start))), total: open };
};

describe("readAlertFeed", () => {
  it("reads every open alert, however many resolved ones are newer", async () => {
    const { open, resolved } = await readAlertFeed(server(450));
    expect(open?.items).toHaveLength(450);
    expect(resolved).toHaveLength(1);
  });

  it("stops at the limit and still reports the true total", async () => {
    const asked: string[] = [];
    const { open } = await readAlertFeed(server(5000, asked));
    expect(open).toMatchObject({ total: 5000 });
    expect(open?.items).toHaveLength(1000);
    expect(asked).toHaveLength(6);
  });

  it("a failed read is null, not an empty list", async () => {
    expect((await readAlertFeed(server(3, [], "resolved=false"))).open).toBeNull();
    expect((await readAlertFeed(server(3, [], "resolved=true"))).resolved).toBeNull();
  });

  it("a later page that fails leaves the total higher than the list", async () => {
    const { open } = await readAlertFeed(server(300, [], "page=2"));
    expect(open).toMatchObject({ total: 300 });
    expect(open?.items).toHaveLength(200);
  });

  it("keeps the first copy of an alert and the order", () => {
    expect(uniqueById([alert(2), alert(1), alert(2, true)])).toEqual([alert(2), alert(1)]);
  });
});
