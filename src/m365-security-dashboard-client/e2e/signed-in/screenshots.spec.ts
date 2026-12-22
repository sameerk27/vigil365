import { test, type Route } from '@playwright/test';
import { signIn, rosterRow, copilotSample, powerPlatformApi, postureSample } from './fixtures';
import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * Baseline capture for the pixel-match work (docs/PIXEL_MATCH_PLAN.md). Renders each
 * page on the fake-auth stub server at the design's 1440×900 frame and writes a PNG
 * per page to screenshots/. Pages without stub data render their normal empty/error
 * state, which still shows the shell and page chrome; populate `api` below as each
 * page is matched.
 *
 * This asserts nothing — it is a local visual-baseline tool, not a CI gate — so the
 * tests are declared skipped unless VIGIL_SHOTS=1 is set. That keeps the harness out
 * of the normal e2e run (CI included, where it would only add time) while staying one
 * command away locally:
 *
 *   VIGIL_SHOTS=1 npx playwright test e2e/signed-in/screenshots.spec.ts --project signed-in
 *
 * It uses Playwright's own browser by default. In a container whose pre-installed
 * Chromium differs from the build this Playwright expects, point VIGIL_SHOTS_CHROMIUM
 * at a working binary; CI and a normal checkout leave it unset.
 */

const ENABLED = process.env.VIGIL_SHOTS === '1';
const OUT = path.resolve(process.cwd(), 'screenshots');

// A 90-day Secure-Score-led snapshot series so the Trends charts have something to draw.
// Twelve weeks of raised and resolved alerts, so Trends can work out volumes and resolve times.
const alertHistory = () => Array.from({ length: 120 }, (_, i) => {
  const severity = ['critical', 'high', 'medium', 'medium', 'low'][i % 5];
  const raisedHoursAgo = 3 + i * 16;
  const took = { critical: 2, high: 6, medium: 14, low: 30 }[severity]! * (raisedHoursAgo > 720 ? 1.4 : 1);
  const resolved = i % 9 !== 0 && took < raisedHoursAgo;
  return {
    id: `history-${i}`, policyId: 'p1', policyName: 'Sample rule', severity, category: 'Identity', condition: 'count >= 1', metricValue: 1, threshold: 1,
    triggeredAt: hoursAgo(raisedHoursAgo), status: resolved ? 'resolved' : 'new', resolvedAt: resolved ? hoursAgo(raisedHoursAgo - took) : null,
  };
});

const collectorRuns = () => Array.from({ length: 6 }, (_, i) => ({
  id: 60 - i, startedAt: hoursAgo(i * 0.25 + 0.1), completedAt: hoursAgo(i * 0.25 + 0.07), status: 'Completed', alertsUpserted: 2140, sourceFailures: 0,
}));

const trendsSeries = () => {
  const out = [];
  for (let d = 90; d >= 0; d -= 3) {
    const t = 90 - d; // 0..90 progression
    out.push({
      id: `s${d}`,
      capturedAt: new Date(Date.now() - d * 86_400_000).toISOString(),
      riskyUsersCount: Math.max(0, 8 - Math.round(t / 14)),
      mfaCoveragePct: Math.min(99, 82 + t / 9),
      nonCompliantDevicesCount: Math.max(2, 20 - Math.round(t / 7)),
      criticalAlertsCount: d > 20 ? 1 : 0,
      highAlertsCount: Math.max(0, 6 - Math.round(t / 20)),
      secureScorePct: Math.min(78, 54 + t / 3.8),
      complianceIssuesCount: Math.max(1, 9 - Math.round(t / 12)),
    });
  }
  return out;
};

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

