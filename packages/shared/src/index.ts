import type { ClaimChannel, ReceiptInput } from './validation.js';
import type { telegramProvider } from './telegram.js';

export type { ClaimChannel, ReceiptInput } from './validation.js';
export * from './phase2.js';
export const claimTokenPattern = /^[A-Za-z0-9_-]{43}$/;

export type StaffRole = 'OWNER' | 'MANAGER' | 'CASHIER';

export interface IngestionResult {
  receiptId: string;
  created: boolean;
  isFiscal: false;
}

export interface Handoff {
  channel: ClaimChannel;
  url: string;
  expiresAt: string;
  qrImage?: string;
}

export interface ReceiptSummary {
  id: string;
  merchantName: string;
  storeName: string;
  occurredAt: string;
  currency: 'UZS';
  isFiscal: false;
  totalTiyin: number;
}

export interface ReceiptDetail extends ReceiptSummary {
  items: Array<{
    position: number;
    name: string;
    quantity: number;
    unitPriceTiyin: number;
    lineTotalTiyin: number;
  }>;
}

export interface StaffReceipt extends ReceiptSummary {
  terminalId: string;
  externalSaleId: string;
  isClaimed: boolean;
}

export interface TerminalInfo {
  id: string;
  name: string;
  merchantId: string;
  merchantName: string;
  storeName: string;
  publicId?: string;
}

export type PairingState = 'WAITING' | 'CONNECTED' | 'CONFIRMED' | 'COMPLETED' | 'EXPIRED' | 'CANCELLED';

export interface PairingStatus {
  id: string;
  state: PairingState;
  expiresAt: string;
}

export interface StaffPairingStatus extends PairingStatus {
  telegramDelivery?: 'NOT_REQUESTED' | 'PENDING' | 'SENDING' | 'SENT' | 'FAILED' | 'UNKNOWN' | 'CANCELLED';
}

export interface StartedPairing extends PairingStatus {
  code: string;
  nfcUrl: string;
  qrUrl: string;
  qrImage: string;
}

export interface CustomerPairing extends PairingStatus {
  checkCode: string;
}

export interface PairingCompletion {
  receiptId: string;
  saved: boolean;
  guestUntil: string;
}

export const pairingCodePattern = /^[A-F0-9]{12}$/;

export interface Profile {
  id: string;
  isAdmin: boolean;
  adminMfa?: boolean;
  memberships: Array<{ merchantId: string; merchantName: string; role: StaffRole }>;
}

export type ApplicationState = 'PENDING' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';
export interface BusinessApplicationInput {
  fullName: string;
  phone: string;
  businessName: string;
  stir: string;
  branchName: string;
  details: string;
}
export interface BusinessApplication extends BusinessApplicationInput {
  id: string;
  userId: string;
  merchantId: string | null;
  state: ApplicationState;
  createdAt: string;
  reviewedAt: string | null;
}
export interface CashierInvitation {
  id: string;
  url: string;
  expiresAt: string;
}
export interface PilotStats {
  merchants: number;
  branches: number;
  terminals: number;
  users: number;
  receipts: number;
  pendingApplications: number;
}
export interface PilotTerminal {
  id: string;
  publicId: string;
  merchantId: string;
  storeId: string;
  name: string;
  active: boolean;
}

export interface AuditEntry {
  id: string;
  merchantId: string;
  merchantName: string;
  actorId: string;
  actorType: string;
  action: 'RECEIPT_INGESTED' | 'CLAIM_ISSUED' | 'RECEIPT_CLAIMED';
  resourceId: string;
  createdAt: string;
}

export interface PublicConfig {
  supabaseUrl: string;
  supabasePublishableKey: string;
  telegram?: { provider: typeof telegramProvider; username: string };
}

export const receiptUpdatedEvent = 'receipts:updated';

export function simulatedSale(terminalId: string, id: string, now = new Date()): ReceiptInput {
  return {
    terminalId,
    externalSaleId: `sim-${id}`,
    occurredAt: now.toISOString(),
    currency: 'UZS',
    totalTiyin: 3_800_000,
    items: [
      { name: 'Non bread', quantity: 2, unitPriceTiyin: 650_000 },
      { name: 'Green tea', quantity: 1, unitPriceTiyin: 2_500_000 },
    ],
  };
}

export * from './telegram.js';

export interface ShopMenu {
  products: Array<{ id: string; name: string; listPriceTiyin: number }>;
  offers: Array<{ id: string; title: string; description: string; endsAt: string; simulated: true }>;
}

export interface CheckoutProduct {
  id: string;
  name: string;
  sku: string;
  listPriceTiyin: number;
}
