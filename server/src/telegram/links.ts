import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { uuid } from '@tapora/shared/validation';

const receiptLink = z.strictObject({
  receiptId: uuid, ownerId: uuid, customerId: uuid, expiresAt: z.number().int(),
});
type LinkTarget = Omit<z.infer<typeof receiptLink>, 'expiresAt'>;

export function createReceiptLinks(origin: string, secret: string) {
  const key = createHmac('sha256', secret).update('tapora-telegram-receipt-links-v1').digest();

  function create(target: LinkTarget, now = Date.now()) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const encoded = Buffer.concat([
      cipher.update(JSON.stringify({ ...target, expiresAt: now + 15 * 60_000 })),
      cipher.final(),
    ]);
    const token = Buffer.concat([iv, cipher.getAuthTag(), encoded]).toString('base64url');
    return `${origin}/telegram/receipt#t=${token}`;
  }

  function read(token: string, now = Date.now()) {
    if (!/^[A-Za-z0-9_-]{80,350}$/.test(token)) return null;
    try {
      const bytes = Buffer.from(token, 'base64url');
      if (bytes.toString('base64url') !== token) return null;
      const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
      decipher.setAuthTag(bytes.subarray(12, 28));
      const decoded = Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]);
      const data = receiptLink.parse(JSON.parse(decoded.toString()));
      return data.expiresAt > now ? data : null;
    } catch {
      return null;
    }
  }

  return { create, read };
}
export type ReceiptLinks = ReturnType<typeof createReceiptLinks>;