// Representative Overview data so the board-matched top renders populated.
const overviewApi = () => {
  const sevs = ['Critical', 'Critical', 'High', 'High', 'High', 'Medium', 'Medium', 'Low'];
  const titles = ['Impossible-travel sign-in', 'Mass file download — OneDrive', 'Legacy auth from new IP',
    'Admin role assigned off-hours', 'Risky OAuth consent granted', 'Suspicious inbox rule',
    'Unfamiliar sign-in properties', 'Password spray detected'];
  const users = ['j.okafor', 'r.patel', 'svc-billing', 'm.santos', 'a.lindqvist', 'k.tanaka', 'p.dubois', 'l.rossi'];
  const items = sevs.map((severity, i) => ({
    id: i + 1, alertType: 'risk', service: i % 2 ? 'EntraId' : 'DefenderXdr', severity,
    title: titles[i], userPrincipalName: `${users[i]}@contoso.test`,
    detectedAt: hoursAgo(i === 0 ? 0.03 : i), lastUpdatedAt: hoursAgo(i),
    isResolved: false, assignedTo: i < 2 ? null : 'analyst@contoso.test',
  }));
  const trend = Array.from({ length: 24 }, (_, k) => ({
    date: new Date(Date.now() - (23 - k) * 3 * 86_400_000).toISOString().slice(0, 10),
    score: 560 + k * 2.2, maxScore: 850,
  }));
  return {
    'GET /api/dashboard/overview': { totalActive: 148, highPriority: 31, criticalCount: 7, generatedAt: hoursAgo(0.07),
      byService: [{ service: 'EntraId', count: 52 }, { service: 'DefenderXdr', count: 40 }, { service: 'Intune', count: 33 }, { service: 'ExchangeOnline', count: 23 }],
      trends: [], lastRun: { startedAt: hoursAgo(0.1), completedAt: hoursAgo(0.07), status: 'Succeeded', alertsUpserted: 2140, sourceFailures: 0 } },
    'GET /api/collector/runs': collectorRuns(),
    'GET /api/dashboard/securescore': { configured: true, currentScore: 612, maxScore: 850, percentage: 72, trend },
    'GET /api/dashboard/identity': { configured: true, mfa: { registered: 460, total: 500, percentage: 92 },
      guests: { total: 8, active: 5 }, riskyUsers: 2, signIns: { total: 0, failed: 0, risky: 0, foreign: 0 }, foreignSignIns: [], recentAdminActivity: [] },
    'GET /api/dashboard/devices': { nonCompliant: 12, notCheckedIn: 3, totalDevices: 300, compliancePct: 86, nonCompliantDevices: [] },
    'GET /api/dashboard/servicehealth': { total: 1, issues: [{ title: 'Teams — service degradation (TM12345)', severity: 'Medium', detectedAt: hoursAgo(5) }] },
    'GET /api/alerts': { items, total: 148 },
    'GET /api/dashboard/defender-alerts': { configured: true, total: 40, bySeverity: { critical: 3, high: 12, medium: 18, low: 7 }, bySource: {},
      alerts: items.slice(0, 5).map(a => ({ title: a.title, severity: a.severity.toLowerCase(), status: 'new', serviceSource: 'defenderXdr' })) },
  };
};

// Representative cross-tenant rollup so the MSP Clients portfolio renders populated.
const clientsApi = () => {
  const clients = [
    { id: '1', name: 'Northwind Traders', configured: true, status: 'Failed',    health: 'error',   crit: 6, high: 9, med: 4, low: 2, uCrit: 2, uHigh: 3, hrs: 3,    err: 'Graph 403 on /security/alerts' },
    { id: '2', name: 'Contoso Ltd',        configured: true, status: 'Completed', health: 'warning', crit: 4, high: 8, med: 6, low: 3, uCrit: 1, uHigh: 2, hrs: 0.07 },
    { id: '3', name: 'Fabrikam Inc',       configured: true, status: 'Completed', health: 'warning', crit: 3, high: 5, med: 2, low: 1, uCrit: 0, uHigh: 2, hrs: 0.15 },
    { id: '4', name: 'Tailspin Toys',      configured: true, status: 'Failed',    health: 'error',   crit: 2, high: 4, med: 3, low: 0, uCrit: 1, uHigh: 1, hrs: 24,   err: 'Token expired' },
    { id: '5', name: 'Adventure Works',    configured: true, status: 'Completed', health: 'good',    crit: 0, high: 3, med: 2, low: 4, uCrit: 0, uHigh: 0, hrs: 0.2 },
    { id: '6', name: 'Wingtip Toys',       configured: true, status: 'Completed', health: 'good',    crit: 0, high: 1, med: 1, low: 2, uCrit: 0, uHigh: 0, hrs: 0.1 },
    { id: '7', name: 'Proseware',          configured: false, status: null,        health: 'neutral', crit: 0, high: 0, med: 0, low: 0, uCrit: 0, uHigh: 0, hrs: 0 },
  ];
  const rollup = clients.map(c => ({
    id: c.id, name: c.name, configured: c.configured, lastCollectionAt: c.configured ? hoursAgo(c.hrs) : null,
    lastCollectionStatus: c.status, lastError: c.err ?? null,
    open: { critical: c.crit, high: c.high, medium: c.med, low: c.low, total: c.crit + c.high + c.med + c.low },
    unresolvedAlerts: { critical: c.uCrit, high: c.uHigh }, health: c.health,
  }));
  const roster = clients.map(c => rosterRow(
    { id: c.id, name: c.name, isActive: true, configured: c.configured, lastCollectionStatus: c.status },
    { credentialSource: c.configured ? 'install' : 'none', lastError: c.err ?? null }));
  const queue = rollup.filter(r => r.open.critical + r.open.high > 0).slice(0, 6).map((r, i) => ({
    id: `q${i}`, tenantId: r.id, tenantName: r.name, policyName: ['Critical sign-in risk', 'Mass download', 'Legacy auth'][i % 3],
    severity: r.open.critical ? 'Critical' : 'High', category: 'Identity', condition: 'risk ≥ high',
    metricValue: 1, triggeredAt: hoursAgo(i + 1), status: 'Open', assignedTo: null, snoozedUntil: null,
  }));
  return {
    'GET /api/tenants/rollup': rollup,
    'GET /api/tenants': roster,
    'GET /api/tenants/alerts': { items: queue, total: queue.length },
    'GET /api/tenants/me': { current: '2', tenants: clients.map(c => ({ id: c.id, name: c.name, isActive: true, configured: c.configured, lastCollectionStatus: c.status })) },
    'GET /api/setup/msp-app-status': { ready: true, readable: true, multiTenant: true, consentRedirectRegistered: true, missingPermissions: [] },
  };
};

