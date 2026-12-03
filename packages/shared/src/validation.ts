import { z } from 'zod';
import { claimTokenPattern } from './index.js';

export const maxReceiptTiyin = 100_000_000_000;
export const uuid = z.uuid().transform((value) => value.toLowerCase());
export const identifier = z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/);
export const claimChannel = z.enum(['QR', 'NFC']);
export const claimToken = z.string().regex(claimTokenPattern);
export const paymentMethod = z.enum(['UNKNOWN', 'CASH', 'CARD', 'TRANSFER', 'WALLET', 'OTHER']);

const money = z.number().int().min(0).max(maxReceiptTiyin);
const itemInput = z.strictObject({
  name: z.string().trim().min(1).max(160),
  quantity: z.number().int().min(1).max(10_000),
  unitPriceTiyin: money,
  productId: uuid.optional(),
});

export const receiptInput = z.strictObject({
  terminalId: uuid,
  externalSaleId: identifier,
  occurredAt: z.iso.datetime({ offset: true, precision: 3 }),
  currency: z.literal('UZS'),
  paymentMethod: paymentMethod.optional(),
  totalTiyin: money,
  items: z.array(itemInput).min(1).max(100),
}).superRefine((receipt, context) => {
  let total = 0;
  for (const [index, item] of receipt.items.entries()) {
    const lineTotal = item.quantity * item.unitPriceTiyin;
    if (lineTotal > maxReceiptTiyin) {
      context.addIssue({ code: 'custom', path: ['items', index], message: 'Line total exceeds limit.' });
      return;
    }
    total += lineTotal;
  }
  if (total !== receipt.totalTiyin) {
    context.addIssue({ code: 'custom', path: ['totalTiyin'], message: 'Total must equal the line totals.' });
  }
});

export type ReceiptInput = z.infer<typeof receiptInput>;
export type ClaimChannel = z.infer<typeof claimChannel>;
