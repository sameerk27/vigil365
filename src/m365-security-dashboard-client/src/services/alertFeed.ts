import type { SecurityAlert } from "./types";

/** The API's page limit. */
export const ALERT_PAGE_SIZE = 200;
/** Open alerts load up to this many pages. Past that the pages say what is not shown. */
export const MAX_OPEN_PAGES = 5;

export type AlertPage = { items: SecurityAlert[]; total: number };

/**
 * Open alerts, and the newest resolved ones. They are read apart because one newest-first list let
 * recently resolved rows push open alerts out of it. A null part could not be read this time.
 */
export async function readAlertFeed(read: (query: string) => Promise<AlertPage | null>):
  Promise<{ open: AlertPage | null; resolved: SecurityAlert[] | null }> {
  const page = (resolved: boolean, n: number) => read(`page=${n}&pageSize=${ALERT_PAGE_SIZE}&resolved=${resolved}`);
  const [first, resolved] = await Promise.all([page(false, 1), page(true, 1)]);
  if (!first) return { open: null, resolved: resolved?.items ?? null };
  const pages = Math.min(Math.ceil((first.total ?? 0) / ALERT_PAGE_SIZE), MAX_OPEN_PAGES);
  const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => page(false, i + 2)));
  const items = uniqueById([first, ...rest].flatMap(p => p?.items ?? []));
  return { open: { items, total: first.total ?? items.length }, resolved: resolved?.items ?? null };
}

/** The first copy of each alert wins: an alert can change pages between two reads. */
export function uniqueById(alerts: SecurityAlert[]): SecurityAlert[] {
  const seen = new Set<number>();
  return alerts.filter(a => !seen.has(a.id) && !!seen.add(a.id));
}