// Alert Queue data with triage variety so the board's Status + Assignee columns populate.
const incidentsApi = () => {
  const base = [
    { sev: 'Critical', title: 'Impossible-travel sign-in',        svc: 'EntraId',     user: 'j.okafor',    assignedTo: null,       disposition: null,          isResolved: false, h: 0.03 },
    { sev: 'Critical', title: 'Mass file download — OneDrive',    svc: 'DefenderXdr', user: 'r.patel',     assignedTo: 'S. Khan',  disposition: 'reviewed',    isResolved: false, h: 0.3 },
    { sev: 'High',     title: 'Legacy auth from new IP',          svc: 'EntraId',     user: 'svc-billing', assignedTo: null,       disposition: null,          isResolved: false, h: 0.7 },
    { sev: 'High',     title: 'Admin role assigned off-hours',    svc: 'EntraId',     user: 'm.santos',    assignedTo: 'A. Reeve', disposition: 'escalated',   isResolved: false, h: 1 },
    { sev: 'High',     title: 'Risky OAuth consent granted',      svc: 'DefenderXdr', user: 'a.lindqvist', assignedTo: null,       disposition: null,          isResolved: false, h: 2 },
    { sev: 'Medium',   title: 'DLP policy match — PII in email',  svc: 'Purview',     user: 'k.wallace',   assignedTo: 'A. Reeve', disposition: 'reviewed',    isResolved: false, h: 3 },
    { sev: 'Medium',   title: 'Anonymous SharePoint link',        svc: 'SharePoint',  user: 't.nguyen',    assignedTo: null,       disposition: 'false_positive', isResolved: false, h: 5 },
    { sev: 'Low',      title: 'MFA not registered',               svc: 'EntraId',     user: 'g.rossi',     assignedTo: null,       disposition: null,          isResolved: false, h: 28 },
  ];
  const items = base.map((b, i) => ({
    id: i + 1, alertType: 'risk', service: b.svc, severity: b.sev, title: b.title,
    userPrincipalName: `${b.user}@contoso.test`, detectedAt: hoursAgo(b.h), lastUpdatedAt: hoursAgo(b.h),
    isResolved: b.isResolved, assignedTo: b.assignedTo, disposition: b.disposition,
  }));
  return {
    'GET /api/alerts': { items, total: 148 },
    'GET /api/dashboard/overview': { totalActive: 148, highPriority: 31, criticalCount: 7, generatedAt: hoursAgo(0.07), byService: [], trends: [], lastRun: { startedAt: hoursAgo(0.1), completedAt: hoursAgo(0.07), status: 'Succeeded', alertsUpserted: 2140, sourceFailures: 0 } },
    'GET /api/dashboard/servicehealth': { total: 1, issues: [{ title: 'Teams — service degradation (TM12345)', severity: 'Medium', detectedAt: hoursAgo(5) }] },
    'GET /api/dashboard/defender-alerts': { configured: true, total: 40, bySeverity: { critical: 3, high: 12, medium: 18, low: 7 }, bySource: { defenderXdr: 28, mde: 12 },
      alerts: [{ title: 'Suspicious PowerShell execution', severity: 'high', status: 'New', serviceSource: 'mde', createdDateTime: hoursAgo(4), assignedTo: null, category: 'Execution' }] },
    'GET /api/dashboard/security-incidents': { configured: true, total: 3,
      incidents: [{ id: 'inc1', displayName: 'Multi-stage incident on j.okafor', severity: 'high', status: 'Active', assignedTo: 'S. Khan', createdDateTime: hoursAgo(2), customTags: [] }], trend: [], mitre: [] },
  };
};

