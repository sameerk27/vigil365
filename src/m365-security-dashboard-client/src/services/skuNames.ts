/** Microsoft's API names a licence by a code. These are the common ones by their product name;
 *  any other code is shown as Microsoft sends it. */
const SKU_NAMES: Record<string, string> = {
  AAD_PREMIUM: "Microsoft Entra ID P1",
  AAD_PREMIUM_P2: "Microsoft Entra ID P2",
  DESKLESSPACK: "Office 365 F3",
  DEVELOPERPACK_E5: "Microsoft 365 E5 Developer",
  EMS: "Enterprise Mobility + Security E3",
  EMSPREMIUM: "Enterprise Mobility + Security E5",
  ENTERPRISEPACK: "Office 365 E3",
  ENTERPRISEPREMIUM: "Office 365 E5",
  EXCHANGEENTERPRISE: "Exchange Online Plan 2",
  EXCHANGESTANDARD: "Exchange Online Plan 1",
  FLOW_FREE: "Power Automate Free",
  MICROSOFT_365_COPILOT: "Microsoft 365 Copilot",
  O365_BUSINESS_ESSENTIALS: "Microsoft 365 Business Basic",
  O365_BUSINESS_PREMIUM: "Microsoft 365 Business Standard",
  POWER_BI_PRO: "Power BI Pro",
  POWER_BI_STANDARD: "Power BI Free",
  SPB: "Microsoft 365 Business Premium",
  SPE_E3: "Microsoft 365 E3",
  SPE_E5: "Microsoft 365 E5",
  SPE_F1: "Microsoft 365 F3",
  STANDARDPACK: "Office 365 E1",
};

export const skuName = (code: string): string => SKU_NAMES[code.toUpperCase()] ?? code;
