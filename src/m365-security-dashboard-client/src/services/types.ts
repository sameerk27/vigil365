export type NavPage = "overview" | "recommendations" | "trends" | "reports" | "identity" | "devices" | "email" | "incidents" | "alertcenter" | "activityfeed" | "compliance" | "servicehealth" | "network" | "licenses" | "conditionalaccess" | "signinmap" | "users" | "setup" | "clients" | "copilot" | "powerplatform" | "posture";
export type AlertSeverity = "Informational" | "Low" | "Medium" | "High" | "Critical";
export type ServiceArea = "EntraId" | "Intune" | "DefenderXdr" | "ExchangeOnline" | "ServiceHealth";
export type Tone = "good" | "warning" | "error" | "neutral" | "info";

export type SecurityAlert = {
  id: number; externalId?: string; alertType: string; service: ServiceArea;
  severity: AlertSeverity; title: string; description?: string;
  userPrincipalName?: string; deviceName?: string; portalUrl?: string;
  detectedAt: string; lastUpdatedAt: string; isResolved: boolean;
  /** Workbench: local triage state, never written back to M365. */
  assignedTo?: string | null;
  disposition?: "reviewed" | "escalated" | "false_positive" | null;
};

export type Overview = {
  totalActive: number; highPriority: number;
  criticalCount?: number;
  /** Open alerts per severity, counted over the whole database. */
  bySeverity?: Partial<Record<AlertSeverity, number>>;
  /** Open M365 service-health advisories — reported separately, never counted as security alerts. */
  serviceAdvisories?: number;
  lastRun?: { startedAt: string; completedAt?: string; status: string; alertsUpserted: number; sourceFailures: number };
  byService: { service: string; count: number }[];
  trends: { date: string; severity: string; count: number }[];
  generatedAt: string;
};

export type SecureScore = {
  configured: boolean; currentScore: number; maxScore: number; percentage: number;
  trend: { date: string; score: number; maxScore: number }[]; error?: string;
};

export type IdentityData = {
  configured: boolean;
  mfa: { registered: number; total: number; percentage: number };
  guests: { total: number; active: number; inactive90d?: number; licenseRequired?: boolean; domains?: {domain: string; count: number}[] };
  mfaMethods?: { method: string; count: number; pct: number }[];
  staleAccounts?: { upn: string; displayName?: string; lastSignIn?: string; daysSince: number }[];
  riskyUsers: number;
  signIns: { total: number; failed: number; risky: number; foreign: number };
  foreignSignIns: { title: string; userPrincipalName?: string; detectedAt: string }[];
  recentAdminActivity: { activityDateTime?: string; activityDisplayName?: string; initiatedByUser?: string; result?: string }[];
  notes?: string[];
};

export type DevicesData = {
  nonCompliant: number; notCheckedIn: number; totalDevices: number | null; compliancePct: number | null; notes?: string[];
  nonCompliantDevices: { deviceName?: string; userPrincipalName?: string; description?: string; lastUpdatedAt: string }[];
  osBuckets?: { os: string; version: string; count: number }[];
};

export type ServiceHealthData = {
  total: number;
  issues: { id?: number; externalId?: string | null; title: string; description?: string; severity: string; detectedAt: string; portalUrl?: string }[];
};

export type LicenseSku = { name: string; consumed: number; purchased: number; available: number };
export type LicenseData = { configured: boolean; error?: string; partial?: boolean; notes?: string[]; skus: LicenseSku[]; totalPurchased: number; totalConsumed: number;
  /** Free and trial grants, kept out of the totals. */
  freeSkus?: { name: string; consumed: number }[] };

export type InactiveUser = { upn: string; name?: string; lastSignIn?: string; hasLicense: boolean; daysSince: number };
export type InactiveUsersData = { configured: boolean; error?: string; partial?: boolean; notes?: string[]; inactive90Count: number; neverSignedInCount: number; totalUsers: number; inactive90: InactiveUser[]; neverSignedIn: InactiveUser[] };

export type ExpiryUser = { upn: string; name?: string; daysUntilExpiry: number; lastChanged?: string };
export type PasswordExpiryData = { configured: boolean; error?: string; partial?: boolean; notes?: string[]; expiringSoonCount: number; expiredCount: number; neverExpiresCount: number; totalUsers: number; expiringSoon: ExpiryUser[]; expired: ExpiryUser[]; neverExpire: { upn: string; name?: string }[] };

