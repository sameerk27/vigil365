// Plain names for the dashboard endpoints, as an admin knows the cards. Used to
// say which cards came back incomplete; an endpoint not listed is named by its path.
const PANEL_NAMES: Record<string, string> = {
  "overview": "Overview",
  "securescore": "Secure Score",
  "identity": "Identity",
  "devices": "Devices",
  "licenses": "Licences",
  "inactive-users": "Inactive users",
  "password-expiry": "Password expiry",
  "conditional-access": "Conditional Access",
  "signin-locations": "Sign-in locations",
  "defender-alerts": "Defender alerts",
  "security-incidents": "Security incidents",
  "privileged-roles": "Privileged roles",
  "dlp-alerts": "DLP alerts",
  "mde-vulnerabilities": "Endpoint alerts",
  "pim": "PIM activations",
  "email-protection": "Email protection",
  "purview": "Purview labels",
  "mdi-alerts": "Defender for Identity alerts",
  "mcas-alerts": "Defender for Cloud Apps alerts",
  "insider-risk": "Insider risk",
  "risk-detections": "Risk detections",
  "identity-health": "Identity sensor health",
  "attack-simulation": "Attack simulation",
};

export function panelName(url: string): string {
  const path = new URL(url, "http://localhost").pathname;
  const key = path.replace(/^.*\/api\/dashboard\//, "");
  return PANEL_NAMES[key] ?? path;
}