// Rules & Notifications (AlertCenter) — the board shows the Policies tab: a
// four-up KPI row and the alert-rules table. The page defaults to the Alerts
// tab, so the capture opens Policies via afterNav.
const alertCenterApi = () => {
  const cats = ['identity', 'devices', 'email', 'identity', 'compliance', 'identity'];
  const names = ['Impossible travel', 'Mass download', 'Legacy auth success', 'Privileged role change', 'Risky OAuth consent', 'Inactive admin'];
  const conds = ['riskLevel >= high and geographies >= 2', 'files >= 100 in 5m', 'protocol = basic', 'global/privileged role assigned', 'unverified app, high scope', 'no sign-in 30 days'];
  const sevs = ['Critical', 'Critical', 'High', 'High', 'High', 'Low'];
  const policies = names.map((name, i) => ({
    id: `pol${i}`, name, enabled: i !== 5, tenantId: null, category: cats[i], condition: conds[i],
    kind: 'metric', metric: 'count', threshold: i === 1 ? 100 : 1, severity: sevs[i], notifyEmail: '',
    createdAt: hoursAgo(720), lastTriggered: i < 4 ? hoursAgo(i * 6 + 1) : null, triggerCount: [12, 7, 21, 3, 5, 0][i],
  }));
  const triggered = [0, 0, 1, 2, 2, 3].map((p, i) => ({
    id: `ta${i}`, policyId: `pol${p}`, policyName: names[p], severity: sevs[p].toLowerCase(), category: cats[p],
    condition: conds[p], metricValue: 3, threshold: 1, triggeredAt: hoursAgo(i * 10 + 1), status: 'new', assignedTo: null, snoozedUntil: null,
  }));
  return {
    'GET /api/alert-policies': policies,
    'GET /api/triggered-alerts': triggered,
  };
};

// Tenant Activity — a unified audit/sign-in feed. Two of the board's KPIs
// (risky actions, sign-ins) have no source, so the row counts what the audit-events
// API can filter by instead (docs/PIXEL_MATCH_PLAN.md).
const activityApi = () => {
  const rows = [
    { actor: 'j.okafor',    activity: 'Sign-in (risky)',    category: 'SignIn',         target: 'Entra ID · Lagos NG',             result: 'flagged', h: 0.2 },
    { actor: 'a.reeve',     activity: 'Assigned role',       category: 'RoleManagement', target: 'Security Reader → k.wallace',      result: 'success', h: 0.3 },
    { actor: 'svc-billing', activity: 'Legacy auth',         category: 'SignIn',         target: 'IMAP · 185.x.x.x',                result: 'blocked', h: 0.6 },
    { actor: 'm.santos',    activity: 'Consent granted',     category: 'ApplicationManagement', target: "OAuth app 'Mailgun'",       result: 'success', h: 1 },
    { actor: 's.khan',      activity: 'Changed CA policy',   category: 'Policy',         target: 'Require MFA for admins',          result: 'success', h: 1.5 },
    { actor: 't.nguyen',    activity: 'Shared file',         category: 'SharePoint',     target: 'Anonymous link · Q3.xlsx',        result: 'success', h: 2 },
    { actor: 'system',      activity: 'Collection run',      category: 'System',         target: '2,140 objects',                   result: 'partial', h: 2.5 },
  ];
  const items = rows.map((r, i) => ({
    id: i + 1, activity: r.activity, category: r.category, source: 'directoryAudit',
    actorUpn: r.actor === 'system' ? undefined : `${r.actor}@contoso.test`, actorApp: r.actor === 'system' ? 'Vigil365 collector' : undefined,
    targetName: r.target, result: r.result, occurredAt: hoursAgo(r.h),
  }));
  return { 'GET /api/audit-events': { total: items.length, page: 1, pageSize: 50, items } };
};

