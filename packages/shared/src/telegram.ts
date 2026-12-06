export const telegramProvider = 'custom:tapora-telegram' as const;
export const telegramLocales = ['uz', 'ru', 'en'] as const;
export type TelegramLocale = typeof telegramLocales[number];

export const telegramPreferenceKeys = [
  'receiptNotices', 'refundNotices', 'warrantyNotices', 'cashbackNotices',
  'updateNotices', 'promotionNotices', 'testNotices',
] as const;
export type TelegramPreferenceKey = typeof telegramPreferenceKeys[number];

export type TelegramPreferences = Record<TelegramPreferenceKey, boolean> & { locale: TelegramLocale };
export type TelegramConnection = {
  connected: boolean;
  canLink: boolean;
  canDisconnect: boolean;
  connectedAt: string | null;
  preferences: TelegramPreferences | null;
};

export type TelegramCampaignInput = {
  kind: 'UPDATE' | 'PROMOTION' | 'TEST';
  audience: TelegramLocale | null;
  targetId: string | null;
  textUz: string;
  textRu: string | null;
  textEn: string | null;
};

export const telegramNoticeStates = ['PENDING', 'SENDING', 'SENT', 'FAILED', 'UNKNOWN', 'CANCELLED'] as const;
export type TelegramCampaignSummary = TelegramCampaignInput & {
  id: string;
  createdAt: string;
  counts: Record<typeof telegramNoticeStates[number], number>;
};
export type TelegramCampaignDetail = TelegramCampaignSummary & {
  audit: Array<{ id: string; actorId: string; action: string; createdAt: string }>;
};