export type CAPolicy = { name: string; state: string; inclUsers: string; exclUsers: string; apps: string; controls: string[] };
export type ConditionalAccessData = { configured: boolean; error?: string; partial?: boolean; notes?: string[]; enabled: number; disabled: number; reportOnly: number; policies: CAPolicy[] };


export type SignInEntry = { upn?: string; app?: string; created?: string; city?: string; country?: string; success: boolean };
export type SignInLocationsData = { configured: boolean; error?: string; partial?: boolean; notes?: string[]; total: number; countries: number; failures: number; byCountry: { country: string; count: number; failures: number }[]; recent: SignInEntry[] };

export type DefenderAlert = {
  id?: string; title?: string; description?: string; severity: string; status: string;
  classification?: string; serviceSource?: string; detectionSource?: string; category?: string;
  createdDateTime?: string; lastUpdateDateTime?: string; assignedTo?: string;
  alertWebUrl?: string; incidentId?: string; mitreTechniques: string[] | string;
  recommendedActions?: string; actorDisplayName?: string; threatDisplayName?: string;
};
export type DefenderAlertsData = { configured: boolean; error?: string; partial?: boolean; notes?: string[]; total: number; bySeverity: Record<string,number>; bySource: Record<string,number>; alerts: DefenderAlert[] };

export type SecurityIncident = {
  id?: string; displayName?: string; severity: string; status: string;
  classification?: string; createdDateTime?: string; lastUpdateDateTime?: string;
  assignedTo?: string; incidentWebUrl?: string; customTags: string[];
  description?: string; recommendedActions?: string;
};
export type SecurityIncidentsData = { 
  configured: boolean; error?: string; partial?: boolean; notes?: string[]; total: number; 
  bySeverity: Record<string,number>; 
  incidents: SecurityIncident[];
  mitre?: { technique: string; count: number }[];
  trend?: { date: string; value: number }[];
};

export type PrivilegedRole = { roleId?: string; roleName?: string; memberCount: number | null; membersUnread?: boolean; members: { displayName?: string; userPrincipalName?: string }[] };
export type PrivilegedRolesData = { configured: boolean; error?: string; partial?: boolean; notes?: string[]; roles: PrivilegedRole[]; totalPrivilegedUsers: number };
/** Shape of every alerts_v2-backed section (server: Endpoints/AlertV2Row.cs). Severity and status are never null. */
export type GraphSecurityAlert = {
  id?: string; title?: string; severity: string; status: string; category?: string; serviceSource?: string;
  createdDateTime?: string; description?: string; alertWebUrl?: string; mitreTechniques?: string[];
};
export type DlpAlert = GraphSecurityAlert;
export type DlpAlertsData = { configured: boolean; error?: string; partial?: boolean; notes?: string[]; total: number; bySeverity: Record<string,number>; bySource: Record<string,number>; alerts: DlpAlert[] };
export type MdeAlert = GraphSecurityAlert & { mitreTechniques: string[] };
export type MdeVulnerabilitiesData = { configured: boolean; error?: string; partial?: boolean; notes?: string[]; total: number; bySeverity: Record<string,number>; byCategory: Record<string,number>; alerts: MdeAlert[] };
export type PimActivation = { id?: string; action?: string; status?: string; createdDateTime?: string; justification?: string; principalDisplayName?: string; principalUpn?: string; roleName?: string };
export type PimData = { configured: boolean; error?: string; partial?: boolean; notes?: string[]; total: number; activations: PimActivation[] };
export type EmailProtectionAlert = GraphSecurityAlert & { userPrincipalName?: string };
export type EmailProtectionData = { 
  configured: boolean; error?: string; partial?: boolean; notes?: string[]; total: number; 
  byCategory: Record<string,number>; bySeverity: Record<string,number>; 
  alerts: EmailProtectionAlert[];
  topTargetedUsers?: { user: string; count: number }[];
  trend?: { date: string; value: number }[];
};
export type PurviewLabel = { id?: string; name?: string; description?: string; color?: string; sensitivity: number; isActive: boolean };
export type PurviewData = { configured: boolean; error?: string; partial?: boolean; notes?: string[]; labelCount: number; labels: PurviewLabel[] };

export type MdiAlert = MdeAlert;
// Defender for IDENTITY (MDI) — distinct from Defender for Office 365 (MDO).
// A partial rename to "Mdo*" left this referencing a type that never existed
// and orphaned from every consumer; main.tsx and IdentityPage both want MDI.
export type MdiAlertsData = {
  configured: boolean; total: number;
  byCategory: Record<string, number>; bySeverity: Record<string, number>;
  alerts: MdiAlert[]; error?: string;
  topTargetedUsers?: { user: string; count: number }[];
  trend?: { date: string; value: number }[];
};