// Identity — board leads with Users · Guests · Privileged roles · Stale, then
// MFA registration + Privileged roles. Everything else sits under "More detail".
const identityApi = () => {
  const roles = [
    { roleId: 'r1', roleName: 'Global Administrator', memberCount: 4, members: [{ userPrincipalName: 's.khan@contoso.test' }, { userPrincipalName: 'a.reeve@contoso.test' }] },
    { roleId: 'r2', roleName: 'Privileged Role Administrator', memberCount: 2, members: [{ userPrincipalName: 'm.santos@contoso.test' }] },
    { roleId: 'r3', roleName: 'Security Administrator', memberCount: 3, members: [{ userPrincipalName: 'k.wallace@contoso.test' }] },
    { roleId: 'r4', roleName: 'Exchange Administrator', memberCount: 5, members: [{ userPrincipalName: 't.nguyen@contoso.test' }] },
    { roleId: 'r5', roleName: 'User Administrator', memberCount: 6, members: [{ userPrincipalName: 'p.dubois@contoso.test' }] },
  ];
  const stale = Array.from({ length: 7 }, (_, i) => ({ upn: `former.user${i}@contoso.test`, displayName: `Former User ${i}`, daysSince: 95 + i * 12, lastSignIn: hoursAgo((95 + i * 12) * 24) }));
  const mfaMissing = ['n.hughes', 'd.obrien', 'c.ferrari'].map((u, i) => ({
    id: 900 + i, alertType: 'MfaStatus', service: 'EntraId', severity: 'Medium', title: `MFA not registered — ${u}`,
    userPrincipalName: `${u}@contoso.test`, detectedAt: hoursAgo(i + 1), isResolved: false,
  }));
  return {
    'GET /api/dashboard/identity': {
      configured: true,
      mfa: { registered: 1181, total: 1284, percentage: 92 },
      guests: { total: 96, active: 55, inactive90d: 18, domains: [{ domain: 'partner.example', count: 40 }, { domain: 'vendor.example', count: 22 }] },
      mfaMethods: [{ method: 'Authenticator app', count: 820, pct: 64 }, { method: 'FIDO2 key', count: 190, pct: 15 }, { method: 'Phone/SMS', count: 171, pct: 13 }],
      staleAccounts: stale, riskyUsers: 3,
      signIns: { total: 2940, failed: 61, risky: 7, foreign: 4 },
      foreignSignIns: [{ title: 'Sign-in from Lagos, NG', userPrincipalName: 'j.okafor@contoso.test', detectedAt: hoursAgo(0.3) }],
      recentAdminActivity: [{ activityDateTime: hoursAgo(1), activityDisplayName: 'Add member to role', initiatedByUser: 'a.reeve@contoso.test', result: 'success' }],
    },
    'GET /api/dashboard/privileged-roles': { configured: true, roles, totalPrivilegedUsers: 24 },
    'GET /api/alerts': { items: mfaMissing, total: mfaMissing.length },
  };
};

// Sign-in Locations — board leads with the location cards; the backed by-country
// distribution + recent activity stand in for its geographic map / assessment.
const signinApi = () => {
  const by = [
    { country: 'United Kingdom', count: 1840, failures: 4 },
    { country: 'United States', count: 212, failures: 9 },
    { country: 'India', count: 148, failures: 1 },
    { country: 'Germany', count: 96, failures: 0 },
    { country: 'Nigeria', count: 3, failures: 2 },
  ];
  const cities: Record<string, string> = { 'United Kingdom': 'London', 'United States': 'New York', India: 'Pune', Germany: 'Berlin', Nigeria: 'Lagos' };
  const recent = by.flatMap((c, i) => [
    { upn: `user${i}@contoso.test`, app: 'Office 365', created: hoursAgo(i + 0.5), city: cities[c.country], country: c.country, success: true },
    ...(c.failures > 0 ? [{ upn: `svc${i}@contoso.test`, app: 'Exchange', created: hoursAgo(i + 1), city: cities[c.country], country: c.country, success: false }] : []),
  ]);
  return {
    'GET /api/dashboard/signin-locations': {
      configured: true, total: 2299, countries: 26, failures: 16, byCountry: by, recent,
    },
  };
};

// Conditional Access — board KPI row (Policies/Report-only/.../Coverage gaps)
// above the policies table. Coverage gaps is derived from enabled controls.
const conditionalAccessApi = () => {
  const policies = [
    { name: 'Require MFA — all users', state: 'enabled', inclUsers: 'All', exclUsers: 'None', apps: 'All apps', controls: ['mfa'] },
    { name: 'Require MFA — admins', state: 'enabled', inclUsers: 'Directory roles', exclUsers: 'None', apps: 'All apps', controls: ['mfa'] },
    { name: 'Block legacy authentication', state: 'enabled', inclUsers: 'All', exclUsers: 'Break-glass', apps: 'All apps', controls: ['block'] },
    { name: 'Require compliant device', state: 'enabledForReportingButNotEnforced', inclUsers: 'All', exclUsers: 'None', apps: 'O365', controls: ['compliantDevice'] },
    { name: 'Risk-based sign-in', state: 'enabledForReportingButNotEnforced', inclUsers: 'All', exclUsers: 'None', apps: 'All apps', controls: ['mfa', 'block'] },
    { name: 'Block from unmanaged — SPO', state: 'disabled', inclUsers: 'All', exclUsers: 'None', apps: 'SharePoint', controls: ['approvedApplication'] },
  ];
  return {
    'GET /api/dashboard/conditional-access': { configured: true, enabled: 3, disabled: 1, reportOnly: 2, policies },
  };
};

// Devices — four KPIs over By platform | Compliance overview.
const devicesApi = () => ({
  'GET /api/dashboard/devices': {
    nonCompliant: 146, notCheckedIn: 64, totalDevices: 1042, compliancePct: 86, nonCompliantDevices: [], notes: [],
    osBuckets: [
      { os: 'Windows', version: '10.0.26100', count: 512 }, { os: 'Windows', version: '10.0.22631', count: 206 },
      { os: 'iOS', version: '18.5', count: 164 }, { os: 'macOS', version: '15.5', count: 98 }, { os: 'Android', version: '15', count: 62 },
    ],
  },
});

