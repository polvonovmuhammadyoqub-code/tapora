import type { ReceiptSummary } from './index.js';

export type PaymentMethod = 'UNKNOWN' | 'CASH' | 'CARD' | 'TRANSFER' | 'WALLET' | 'OTHER';

export interface Paged<T> {
  items: T[];
  page: number;
  limit: number;
  hasMore: boolean;
}

export interface MutationResult {
  id: string;
  replayed: boolean;
}

export interface SpendingCategoryRef {
  id: string;
  name: string;
}

export interface CustomerReceiptSummary extends ReceiptSummary {
  merchantId: string;
  paymentMethod: PaymentMethod;
  category: SpendingCategoryRef | null;
}

export interface CustomerReceiptDetail extends CustomerReceiptSummary {
  refundTiyin: number;
  netTiyin: number;
  items: Array<{
    position: number;
    name: string;
    quantity: number;
    productId: string | null;
    comparableId: string | null;
    unitPriceTiyin: number;
    lineTotalTiyin: number;
  }>;
}

export interface SpendingCategorySummary {
  categoryId: string | null;
  name: string | null;
  receiptCount: number;
  grossTiyin: string;
  refundTiyin: string;
  netTiyin: string;
}

export interface SpendingSummary {
  from: string;
  to: string;
  timezone: string;
  currency: 'UZS';
  receiptCount: number;
  grossTiyin: string;
  refundTiyin: string;
  netTiyin: string;
  categories: SpendingCategorySummary[];
}

export interface WarrantyRecord {
  id: string;
  receiptId: string;
  position: number;
  expiresOn: string;
  details: string | null;
}

export interface ShoppingListSummary {
  id: string;
  name: string;
  createdAt: string;
  itemCount: number;
}

export interface ShoppingListItemRecord {
  id: string;
  name: string;
  quantity: number;
  checked: boolean;
}

export type FamilyShareState = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'REVOKED';

export interface FamilyShareRecord {
  id: string;
  direction: 'OUTGOING' | 'INCOMING';
  accountId: string;
  state: FamilyShareState;
  expiresAt: string;
  createdAt: string;
  receiptId?: string;
}

export interface PriceHistoryObservation {
  receiptId: string;
  position: number;
  name: string;
  quantity: number;
  unitPriceTiyin: number;
  merchantName: string;
  occurredAt: string;
}

export interface ComparableProduct {
  id: string;
  gtin: string;
  name: string;
  packageLabel: string;
  verifiedAt: string;
}

export interface ComparablePriceQuote {
  product: ComparableProduct;
  currency: 'UZS';
  basis: 'PILOT_RECEIPT_OBSERVATIONS';
  windowDays: number;
  minimumReceipts: number;
  stores: Array<{
    storeId: string;
    storeName: string;
    merchantName: string;
    minUnitPriceTiyin: number;
    maxUnitPriceTiyin: number;
    receiptCount: number;
    lastObservedDate: string;
  }>;
}

export interface LoyaltyBalance {
  merchantId: string;
  merchantName: string;
  points: string;
  cashbackTiyin: string;
}

export interface LoyaltyLedgerEntry {
  id: string;
  merchantId: string;
  receiptId: string;
  kind: 'EARN' | 'REFUND_REVERSAL';
  occurredAt: string;
  pointsDelta: string;
  cashbackDeltaTiyin: string;
}

export interface CustomerLoyaltyResponse {
  simulated: true;
  balances: LoyaltyBalance[];
  entries: Paged<LoyaltyLedgerEntry>;
}

export interface CustomerOffer {
  id: string;
  merchantId: string;
  merchantName: string;
  title: string;
  description: string;
  startsAt: string;
  endsAt: string;
  active: boolean;
  simulated: true;
}

export interface PaperSavingsResponse {
  digitalReceiptCount: number;
  potentialPaperLengthMm: number;
  potentialPaperAreaMm2: number;
  actualPaperSavedMm: null;
  assumption: {
    optionalCopyPerDigitalReceipt: number;
    copyLengthMm: number;
    copyWidthMm: number;
  };
}

export interface AssistantConsent {
  enabled: boolean;
  updatedAt: string | null;
  providerConnected: false;
}

export interface AssistantContext {
  month: string;
  timezone: string;
  currency: 'UZS';
  providerConnected: false;
  summary: { receiptCount: number; netSpendingTiyin: string } | null;
}

/* Business / Merchant Phase 2 Contracts */

export interface BusinessPaymentMethodRow {
  paymentMethod: PaymentMethod;
  transactionCount: number;
  refundCount: number;
  revenueTiyin: string;
  refundTiyin: string;
  netSalesTiyin: string;
}

export interface BusinessProductRow {
  productId: string | null;
  name: string;
  unitsSold: number;
  transactionCount: number;
  revenueTiyin: string;
}

export interface BusinessAnalytics {
  period: 'day' | 'week' | 'month' | 'year';
  timezone: string;
  startDate: string;
  endDateExclusive: string;
  currency: 'UZS';
  revenueTiyin: string;
  refundTiyin: string;
  netSalesTiyin: string;
  transactionCount: number;
  refundCount: number;
  averageReceiptTiyin: string;
  paymentMethods: BusinessPaymentMethodRow[];
  products: BusinessProductRow[];
}

export interface BranchRow {
  id: string;
  name: string;
  active: boolean;
}

export interface CashierRow {
  userId: string;
  storeId: string | null;
  role: 'CASHIER';
}

export interface ProductRow {
  id: string;
  merchantId: string;
  sku: string;
  name: string;
  listPriceTiyin: number;
  active: boolean;
  sharePrices: boolean;
  comparableId: string | null;
}

export type InventoryReason = 'OPENING' | 'RESTOCK' | 'SALE' | 'RETURN' | 'CORRECTION';

export interface InventoryStockRow {
  merchantId: string;
  storeId: string;
  productId: string;
  quantity: number;
}

export interface InventoryMovementRow {
  id: string;
  merchantId: string;
  storeId: string;
  productId: string;
  delta: number;
  reason: InventoryReason;
  createdAt: string;
}

export type RefundReason = 'RETURN' | 'CANCELLED' | 'PRICE_CORRECTION' | 'OTHER';

export interface RefundRow {
  id: string;
  merchantId: string;
  receiptId: string;
  externalRef: string;
  amountTiyin: number;
  reason: RefundReason;
  occurredAt: string;
  createdAt: string;
}

export interface LoyaltyProgramConfig {
  merchantId: string;
  enabled: boolean;
  spendUnitTiyin: number;
  pointsPerUnit: number;
  cashbackBps: number;
  simulated: true;
}

export interface MerchantOffer {
  id: string;
  merchantId: string;
  title: string;
  description: string;
  startsAt: string;
  endsAt: string;
  active: boolean;
  simulated: true;
}

export interface BusinessActivityRow {
  id: string;
  actorId: string;
  merchantId: string | null;
  action: string;
  resourceId: string;
  createdAt: string;
}

export interface TelegramSettings {
  enabled: boolean;
  configured: boolean;
}

export interface TelegramDeliveryRow {
  id: string;
  period: 'day' | 'week' | 'month' | 'year';
  periodStart: string;
  state: 'PENDING' | 'SENDING' | 'SENT' | 'FAILED' | 'UNKNOWN' | 'CANCELLED';
  createdAt: string;
  attemptedAt: string | null;
  completedAt: string | null;
}