export type McasAlert = GraphSecurityAlert;
export type McasAlertsData = { configured: boolean; error?: string; partial?: boolean; notes?: string[]; total: number; bySeverity: Record<string,number>; byCategory: Record<string,number>; alerts: McasAlert[] };

export type InsiderRiskAlert = GraphSecurityAlert;
export type InsiderRiskData = { configured: boolean; error?: string; partial?: boolean; notes?: string[]; note?: string | null; total: number; bySeverity: Record<string,number>; alerts: InsiderRiskAlert[] };

export type RiskDetection = { id?: string; riskEventType?: string; riskLevel: string; riskState: string; userDisplayName?: string; userPrincipalName?: string; lastUpdatedDateTime?: string; activityDateTime?: string; ipAddress?: string; city?: string; country?: string };
export type RiskDetectionsData = { configured: boolean; error?: string; partial?: boolean; notes?: string[]; total: number; byType: Record<string,number>; byLevel: Record<string,number>; detections: RiskDetection[] };

export type IdentityHealthIssue = { id?: string; displayName?: string; issueType?: string; severity: string; status: string; description?: string; recommendations?: string; createdDateTime?: string; domainNames: string[]; sensorDNSNames: string[] };
export type IdentityHealthData = { configured: boolean; error?: string; partial?: boolean; notes?: string[]; total: number; bySeverity: Record<string,number>; issues: IdentityHealthIssue[] };

export type AttackSim = { id?: string; displayName?: string; attackType?: string; status: string; createdDateTime?: string; completionDateTime?: string; numberOfUsersTargeted: number; compromisedRate: number; clickedPhishingLinkCount: number; didNotClickLinkCount: number };
export type AttackSimulationData = { configured: boolean; error?: string; partial?: boolean; notes?: string[]; total: number; totalTargeted: number; avgCompromiseRate: number; simulations: AttackSim[] };

/** A standing rule that stops matching alerts being raised at all. */
export interface SuppressionRule {
  id: string;
  policyId: string | null;
  policyName: string | null;
  entityPattern: string | null;
  reason: string;
  expiresAt: string | null;
  enabled: boolean;
  createdAt: string;
  createdBy: string | null;
  suppressedCount: number;
  lastSuppressedAt: string | null;
  expired: boolean;
}

export interface AlertPolicy {
  id: string;
  name: string;
  enabled: boolean;
  /** MSP: null = install-wide default every client inherits; a tenant id = that client only. */
  tenantId?: string | null;
  category: "identity" | "devices" | "email" | "compliance" | "licenses" | "copilot" | "powerplatform";
  condition: string;
  /** "metric" = threshold count · "activity" = audit event match · "anomaly" = latest trend spike vs baseline */
  kind?: "metric" | "activity" | "anomaly";
  metric: string;
  /** Activity name to match (supports * wildcard) — kind=activity */
  activityPattern?: string | null;
  /** Sliding match window in minutes — kind=activity */
  windowMinutes?: number;
  /** Spike multiplier over historical baseline — kind=anomaly */
  baselineMultiplier?: number;
  /** Historical baseline lookback in days — kind=anomaly */
  baselineDays?: number;
  threshold: number;
  severity: "Critical" | "High" | "Medium" | "Low";
  notifyEmail: string;
  suppressionMinutes?: number;
  createdAt: string;
  lastTriggered?: string;
  triggerCount: number;
}

export interface TriggeredAlert {
  id: string;
  policyId: string;
  policyName: string;
  severity: string;
  category: string;
  condition: string;
  metricValue: number;
  threshold: number;
  triggeredAt: string;
  status: "new" | "acknowledged" | "snoozed" | "auto_resolved" | "resolved";
  acknowledgedAt?: string;
  acknowledgedBy?: string;
  resolvedAt?: string | null;
  snoozedUntil?: string;
  snoozedBy?: string;
  belowThresholdStreakCount?: number;
  lastEvaluatedAt?: string;
  affectedEntities?: string;
  assignedTo?: string | null;
}

/** Append-only analyst note on an alert (either kind). */
export interface AlertNote {
  id: number;
  targetKind: "security" | "policy";
  targetId: string;
  author: string;
  text: string;
  createdAt: string;
}