// Email — four KPIs, alerts by category | by day, then most targeted recipients.
const emailApi = () => {
  const rows: [string, string, string, number][] = [
    ['Phishing message delivered then removed', 'Phishing', 'finance@contoso.test', 0.2], ['Suspicious link clicked', 'Phishing', 'finance@contoso.test', 26],
    ['Credential phishing campaign', 'Phishing', 'j.okafor@contoso.test', 0.7], ['Malware in attachment', 'Malware', 'payroll@contoso.test', 50],
    ['Impersonation of a senior user', 'InitialAccess', 'ceo@contoso.test', 75],
  ];
  const alerts = rows.map(([title, category, userPrincipalName, h], i) => ({ id: `mdo${i}`, title, category, userPrincipalName, severity: i % 2 ? 'medium' : 'high', status: 'new', createdDateTime: hoursAgo(h) }));
  return {
    'GET /api/dashboard/email-protection': {
      configured: true, total: 5, byCategory: { Phishing: 3, Malware: 1, InitialAccess: 1 }, bySeverity: { high: 3, medium: 2 }, alerts,
      topTargetedUsers: [{ user: 'finance@contoso.test', count: 2 }, { user: 'j.okafor@contoso.test', count: 1 }, { user: 'payroll@contoso.test', count: 1 }, { user: 'ceo@contoso.test', count: 1 }],
      trend: [75, 50, 26, 1].map((h, i) => ({ date: hoursAgo(h).slice(0, 10), value: [1, 1, 1, 2][i] })),
    },
  };
};

// Compliance — control areas | Secure Score, then the controls to fix.
const complianceApi = () => ({
  'GET /api/dashboard/securescore': { configured: true, currentScore: 612, maxScore: 980, percentage: 62.4,
    trend: Array.from({ length: 30 }, (_, i) => ({ date: hoursAgo((29 - i) * 24).slice(0, 10), score: 574 + Math.round(i * 1.3), maxScore: 980 })) },
  'GET /api/dashboard/identity': { configured: true, mfa: { registered: 180, total: 230, percentage: 78.3 }, guests: { total: 4, active: 3 }, riskyUsers: 2, signIns: { total: 900, failed: 12, risky: 1, foreign: 1 }, foreignSignIns: [], recentAdminActivity: [], staleAccounts: [] },
  'GET /api/dashboard/devices': devicesApi()['GET /api/dashboard/devices'],
  ...conditionalAccessApi(),
  'GET /api/dashboard/dlp-alerts': { configured: true, total: 0, bySeverity: {}, bySource: {}, alerts: [] },
});

// Recommendations — headline counts over one table from three sources.
const recommendationsApi = () => ({
  'GET /api/recommendations': [
    ['Register MFA for every user', 'Identity', 'critical', 50], ['Review risky users', 'Identity', 'critical', 2],
    ['Fix non-compliant devices', 'Devices', 'high', 146], ['Tune anti-malware policy', 'Email', 'low', 0],
  ].map(([title, category, severity, affectedCount], i) => ({ id: `r${i}`, title, category, severity, affectedCount, whyItMatters: 'Stolen passwords are the most common way in.', remediationSteps: ['Open the portal.', 'Turn the policy on.'], portalBladeName: 'Entra admin centre', portalDeepLink: 'https://entra.microsoft.com/' })),
  'GET /api/dashboard/ca-gaps': { configured: true, policyCount: 6, findings: [{ severity: 'high', title: 'No policy requires a compliant device', detail: 'Unmanaged devices can sign in.', recommendation: 'Add a compliant-device policy.' }] },
  'GET /api/dashboard/sharing-posture': { configured: true, findings: [{ severity: 'medium', title: 'Anonymous links are allowed', detail: 'Anyone with a link can open files.', recommendation: 'Limit sharing to signed-in guests.' }] },
});

// Reports — headline counts over the schedules, then the digest preview.
const reportsApi = () => {
  const s = (id: string, name: string, o: object) => ({ id, tenantId: null, name, reportType: 'exec-digest', cadence: 'weekly', dayOfWeek: 1, dayOfMonth: 1, hourUtc: 7, recipients: 'ciso@contoso.test, soc@contoso.test', includeCsv: true, includePdf: true, enabled: true, createdAt: hoursAgo(2000), ...o });
  return {
    'GET /api/report-schedules': [
      s('s1', 'Weekly executive digest', { lastRunAt: hoursAgo(30), lastRunStatus: 'sent to 2 recipients' }),
      s('s2', 'Monthly posture summary', { cadence: 'monthly', includeCsv: false, recipients: 'board@contoso.test', lastRunAt: hoursAgo(480), lastRunStatus: 'SMTP is not configured' }),
      s('s3', 'Daily operations digest', { cadence: 'daily', enabled: false }),
    ],
    'GET /api/reports/exec-digest/preview': { subject: 'Digest', htmlBody: '', csv: 'a,b', generatedAt: hoursAgo(0), hasData: true, metrics: [{ label: 'Secure score', value: '62%', delta: 2, higherIsWorse: false }], topAlerts: [{ severity: 'high', category: 'identity', policyName: 'Risky sign-ins spike', condition: 'riskySignIns >= 5', status: 'new', assignedTo: null }] },
  };
};

