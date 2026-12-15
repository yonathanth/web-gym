export const SETTING_KEYS = {
  businessName: "business.name",
  themeColor: "theme.color",
  approvalThreshold: "finance.approval_threshold",
} as const;

export type SettingKey = (typeof SETTING_KEYS)[keyof typeof SETTING_KEYS];