export interface NotificationSettings {
  teamsEnabled: boolean; teamsWebhookUrl?: string;
  emailEnabled: boolean; smtpHost?: string; smtpPort: number; smtpUseSsl: boolean;
  smtpUsername?: string; smtpPassword?: string; hasSmtpPassword?: boolean;
  fromAddress?: string; defaultRecipient?: string;
  webhookEnabled: boolean; webhookUrl?: string; webhookSigningSecret?: string; hasWebhookSigningSecret?: boolean;
  minSeverity: string;
  teamsDigest?: boolean; emailDigest?: boolean; webhookDigest?: boolean;
  digestFrequency?: string; digestHourUtc?: number; failureAlertThreshold?: number;
  /** MSP: one email a day summarising every client (install-wide). */
  mspDigestEnabled?: boolean; mspDigestHourUtc?: number; lastMspDigestAt?: string | null;
}

export interface ChannelHealth {
  channel: string; consecutiveFailures: number; healthy: boolean;
  lastAttemptAt?: string | null; lastSuccessAt?: string | null; lastError?: string | null;
}
export interface NotificationHealth {
  threshold: number; channels: ChannelHealth[]; anyFailing: boolean;
}

export interface ReportSchedule {
  id: string;
  /** MSP mode: the client the schedule belongs to; null = made before the install became MSP. */
  tenantId?: string | null;
  name: string;
  reportType: string;
  cadence: "daily" | "weekly" | "monthly";
  dayOfWeek: number;
  dayOfMonth: number;
  hourUtc: number;
  recipients: string;
  includeCsv: boolean;
  includePdf: boolean;
  enabled: boolean;
  lastRunAt?: string | null;
  lastRunStatus?: string | null;
  createdBy?: string | null;
  createdAt: string;
}

export interface ApiTokenInfo {
  id: string; name: string; prefix: string; scopes: string;
  createdAt: string; createdBy?: string | null; expiresAt?: string | null;
  lastUsedAt?: string | null; revokedAt?: string | null;
  /** MSP: the one client this token may read; null = install-wide. */
  tenantId?: string | null;
}

export interface ApiTokenCreated extends ApiTokenInfo {
  token: string;
}

export interface DigestMetric {
  label: string; value: string; delta?: number | null; deltaLabel: string; higherIsWorse: boolean;
}
export interface DigestTopAlert {
  policyName: string; severity: string; condition: string; metricValue: number; triggeredAt: string;
  category: string; status: string; assignedTo?: string | null;
}
export interface DigestPreview {
  subject: string; htmlBody: string; csv?: string | null; generatedAt: string;
  hasData: boolean; metrics: DigestMetric[]; topAlerts: DigestTopAlert[];
}

export interface CaGapFinding {
  severity: string; title: string; detail: string; recommendation: string;
}
export interface SharingPosture {
  configured: boolean; error?: string; partial?: boolean; notes?: string[];
  sharingCapability?: string | null; oneDriveSharingCapability?: string | null; defaultLinkType?: string | null;
  findings: CaGapFinding[];
}
export interface CaGapAnalysis {
  configured: boolean; policyCount: number; enabledCount?: number;
  findings: CaGapFinding[]; error?: string;
}

export interface EntityTimelineItem {
  at: string; type: "alert" | "activity"; severity: string; title: string; detail: string; alertId?: number | null;
}
export interface EntitySummary {
  kind: "user" | "device"; id: string;
  alertCount: number; openAlertCount: number; activityCount: number;
  firstSeen?: string | null; lastSeen?: string | null;
  alertsBySeverity: Record<string, number>;
}
export interface EntityProfile {
  summary: EntitySummary; timeline: EntityTimelineItem[]; found: boolean;
}

export interface NotificationLogEntry {
  id: number; triggeredAlertId: string; policyName: string;
  channel: string; target?: string; success: boolean; error?: string; sentAt: string;
}

export type AppRole = "Admin" | "Analyst" | "Viewer";
export interface AuthInfo {
  email: string;
  name: string;
  role: AppRole;
  isAdmin: boolean;
  canMutate: boolean;
}

export interface SecurityRecommendation {
  id: string;
  category: string;
  title: string;
  severity: "Critical" | "High" | "Medium" | "Low" | string;
  affectedCount: number;
  whyItMatters: string;
  remediationSteps: string[];
  portalBladeName: string;
  portalDeepLink: string;
}

export interface AlertBaselineRule {
  id: string;
  title: string;
  category: string;
  severity: string;
  description: string;
  isActive: boolean;
  ruleType: "Vigil365" | "NativeM365" | string;
  metric?: string;
  defaultThreshold?: number;
  nativePortalBlade?: string;
  nativePortalDeepLink?: string;
}

export interface AlertCoverageScorecard {
  totalRules: number;
  activeRules: number;
  coveragePercentage: number;
  rules: AlertBaselineRule[];
}