// M365 Health — the issue list as the collector stores it ("Service: title").
const healthIssues = () => ({ total: 3, issues: [
  { title: 'Microsoft Teams: Messages are delayed for some users', severity: 'Medium', detectedAt: hoursAgo(5), description: 'Users may see chat messages arrive late.' },
  { title: 'Exchange Online: Users cannot open shared mailboxes', severity: 'High', detectedAt: hoursAgo(2), description: 'Shared mailboxes fail to load in Outlook.' },
  { title: 'Power BI: Reports load slowly', severity: 'Medium', detectedAt: hoursAgo(30) },
] });
const connectivityApi = () => {
  const apps = ['Microsoft Teams', 'Office 365 Exchange Online', 'Microsoft Azure CLI', 'SharePoint Online'];
  return {
    'GET /api/dashboard/servicehealth': healthIssues(),
    'GET /api/dashboard/signin-locations': { configured: true, total: 100, countries: 3, failures: 6, byCountry: [],
      recent: Array.from({ length: 20 }, (_, i) => ({ upn: `user${i}@contoso.test`, app: apps[i % 4], created: hoursAgo(i / 3), city: 'London', country: 'GB', success: i % 4 !== 2 && i !== 5 })) },
  };
};
const licensesApi = () => ({
  'GET /api/dashboard/licenses': { configured: true, totalPurchased: 860, totalConsumed: 804,
    skus: [['SPE_E3', 640, 598], ['SPE_E5', 180, 180], ['VISIOCLIENT', 40, 26]].map(([name, purchased, consumed]) => ({ name, purchased, consumed, available: Number(purchased) - Number(consumed) })),
    freeSkus: [{ name: 'FLOW_FREE', consumed: 212 }] },
  'GET /api/dashboard/inactive-users': { configured: true, inactive90Count: 20, neverSignedInCount: 2, totalUsers: 804, neverSignedIn: [],
    inactive90: Array.from({ length: 20 }, (_, i) => ({ upn: `leaver${i}@contoso.test`, name: `Leaver ${i}`, lastSignIn: i < 2 ? null : hoursAgo(24 * (200 - i)), hasLicense: i % 2 === 0, daysSince: i < 2 ? -1 : 200 - i })) },
  'GET /api/dashboard/password-expiry': { configured: true, expiringSoonCount: 1, expiredCount: 1, neverExpiresCount: 10, totalUsers: 804, neverExpire: [],
    expiringSoon: [{ upn: 'megan@contoso.test', daysUntilExpiry: 2, lastChanged: hoursAgo(24 * 88) }], expired: [{ upn: 'alex@contoso.test', daysUntilExpiry: -9, lastChanged: hoursAgo(24 * 99) }] },
});

const usersApi = () => {
  const u = (displayName: string, email: string, role: string, h: number | null) => ({ displayName, email: `${email}@contoso.test`, role, createdAt: hoursAgo(3000), lastSeenAt: h === null ? '0001-01-01T00:00:00+00:00' : hoursAgo(h) });
  return {
    'GET /api/tenants': [], 'GET /api/tenants/assignments': {},
    'GET /api/admin/users': [u('Alex Wilber', 'alex', 'Admin', 0.1), u('Megan Bowen', 'megan', 'Analyst', 3), u('Lee Gu', 'lee', 'Analyst', 340), u('Joni Sherman', 'joni', 'Viewer', null)],
    'GET /api/api-tokens': [{ id: 't1', name: 'SIEM integration', prefix: 'v365_ab', scopes: 'alerts:read', createdAt: hoursAgo(900), lastUsedAt: hoursAgo(1) }],
    'GET /api/admin/audit-log': [{ id: 2, timestamp: hoursAgo(2), actorEmail: 'alex@contoso.test', action: 'user.add', targetType: 'user', targetId: 'joni@contoso.test', details: 'added with role Viewer', ipAddress: '203.0.113.7' }],
  };
};
const setupApi = () => ({
  'GET /api/dashboard/overview': { totalActive: 0, highPriority: 0, generatedAt: hoursAgo(0), byService: [], trends: [], lastRun: { startedAt: hoursAgo(0.3), completedAt: hoursAgo(0.2), status: 'Completed', alertsUpserted: 214, sourceFailures: 1 } },
  'GET /api/setup/status': { complete: false, completedCount: 3, totalCount: 6, steps: [
    ['graph', 'Connect Microsoft Graph', true, 'setup'], ['collection', 'Run the first collection', true, 'overview'], ['permissions', 'Grant all required permissions', false, 'alertcenter'],
    ['notifications', 'Set up a notification channel', false, 'alertcenter'], ['policies', 'Enable alert policies', true, 'alertcenter'], ['users', 'Invite your team', false, 'users'],
  ].map(([key, label, done, page]) => ({ key, label, done, page, hint: 'What to do next for this step.' })) },
  'GET /api/setup/graph': { configured: true, tenantId: '00000000-0000-0000-0000-00000000000a', clientId: '00000000-0000-0000-0000-00000000000b', hasSecret: true, hasCertificate: false, authMode: 'secret' },
  'GET /api/setup/permissions': { hasRun: true, permissions: [
    { permission: 'Policy.Read.All', features: ['Conditional Access policies'], status: 'granted' }, { permission: 'ServiceHealth.Read.All', features: ['Service health issues'], status: 'missing' }] },
});

