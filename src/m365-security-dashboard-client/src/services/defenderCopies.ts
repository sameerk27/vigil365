import type { DefenderAlert, SecurityAlert, SecurityIncident } from "./types";

/**
 * Open Defender alerts and incidents reach the app twice: live from Microsoft, and as the
 * copy the collector stored. These match the two up by Microsoft's id.
 */
type Live = { alerts: Pick<DefenderAlert, "id">[]; incidents: Pick<SecurityIncident, "id">[] };

export const alertKey = (id: string) => `alert:${id.toLowerCase()}`;
export const incidentKey = (id: string) => `incident:${id.toLowerCase()}`;

/** The live item this stored alert is a copy of, or null when it is not a Defender row. */
export function copyKey(a: SecurityAlert): string | null {
  if (a.service !== "DefenderXdr" || !a.externalId) return null;
  return a.alertType === "Incident" ? incidentKey(a.externalId) : alertKey(a.externalId);
}

const liveKeys = ({ alerts, incidents }: Live) => new Set([
  ...alerts.flatMap(a => a.id ? [alertKey(a.id)] : []),
  ...incidents.flatMap(i => i.id ? [incidentKey(i.id)] : []),
]);

/**
 * Which copy to leave out so each item is listed once. The live one stays, with Microsoft's status
 * and owner, unless someone has triaged the stored one here: that work must not be hidden.
 */
export function duplicateCopies(stored: SecurityAlert[], live: Live): { storedIds: Set<number>; liveKeys: Set<string> } {
  const keys = liveKeys(live);
  const storedIds = new Set<number>(), dropLive = new Set<string>();
  for (const a of stored) {
    const key = copyKey(a);
    if (!key || !keys.has(key)) continue;
    if (a.assignedTo || a.disposition) dropLive.add(key);
    else storedIds.add(a.id);
  }
  return { storedIds, liveKeys: dropLive };
}

/** Live items the collector has not stored yet, to add to a count of the stored ones. */
export function liveOnlyCount(stored: SecurityAlert[], live: Live): number {
  const known = new Set(stored.map(copyKey));
  return [...liveKeys(live)].filter(k => !known.has(k)).length;
}
