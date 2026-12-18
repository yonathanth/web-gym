export const SETTING_KEYS = {
  businessName: "business.name",
  businessDetails: "business.details",
  receipt: "receipt.settings",
  defaultVat: "tax.default_vat_bp",
  themeColor: "theme.color",
  approvalThreshold: "finance.approval_threshold",
  security: "security.policy",
  features: "app.features",
} as const;

export type SettingKey = (typeof SETTING_KEYS)[keyof typeof SETTING_KEYS];