type PageDef = { id: string; route: string; mode?: 'Single' | 'Msp'; role?: 'Admin' | 'Analyst' | 'Viewer'; api?: Record<string, unknown | ((r: Route) => unknown)>; afterNav?: (page: import('@playwright/test').Page) => Promise<void> };

// Loop-ready list — extend `api` per page as it is pixel-matched.
const PAGES: PageDef[] = [
  { id: 'overview', route: '/#/overview', api: overviewApi() },
  { id: 'clients', route: '/#/clients', mode: 'Msp', role: 'Admin', api: clientsApi() },
  { id: 'incidents', route: '/#/incidents', api: incidentsApi() },
  { id: 'alertcenter', route: '/#/alertcenter', api: alertCenterApi() },
  { id: 'activityfeed', route: '/#/activityfeed', api: activityApi() },
  { id: 'identity', route: '/#/identity', api: identityApi() },
  { id: 'signinmap', route: '/#/signinmap', api: signinApi() },
  { id: 'conditionalaccess', route: '/#/conditionalaccess', api: conditionalAccessApi() },
  { id: 'devices', route: '/#/devices', api: devicesApi() },
  { id: 'email', route: '/#/email', api: emailApi() },
  { id: 'copilot', route: '/#/copilot', api: { 'GET /api/dashboard/copilot': copilotSample() } },
  { id: 'powerplatform', route: '/#/powerplatform', api: powerPlatformApi({ weekTotal: 42 }) },
  { id: 'compliance', route: '/#/compliance', api: complianceApi() },
  { id: 'posture', route: '/#/posture', api: { 'GET /api/posture': postureSample() } },
  { id: 'recommendations', route: '/#/recommendations', api: recommendationsApi(),
    afterNav: async page => { await page.getByRole('button', { name: 'Register MFA for every user' }).click(); } },
  { id: 'reports', route: '/#/reports', role: 'Admin', api: reportsApi() },
  { id: 'trends', route: '/#/trends', api: { 'GET /api/dashboard/trends': trendsSeries(), 'GET /api/triggered-alerts': alertHistory() } },
  { id: 'servicehealth', route: '/#/servicehealth', api: { 'GET /api/dashboard/servicehealth': healthIssues() } },
  { id: 'network', route: '/#/network', api: connectivityApi() },
  { id: 'licenses', route: '/#/licenses', api: licensesApi() },
  { id: 'users', route: '/#/users', role: 'Admin', api: usersApi() },
  { id: 'setup', route: '/#/setup', role: 'Admin', api: setupApi() },
];

test.use({
  viewport: { width: 1440, height: 900 },
  // Default to Playwright's own browser (as every other spec does). Only override
  // when VIGIL_SHOTS_CHROMIUM names a binary — for a container whose pre-installed
  // Chromium differs from the build this Playwright expects.
  ...(process.env.VIGIL_SHOTS_CHROMIUM
    ? { launchOptions: { executablePath: process.env.VIGIL_SHOTS_CHROMIUM, args: ['--no-sandbox'] } }
    : {}),
});

for (const p of PAGES) {
  // test.skip(title, body) declares the test as skipped without starting the browser,
  // so an unset VIGIL_SHOTS launches nothing in CI.
  (ENABLED ? test : test.skip)(`screenshot: ${p.id}`, async ({ page }) => {
    await signIn(page, { mode: p.mode ?? 'Single', role: p.role ?? 'Admin', api: p.api });
    await page.goto(p.route);
    await page.waitForLoadState('networkidle');
    // Some boards show a non-default inner tab; open it before capturing.
    if (p.afterNav) await p.afterNav(page);
    // Let charts and any async section settle before capturing.
    await page.waitForTimeout(400);
    fs.mkdirSync(OUT, { recursive: true });
    await page.screenshot({ path: path.join(OUT, `${p.id}.png`), fullPage: true });
  });
}
