import React from "react";
import { StatusDot } from "./SharedComponents";
import type { ServiceHealthData } from "../services/types";

type Issue = ServiceHealthData["issues"][number];

export const M365_SVCS = ["Exchange Online","Microsoft Teams","SharePoint Online","OneDrive","Microsoft Entra","Microsoft Intune","Microsoft Defender","Viva Engage"];

/**
 * The collector stores each issue as "{Microsoft's service name}: {title}", so the
 * service can be read back. Without that prefix the service is unknown (null).
 */
export const splitIssue = (title: string): { service: string | null; issue: string } => {
  const at = title.indexOf(": ");
  return at < 0 ? { service: null, issue: title } : { service: title.slice(0, at).trim() || null, issue: title.slice(at + 2) };
};

/** Does this issue concern this service? Goes by the service Microsoft named; only an
 *  issue that names none is matched on its title. Otherwise an Exchange issue that
 *  mentions Teams would mark Teams as affected too. */
export const matchSvcIssue = (svc: string, title: string): boolean => {
  const t = (splitIssue(title).service ?? title).toLowerCase();
  if (svc === "Exchange Online") return t.includes("exchange") || t.includes("outlook");
  if (svc === "Microsoft Teams") return t.includes("teams");
  if (svc === "SharePoint Online") return t.includes("sharepoint");
  if (svc === "OneDrive") return t.includes("onedrive");
  if (svc === "Microsoft Entra") return !t.includes("defender") && (t.includes("entra") || t.includes("azure ad") || t.includes("identity"));
  if (svc === "Microsoft Intune") return t.includes("intune") || t.includes("mdm");
  if (svc === "Microsoft Defender") return t.includes("defender") || t.includes("security") || t.includes("mde") || t.includes("mdo");
  if (svc === "Viva Engage") return t.includes("viva") || t.includes("yammer");
  return t.includes(svc.toLowerCase());
};

export const serviceOf = (title: string): string =>
  splitIssue(title).service ?? M365_SVCS.find(svc => matchSvcIssue(svc, title)) ?? "Not named";

/** The collector maps Microsoft's classification to a severity: incident is High, advisory is Medium. */
export const issueKind = (severity: string): "Incident" | "Advisory" | "Other" =>
  /^(high|critical)$/i.test(severity) ? "Incident" : /^medium$/i.test(severity) ? "Advisory" : "Other";

export type ServiceStatus = { name: string; issues: Issue[]; status: "No open issue" | "Advisory" | "Incident" };

/** The eight services Vigil365 always lists, plus any other service with an open issue. */
export function serviceStatuses(issues: Issue[]): ServiceStatus[] {
  const other = new Set(issues.filter(i => !M365_SVCS.some(s => matchSvcIssue(s, i.title))).map(i => serviceOf(i.title)));
  return [
    ...M365_SVCS.map(name => ({ name, issues: issues.filter(i => matchSvcIssue(name, i.title)) })),
    ...[...other].map(name => ({ name, issues: issues.filter(i => serviceOf(i.title) === name) })),
  ].map(s => ({
    ...s,
    status: s.issues.length === 0 ? "No open issue" : s.issues.some(i => issueKind(i.severity) === "Incident") ? "Incident" : "Advisory",
  }));
}

export function ServiceHealthGrid({ issues }: { issues: Issue[] }) {
  return (
    <div className="svc-tiles">
      {serviceStatuses(issues).map(s => {
        const tone = s.status === "Incident" ? "error" : s.status === "Advisory" ? "warning" : "good";
        return (
          <div key={s.name} className={`svc-tile is-${tone}`}>
            <StatusDot status={tone}/>
            <span className="svc-name">{s.name}</span>
            <span className="svc-state">{s.status}</span>
          </div>
        );
      })}
    </div>
  );
}
