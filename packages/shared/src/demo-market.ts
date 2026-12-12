export const demoPath = '/demo-pos';
export const demoTerminal = 'demo-terminal';
export const demoApi = '/api/demo-pos';
export const demoLanguages = ['uz', 'ru', 'en'] as const;
export const demoCategories = ['drinks', 'fruits', 'vegetables', 'dairy', 'bakery', 'snacks', 'household'] as const;
export const demoPayments = ['cash', 'card', 'qr'] as const;

export type DemoLanguage = typeof demoLanguages[number];
export type DemoCategory = typeof demoCategories[number];
export type DemoPayment = typeof demoPayments[number];
export type DemoChannel = 'nfc' | 'qr';
export type DemoState = 'WAITING' | 'CONNECTED' | 'CONFIRMED' | 'COMPLETED' | 'EXPIRED' | 'CANCELLED';

export const demoDisclosure = {
  uz: 'TEST CHEKI — FISKAL HUJJAT EMAS',
  ru: 'ДЕМО — НЕ ФИСКАЛЬНЫЙ ЧЕК',
  en: 'DEMO — NOT A FISCAL RECEIPT',
} as const;

export const demoPaymentNames: Record<DemoPayment, Record<DemoLanguage, string>> = {
  cash: { uz: 'Naqd pul', ru: 'Наличные', en: 'Cash' },
  card: { uz: 'Bank kartasi', ru: 'Банковская карта', en: 'Bank card' },
  qr: { uz: 'QR toʻlov', ru: 'Оплата по QR', en: 'QR payment' },
};

const products = [
  ['water', 'drinks', 4500, 'Mineral suv', 'Минеральная вода', 'Mineral water'],
  ['juice', 'drinks', 14800, 'Apelsin sharbati', 'Апельсиновый сок', 'Orange juice'],
  ['tea', 'drinks', 18500, 'Koʻk choy', 'Зелёный чай', 'Green tea'],
  ['apple', 'fruits', 10900, 'Qizil olma', 'Красные яблоки', 'Red apples'],
  ['banana', 'fruits', 17000, 'Banan', 'Бананы', 'Bananas'],
  ['mandarin', 'fruits', 15500, 'Mandarin', 'Мандарины', 'Mandarins'],
  ['grape', 'fruits', 19500, 'Oq uzum', 'Зелёный виноград', 'Green grapes'],
  ['tomato', 'vegetables', 13200, 'Pomidor', 'Помидоры', 'Tomatoes'],
  ['cucumber', 'vegetables', 9400, 'Bodring', 'Огурцы', 'Cucumbers'],
  ['carrot', 'vegetables', 4800, 'Sabzi', 'Морковь', 'Carrots'],
  ['onion', 'vegetables', 3800, 'Piyoz', 'Лук', 'Onions'],
  ['milk', 'dairy', 14600, 'Sut', 'Молоко', 'Milk'],
  ['yogurt', 'dairy', 7800, 'Yogurt', 'Йогурт', 'Yogurt'],
  ['cheese', 'dairy', 27000, 'Pishloq', 'Сыр', 'Cheese'],
  ['kefir', 'dairy', 11500, 'Kefir', 'Кефир', 'Kefir'],
  ['non', 'bakery', 6000, 'Tandir non', 'Тандырная лепёшка', 'Tandoor flatbread'],
  ['croissant', 'bakery', 8500, 'Kruassan', 'Круассан', 'Croissant'],
  ['grain', 'bakery', 12800, 'Donli non', 'Зерновой хлеб', 'Wholegrain bread'],
  ['chocolate', 'snacks', 16000, 'Qora shokolad', 'Тёмный шоколад', 'Dark chocolate'],
  ['cookie', 'snacks', 11900, 'Pechenye', 'Печенье', 'Cookies'],
  ['nuts', 'snacks', 23500, 'Yongʻoqlar', 'Смесь орехов', 'Mixed nuts'],
  ['towel', 'household', 15500, 'Qogʻoz sochiq', 'Бумажные полотенца', 'Paper towels'],
  ['soap', 'household', 19200, 'Suyuq sovun', 'Жидкое мыло', 'Hand soap'],
  ['detergent', 'household', 34900, 'Yuvish vositasi', 'Средство для стирки', 'Laundry detergent'],
] as const satisfies ReadonlyArray<readonly [string, DemoCategory, number, string, string, string]>;

export const demoCatalog = products.map(([id, category, uzs, uz, ru, en]) => ({
  id, category, priceTiyin: uzs * 100, name: { uz, ru, en },
}));

export type DemoProduct = typeof demoCatalog[number];

export interface DemoReceipt {
  id: string;
  merchant: 'Tapora Market';
  terminal: string;
  occurredAt: string;
  payment: DemoPayment;
  status: 'SIMULATED_PAID';
  currency: 'UZS';
  isFiscal: false;
  totalTiyin: number;
  items: Array<{
    productId: string;
    name: Record<DemoLanguage, string>;
    quantity: number;
    unitPriceTiyin: number;
    lineTotalTiyin: number;
  }>;
}

export interface DemoDelivery {
  id: string;
  state: DemoState;
  expiresAt: string;
  code: string;
  qrUrl: string;
  nfcUrl: string;
}

export interface DemoGuest {
  id: string;
  state: DemoState;
  expiresAt: string;
  checkCode: string;
  receipt?: DemoReceipt;
}

export interface DemoDashboard {
  transactions: number;
  receipts: number;
  nfcClaims: number;
  qrClaims: number;
  delivered: number;
  averageSeconds: number | null;
  simulatedPaperAvoided: number;
}

export interface DemoOperator {
  dashboard: DemoDashboard;
  nfcUrl: string;
  latest: { receipt: DemoReceipt; delivery: DemoDelivery | null } | null;
}
