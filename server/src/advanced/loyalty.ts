import { z } from 'zod';
import { maxReceiptTiyin } from '@tapora/shared/validation';
import { type Db, lockSale, conflict } from './common.js';

export const programInput = z.strictObject({
  enabled: z.boolean(),
  spendUnitTiyin: z.number().int().min(100).max(maxReceiptTiyin),
  pointsPerUnit: z.number().int().min(0).max(10_000),
  cashbackBps: z.number().int().min(0).max(10_000),
});

type Terms = { spendUnitTiyin: bigint; pointsPerUnit: number; cashbackBps: number };

function balances(amount: bigint, terms: Terms) {
  return {
    pointsDelta: (amount / terms.spendUnitTiyin) * BigInt(terms.pointsPerUnit),
    cashbackDeltaTiyin: amount * BigInt(terms.cashbackBps) / 10_000n,
  };
}

export async function refundTotal(tx: Db, receiptId: string) {
  const data = await tx.refund.aggregate({ where: { receiptId }, _sum: { amountTiyin: true } });
  return data._sum.amountTiyin ?? 0n;
}

export async function accrue(tx: Db, ownerId: string, receiptId: string) {
  const receipt = await lockSale(tx, receiptId, { ownerId });
  const existing = await tx.loyaltyAward.findUnique({ where: { receiptId }, select: { id: true } });
  if (existing) conflict('Loyalty was already awarded for this receipt.');
  const program = await tx.loyaltyProgram.findUnique({ where: { merchantId: receipt.merchantId } });
  if (!program?.enabled) conflict('This merchant has no active pilot loyalty program.');
  const { spendUnitTiyin, pointsPerUnit, cashbackBps } = program;
  const net = receipt.totalTiyin - await refundTotal(tx, receiptId);
  const award = await tx.loyaltyAward.create({
    data: {
      receiptId, ownerId, spendUnitTiyin, pointsPerUnit, cashbackBps,
      entries: { create: { source: 'EARN', ...balances(net, program) } },
    },
    select: { id: true },
  });
  return award.id;
}

// Caller holds the receipt row lock shared by refunds and accrual.
export async function reverseForRefund(tx: Db, receiptId: string, refundId: string, remainingTiyin: bigint) {
  const award = await tx.loyaltyAward.findUnique({ where: { receiptId } });
  if (!award) return;
  const { _sum } = await tx.loyaltyEntry.aggregate({
    where: { awardId: award.id }, _sum: { pointsDelta: true, cashbackDeltaTiyin: true },
  });
  const desired = balances(remainingTiyin, award);
  const pointsDelta = desired.pointsDelta - (_sum.pointsDelta ?? 0n);
  const cashbackDeltaTiyin = desired.cashbackDeltaTiyin - (_sum.cashbackDeltaTiyin ?? 0n);
  if (pointsDelta === 0n && cashbackDeltaTiyin === 0n) return;
  await tx.loyaltyEntry.create({ data: { awardId: award.id, source: refundId, pointsDelta, cashbackDeltaTiyin } });
}
