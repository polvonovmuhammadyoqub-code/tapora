import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import type { Config } from '../src/config.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';

export function totp(secret: string, now = Date.now()) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bytes: number[] = [];
  let bits = 0;
  let value = 0;
  for (const character of secret.toUpperCase().replace(/=+$/, '')) {
    const digit = alphabet.indexOf(character);
    assert.ok(digit >= 0);
    value = (value << 5) | digit;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((value >> bits) & 255);
    }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 30_000)));
  const digest = createHmac('sha1', Buffer.from(bytes)).update(counter).digest();
  return String((digest.readUInt32BE(digest.at(-1)! & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

export async function testIdentity(config: Config, password: string, verified = true) {
  const key = process.env.LOCAL_AUTH_ADMIN_KEY;
  assert.ok(key && ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(config.SUPABASE_URL).hostname));
  const provisioner = createClient(config.SUPABASE_URL, key, options);
  const email = `pilot-${randomUUID()}@tapora.test`;
  const created = await provisioner.auth.admin.createUser({ email, password, email_confirm: verified });
  assert.ok(created.data.user && !created.error, 'Could not provision a synthetic test account.');
  const client = createClient(config.SUPABASE_URL, config.SUPABASE_PUBLISHABLE_KEY, options);
  const signed = await client.auth.signInWithPassword({ email, password });
  if (verified) assert.ok(signed.data.session && !signed.error, 'Could not sign in a synthetic test account.');
  return { id: created.data.user.id, email, client, token: signed.data.session?.access_token ?? '' };
}

export async function testAdmin(config: Config, db: PrismaClient, password: string) {
  const identity = await testIdentity(config, password);
  await db.user.create({ data: { id: identity.id, isAdmin: true } });
  const enrollment = await identity.client.auth.mfa.enroll({ factorType: 'totp' });
  assert.ok(enrollment.data && !enrollment.error, 'Synthetic TOTP enrollment failed.');
  const secret = enrollment.data.totp.secret;
  const verified = await identity.client.auth.mfa.challengeAndVerify({
    factorId: enrollment.data.id, code: totp(secret),
  });
  assert.ok(verified.data && !verified.error, 'Synthetic TOTP verification failed.');
  const assurance = await identity.client.auth.mfa.getAuthenticatorAssuranceLevel(verified.data.access_token);
  assert.equal(assurance.data?.currentLevel, 'aal2');
  return { ...identity, mfaToken: verified.data.access_token, authenticatorCode: () => totp(secret) };
}
