import { useState, type FormEvent } from 'react';
import type {
  BranchRow, BusinessActivityRow, CashierInvitation, CashierRow, InventoryMovementRow, InventoryReason,
  InventoryStockRow, LoyaltyProgramConfig, MerchantOffer, MutationResult, Paged,
  ProductRow, RefundReason, RefundRow, StaffReceipt, TelegramDeliveryRow, TelegramSettings,
  TerminalInfo,
} from '@tapora/shared';
import { useI18n } from '@tapora/shared/i18n';
import {
  ActivityIcon, BoxIcon, CheckIcon, GiftIcon, PlusIcon, RefundIcon, SendIcon,
  SettingsIcon, SparklesIcon, StoreIcon, TagIcon, TerminalIcon, TrashIcon, UsersIcon,
} from '@tapora/shared/icons';
import {
  ApiPendingBanner, CopyButton, EmptyState, Notice, SimulatedBadge, SkeletonList, errorText, mutate,
  request, todayTashkentDate, useResource,
} from '@tapora/shared/ui';

/* 1. CATALOG & PRODUCTS CRUD */
export function CatalogSection({ merchantId, token }: { merchantId: string; token: string }) {
  const { t, money } = useI18n();
  const [rev, setRev] = useState(0);
  const { data: products, error } = useResource<Paged<ProductRow>>(`/business/${merchantId}/products?page=1&limit=99`, token, rev);
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [priceUzs, setPriceUzs] = useState('');
  const [sharePrices, setSharePrices] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  async function createProduct(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      await mutate<MutationResult>(`/business/${merchantId}/products`, token, 'POST', {
        sku: sku.trim(),
        name: name.trim(),
        listPriceTiyin: Math.max(0, Math.round((Number(priceUzs) || 0) * 100)),
        active: true,
        sharePrices,
      });
      setSku('');
      setName('');
      setPriceUzs('');
      setRev((v) => v + 1);
      setMsg(t.save);
    } catch (failure) {
      setErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function patchProduct(product: ProductRow, patch: Partial<Pick<ProductRow, 'active' | 'sharePrices'>>) {
    setBusy(true);
    setErr('');
    try {
      await mutate<MutationResult>(`/business/${merchantId}/products/${product.id}`, token, 'PATCH', patch);
      setRev((v) => v + 1);
    } catch (failure) {
      setErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5 animate-fade-up">
      <form onSubmit={(e) => void createProduct(e)} className="tapora-surface grid gap-3 rounded-3xl p-5 sm:grid-cols-2 lg:grid-cols-5">
        <input className="tapora-input font-mono text-xs" value={sku} onChange={(e) => setSku(e.target.value)} placeholder={t.merchant.skuPlaceholder} required />
        <input className="tapora-input" value={name} onChange={(e) => setName(e.target.value)} placeholder={t.merchant.productNamePlaceholder} required />
        <input className="tapora-input tabular-nums" type="number" min={0} step="100" value={priceUzs} onChange={(e) => setPriceUzs(e.target.value)} placeholder={t.merchant.priceUzsPlaceholder} required />
        <label className="flex min-h-[44px] items-center gap-2 px-2 text-xs font-semibold">
          <input type="checkbox" checked={sharePrices} onChange={(e) => setSharePrices(e.target.checked)} className="h-5 w-5 accent-[var(--emerald)]" />
          <span>{t.merchant.sharePricesLabel}</span>
        </label>
        <button type="submit" disabled={busy} className="tapora-btn-primary text-xs">
          <PlusIcon size={15} />
          <span>{t.create}</span>
        </button>
      </form>

      {err && <Notice error>{err}</Notice>}
      {msg && <Notice>{msg}</Notice>}
      {error && <Notice error>{error}</Notice>}
      {!products && !error && <SkeletonList rows={3} />}

      {products && products.items.length === 0 && (
        <EmptyState icon={<TagIcon size={24} />} title={t.merchant.products} description={t.merchant.noCatalogProducts} />
      )}

      {products && products.items.length > 0 && (
        <div className="tapora-surface overflow-x-auto rounded-3xl p-5">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[var(--border-color)] text-xs text-[var(--text-muted)]">
              <tr>
                <th className="py-3 pr-3">{t.merchant.skuCol}</th>
                <th className="py-3 pr-3">{t.merchant.nameCol}</th>
                <th className="py-3 pr-3 text-right">{t.merchant.listPriceCol}</th>
                <th className="py-3 pr-3">{t.merchant.sharePricesCol}</th>
                <th className="py-3 text-right">{t.merchant.statusCol}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-color)]">
              {products.items.map((p) => (
                <tr key={p.id}>
                  <td className="py-3 pr-3 font-mono text-xs">{p.sku}</td>
                  <td className="py-3 pr-3 font-semibold">{p.name}</td>
                  <td className="tabular-nums py-3 pr-3 text-right font-bold">{money(p.listPriceTiyin)}</td>
                  <td className="py-3 pr-3">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void patchProduct(p, { sharePrices: !p.sharePrices })}
                      className="min-h-[38px] rounded-full border border-[var(--border-color)] px-3 text-xs font-semibold"
                    >
                      {p.sharePrices ? t.merchant.onLabel : t.merchant.offLabel}
                    </button>
                  </td>
                  <td className="py-3 text-right">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void patchProduct(p, { active: !p.active })}
                      className={`min-h-[38px] rounded-full px-3 text-xs font-bold ${
                        p.active ? 'bg-[var(--bg-emerald-soft)] text-[var(--emerald)] dark:text-[var(--mint)]' : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                      }`}
                    >
                      {p.active ? t.merchant.activeStatus : t.merchant.retiredStatus}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* 2. BRANCHES & CASHIERS */
export function BranchesCashiersSection({
  merchantId,
  token,
  terminals,
}: {
  merchantId: string;
  token: string;
  terminals: TerminalInfo[];
}) {
  const { t, lang } = useI18n();
  const wording = {
    uz: { invite: 'Kassirni taklif qilish', email: 'Tasdiqlangan elektron pochta', branch: 'Filialni tanlang' },
    ru: { invite: 'Пригласить кассира', email: 'Подтверждённая электронная почта', branch: 'Выберите филиал' },
    en: { invite: 'Invite cashier', email: 'Verified email address', branch: 'Select a branch' },
  }[lang];
  const [rev, setRev] = useState(0);
  const { data: branches, error: branchErr } = useResource<Paged<BranchRow>>(`/business/${merchantId}/branches?page=1&limit=99`, token, rev);
  const { data: cashiers, error: cashierErr } = useResource<Paged<CashierRow>>(`/business/${merchantId}/cashiers?page=1&limit=99`, token, rev);

  const [branchName, setBranchName] = useState('');
  const [cashierEmail, setCashierEmail] = useState('');
  const [invitation, setInvitation] = useState<CashierInvitation>();
  const [cashierStoreId, setCashierStoreId] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  async function createBranch(e: FormEvent) {
    e.preventDefault();
    if (!branchName.trim()) return;
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      await mutate<MutationResult>(`/business/${merchantId}/branches`, token, 'POST', { name: branchName.trim(), active: true });
      setBranchName('');
      setRev((v) => v + 1);
      setMsg(t.save);
    } catch (failure) {
      setErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function toggleBranch(branch: BranchRow) {
    setBusy(true);
    setErr('');
    try {
      await mutate<MutationResult>(`/business/${merchantId}/branches/${branch.id}`, token, 'PATCH', { active: !branch.active });
      setRev((v) => v + 1);
    } catch (failure) {
      setErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function inviteCashier(event: FormEvent) {
    event.preventDefault();
    if (!cashierEmail.trim() || !cashierStoreId) return;
    setBusy(true);
    setErr('');
    setInvitation(undefined);
    try {
      setInvitation(await request<CashierInvitation>(`/business/${merchantId}/cashier-invitations`, token, {
        method: 'POST', body: JSON.stringify({ email: cashierEmail, storeId: cashierStoreId }),
      }));
      setCashierEmail('');
    } catch (failure) {
      setErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function revokeCashier(userId: string) {
    setBusy(true);
    setErr('');
    try {
      await mutate<MutationResult>(`/business/${merchantId}/cashiers/${userId}`, token, 'DELETE');
      setRev((v) => v + 1);
    } catch (failure) {
      setErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6 animate-fade-up">
      {err && <Notice error>{err}</Notice>}
      {msg && <Notice>{msg}</Notice>}

      <div className="tapora-surface rounded-3xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <StoreIcon size={18} className="text-[var(--emerald)] dark:text-[var(--mint)]" />
          <h2 className="text-lg font-bold">{t.merchant.branchesTitle}</h2>
        </div>
        <form onSubmit={(e) => void createBranch(e)} className="flex flex-wrap gap-2">
          <input
            className="tapora-input flex-1 min-w-[200px]"
            value={branchName}
            onChange={(e) => setBranchName(e.target.value)}
            placeholder={t.merchant.newBranchPlaceholder}
            maxLength={120}
            required
          />
          <button type="submit" disabled={busy} className="tapora-btn-primary text-xs">
            <PlusIcon size={15} />
            <span>{t.create}</span>
          </button>
        </form>
        {branchErr && <Notice error>{branchErr}</Notice>}
        {!branches && !branchErr && <SkeletonList rows={2} />}
        <div className="grid gap-3 sm:grid-cols-2">
          {(branches?.items ?? []).map((b) => (
            <div key={b.id} className="tapora-subtle flex items-center justify-between gap-3 rounded-2xl p-4">
              <div className="min-w-0">
                <p className="truncate font-bold">{b.name}</p>
                <p className="font-mono text-[11px] text-[var(--text-muted)]">{b.id}</p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void toggleBranch(b)}
                className={`min-h-[38px] rounded-full px-3.5 text-xs font-bold ${
                  b.active ? 'bg-[var(--bg-emerald-soft)] text-[var(--emerald)] dark:text-[var(--mint)]' : 'bg-[var(--bg-surface)] text-[var(--text-muted)]'
                }`}
              >
                {b.active ? t.merchant.activeStatus : t.merchant.retiredStatus}
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="tapora-surface rounded-3xl p-6 space-y-3">
        <div className="flex items-center gap-2">
          <TerminalIcon size={18} className="text-[var(--emerald)] dark:text-[var(--mint)]" />
          <h3 className="text-base font-bold">{t.merchant.activeTerminalsTitle} ({terminals.length})</h3>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {terminals.map((term) => (
            <div key={term.id} className="tapora-subtle rounded-2xl px-4 py-3 text-xs">
              <p className="font-bold">{term.name} · {term.storeName}</p>
              <p className="font-mono text-[var(--text-muted)]">{term.id}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="tapora-surface rounded-3xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <UsersIcon size={18} className="text-[var(--emerald)] dark:text-[var(--mint)]" />
          <h2 className="text-lg font-bold">{t.merchant.cashiersTitle}</h2>
        </div>
        <form onSubmit={(e) => void inviteCashier(e)} className="grid gap-3 sm:grid-cols-[1.5fr_1fr_auto]">
          <input
            className="tapora-input font-mono text-xs"
            type="email"
            aria-label={wording.email}
            value={cashierEmail}
            onChange={(e) => setCashierEmail(e.target.value)}
            placeholder={wording.email}
            required
          />
          <select className="tapora-input" aria-label={wording.branch} required value={cashierStoreId} onChange={(e) => setCashierStoreId(e.target.value)}>
            <option value="">{wording.branch}</option>
            {(branches?.items ?? []).filter((b) => b.active).map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
          <button type="submit" disabled={busy} className="tapora-btn-primary text-xs">
            <CheckIcon size={15} />
            <span>{wording.invite}</span>
          </button>
        </form>
        {invitation && <div className="flex flex-wrap items-center gap-2">
          <input className="tapora-input min-w-0 flex-1 font-mono text-xs" readOnly value={invitation.url}
            aria-label={wording.invite} onFocus={(event) => event.currentTarget.select()} />
          <CopyButton value={invitation.url} />
        </div>}
        {cashierErr && <Notice error>{cashierErr}</Notice>}
        <ul className="divide-y divide-[var(--border-color)] text-xs">
          {(cashiers?.items ?? []).map((c) => {
            const branchNameFound = branches?.items.find((b) => b.id === c.storeId)?.name;
            return (
              <li key={c.userId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="font-mono font-semibold">{c.userId}</p>
                  <p className="text-[var(--text-muted)]">{branchNameFound ?? t.merchant.allBranches}</p>
                </div>
                <button type="button" disabled={busy} onClick={() => void revokeCashier(c.userId)} className="inline-flex h-10 w-10 items-center justify-center rounded-full text-red-600 hover:bg-[var(--bg-error-soft)]" aria-label={t.delete}>
                  <TrashIcon size={15} />
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

/* 3. INVENTORY & MOVEMENTS */
export function InventorySection({ merchantId, token }: { merchantId: string; token: string }) {
  const { t, dateTime, label } = useI18n();
  const [rev, setRev] = useState(0);
  const { data: branches } = useResource<Paged<BranchRow>>(`/business/${merchantId}/branches?page=1&limit=99`, token, rev);
  const { data: products } = useResource<Paged<ProductRow>>(`/business/${merchantId}/products?page=1&limit=99`, token, rev);
  const { data: stock, error: stockErr } = useResource<Paged<InventoryStockRow>>(`/business/${merchantId}/inventory?page=1&limit=99`, token, rev);
  const { data: movements } = useResource<Paged<InventoryMovementRow>>(`/business/${merchantId}/inventory/movements?page=1&limit=30`, token, rev);

  const [storeId, setStoreId] = useState('');
  const [productId, setProductId] = useState('');
  const [delta, setDelta] = useState('10');
  const [reason, setReason] = useState<InventoryReason>('RESTOCK');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const activeBranches = (branches?.items ?? []).filter((b) => b.active);
  const activeProducts = (products?.items ?? []).filter((p) => p.active);
  const targetStoreId = storeId || activeBranches[0]?.id || '';
  const targetProductId = productId || activeProducts[0]?.id || '';

  async function recordMovement(e: FormEvent) {
    e.preventDefault();
    if (!targetStoreId || !targetProductId) return;
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      await mutate<MutationResult>(`/business/${merchantId}/inventory/movements`, token, 'POST', {
        storeId: targetStoreId,
        productId: targetProductId,
        delta: Math.trunc(Number(delta)),
        reason,
      });
      setRev((v) => v + 1);
      setMsg(t.save);
    } catch (failure) {
      setErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5 animate-fade-up">
      <form onSubmit={(e) => void recordMovement(e)} className="tapora-surface grid gap-3 rounded-3xl p-5 sm:grid-cols-2 lg:grid-cols-5">
        <select className="tapora-input" value={targetStoreId} onChange={(e) => setStoreId(e.target.value)}>
          {activeBranches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <select className="tapora-input" value={targetProductId} onChange={(e) => setProductId(e.target.value)}>
          {activeProducts.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}
        </select>
        <input className="tapora-input tabular-nums" type="number" value={delta} onChange={(e) => setDelta(e.target.value)} placeholder="+/-" required />
        <select className="tapora-input" value={reason} onChange={(e) => setReason(e.target.value as InventoryReason)}>
          {(['OPENING', 'RESTOCK', 'SALE', 'RETURN', 'CORRECTION'] as InventoryReason[]).map((r) => (
            <option key={r} value={r}>{label(r)}</option>
          ))}
        </select>
        <button type="submit" disabled={busy || !targetStoreId || !targetProductId} className="tapora-btn-primary text-xs">
          <BoxIcon size={15} />
          <span>{t.merchant.adjustStockBtn}</span>
        </button>
      </form>

      {err && <Notice error>{err}</Notice>}
      {msg && <Notice>{msg}</Notice>}
      {stockErr && <Notice error>{stockErr}</Notice>}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="tapora-surface rounded-3xl p-5 space-y-3">
          <h3 className="text-base font-bold">{t.merchant.currentStockTitle}</h3>
          {!stock ? <SkeletonList rows={2} /> : stock.items.length === 0 ? <p className="text-xs text-[var(--text-muted)]">{t.merchant.noStockRows}</p> : (
            <ul className="divide-y divide-[var(--border-color)] text-sm">
              {stock.items.map((row) => {
                const bName = branches?.items.find((b) => b.id === row.storeId)?.name ?? row.storeId.slice(0, 8);
                const pName = products?.items.find((p) => p.id === row.productId)?.name ?? row.productId.slice(0, 8);
                return (
                  <li key={`${row.storeId}-${row.productId}`} className="flex justify-between py-2.5">
                    <div>
                      <strong>{pName}</strong>
                      <p className="text-xs text-[var(--text-muted)]">{bName}</p>
                    </div>
                    <span className="tabular-nums font-bold text-[var(--emerald)] dark:text-[var(--mint)]">{row.quantity}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="tapora-surface rounded-3xl p-5 space-y-3">
          <h3 className="text-base font-bold">{t.merchant.recentMovementsTitle}</h3>
          {!movements ? <SkeletonList rows={2} /> : movements.items.length === 0 ? <p className="text-xs text-[var(--text-muted)]">{t.merchant.noMovements}</p> : (
            <ul className="divide-y divide-[var(--border-color)] text-xs">
              {movements.items.map((m) => (
                <li key={m.id} className="flex justify-between py-2.5">
                  <div>
                    <span className="receipt-tag">{label(m.reason)}</span>
                    <p className="mt-1 text-[var(--text-muted)]">{dateTime(m.createdAt)}</p>
                  </div>
                  <span className={`tabular-nums text-sm font-bold ${m.delta >= 0 ? 'text-[var(--emerald)] dark:text-[var(--mint)]' : 'text-red-600'}`}>
                    {m.delta >= 0 ? `+${m.delta}` : m.delta}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

/* 4. REFUNDS */
export function RefundsSection({
  merchantId,
  token,
  receipts,
}: {
  merchantId: string;
  token: string;
  receipts: StaffReceipt[];
}) {
  const { t, money, dateTime, label } = useI18n();
  const [rev, setRev] = useState(0);
  const { data: refunds, error } = useResource<Paged<RefundRow>>(`/business/${merchantId}/refunds?page=1&limit=50`, token, rev);
  const [receiptId, setReceiptId] = useState('');
  const [externalRef, setExternalRef] = useState('');
  const [amountUzs, setAmountUzs] = useState('');
  const [reason, setReason] = useState<RefundReason>('RETURN');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const targetReceiptId = receiptId || receipts[0]?.id || '';

  async function submitRefund(e: FormEvent) {
    e.preventDefault();
    if (!targetReceiptId) return;
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      await mutate<MutationResult>(`/business/${merchantId}/refunds`, token, 'POST', {
        receiptId: targetReceiptId,
        externalRef: externalRef.trim() || `ref-${crypto.randomUUID().slice(0, 12)}`,
        amountTiyin: Math.max(1, Math.round((Number(amountUzs) || 0) * 100)),
        reason,
        occurredAt: new Date().toISOString(),
      });
      setExternalRef('');
      setAmountUzs('');
      setRev((v) => v + 1);
      setMsg(t.merchant.refundSaved);
    } catch (failure) {
      setErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5 animate-fade-up">
      <Notice>{t.merchant.refundNotice}</Notice>

      <form onSubmit={(e) => void submitRefund(e)} className="tapora-surface grid gap-3 rounded-3xl p-5 sm:grid-cols-2 lg:grid-cols-5">
        <select className="tapora-input" value={targetReceiptId} onChange={(e) => setReceiptId(e.target.value)} disabled={receipts.length === 0}>
          {receipts.map((r) => (
            <option key={r.id} value={r.id}>{r.externalSaleId} ({money(r.totalTiyin)})</option>
          ))}
        </select>
        <input className="tapora-input font-mono text-xs" value={externalRef} onChange={(e) => setExternalRef(e.target.value)} placeholder={t.merchant.externalRefPlaceholder} />
        <input className="tapora-input tabular-nums" type="number" min={1} step="100" value={amountUzs} onChange={(e) => setAmountUzs(e.target.value)} placeholder={t.merchant.amountUzsPlaceholder} required />
        <select className="tapora-input" value={reason} onChange={(e) => setReason(e.target.value as RefundReason)}>
          {(['RETURN', 'CANCELLED', 'PRICE_CORRECTION', 'OTHER'] as RefundReason[]).map((r) => (
            <option key={r} value={r}>{label(r)}</option>
          ))}
        </select>
        <button type="submit" disabled={busy || !targetReceiptId} className="tapora-btn-primary text-xs">
          <RefundIcon size={15} />
          <span>{t.merchant.recordRefundBtn}</span>
        </button>
      </form>

      {err && <Notice error>{err}</Notice>}
      {msg && <Notice>{msg}</Notice>}
      {error && <Notice error>{error}</Notice>}
      {!refunds && !error && <SkeletonList rows={2} />}

      {refunds && refunds.items.length > 0 && (
        <div className="tapora-surface rounded-3xl p-5">
          <ul className="divide-y divide-[var(--border-color)] text-sm">
            {refunds.items.map((rf) => (
              <li key={rf.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div>
                  <span className="receipt-tag">{label(rf.reason)}</span>
                  <span className="ml-2 font-mono text-xs font-semibold">{rf.externalRef}</span>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">{rf.receiptId.slice(0, 8)} · {dateTime(rf.occurredAt)}</p>
                </div>
                <strong className="tabular-nums text-red-600 dark:text-red-400">-{money(rf.amountTiyin)}</strong>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/* 5. LOYALTY & OFFERS */
export function LoyaltyOffersSection({ merchantId, token }: { merchantId: string; token: string }) {
  const { t, dateTime } = useI18n();
  const [rev, setRev] = useState(0);
  const { data: program, error: progErr } = useResource<LoyaltyProgramConfig | null>(`/business/${merchantId}/loyalty/program`, token, rev);
  const { data: offers, error: offErr } = useResource<Paged<MerchantOffer>>(`/business/${merchantId}/offers?page=1&limit=50`, token, rev);

  const [enabled, setEnabled] = useState<boolean | undefined>(undefined);
  const [spendUnitUzs, setSpendUnitUzs] = useState<string>('');
  const [pointsPerUnit, setPointsPerUnit] = useState<string>('');
  const [cashbackBps, setCashbackBps] = useState<string>('');

  const [offerTitle, setOfferTitle] = useState('');
  const [offerDesc, setOfferDesc] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const effEnabled = enabled ?? program?.enabled ?? true;
  const effSpendUnit = spendUnitUzs || String((program?.spendUnitTiyin ?? 100_000) / 100);
  const effPoints = pointsPerUnit || String(program?.pointsPerUnit ?? 1);
  const effBps = cashbackBps || String(program?.cashbackBps ?? 100);

  async function saveProgram(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      await mutate<MutationResult>(`/business/${merchantId}/loyalty/program`, token, 'PUT', {
        enabled: effEnabled,
        spendUnitTiyin: Math.max(100, Math.round((Number(effSpendUnit) || 1000) * 100)),
        pointsPerUnit: Math.max(0, Math.min(10_000, Math.trunc(Number(effPoints) || 0))),
        cashbackBps: Math.max(0, Math.min(10_000, Math.trunc(Number(effBps) || 0))),
      });
      setRev((v) => v + 1);
      setMsg(t.merchant.loyaltySaved);
    } catch (failure) {
      setErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function createOffer(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const now = new Date();
      const end = new Date(now.getTime() + 14 * 86_400_000);
      await mutate<MutationResult>(`/business/${merchantId}/offers`, token, 'POST', {
        title: offerTitle.trim(),
        description: offerDesc.trim(),
        startsAt: now.toISOString(),
        endsAt: end.toISOString(),
        active: true,
      });
      setOfferTitle('');
      setOfferDesc('');
      setRev((v) => v + 1);
      setMsg(t.merchant.offerCreated);
    } catch (failure) {
      setErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function toggleOffer(offer: MerchantOffer) {
    setBusy(true);
    setErr('');
    try {
      await mutate<MutationResult>(`/business/${merchantId}/offers/${offer.id}`, token, 'PATCH', { active: !offer.active });
      setRev((v) => v + 1);
    } catch (failure) {
      setErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6 animate-fade-up">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold">{t.merchant.loyalty} &amp; {t.merchant.offers}</h2>
        <SimulatedBadge />
      </div>

      {err && <Notice error>{err}</Notice>}
      {msg && <Notice>{msg}</Notice>}
      {progErr && <Notice error>{progErr}</Notice>}

      <form onSubmit={(e) => void saveProgram(e)} className="tapora-surface rounded-3xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold">{t.merchant.loyaltyTermsTitle}</h3>
          <label className="flex min-h-[44px] items-center gap-2 text-xs font-bold">
            <input type="checkbox" checked={effEnabled} onChange={(e) => setEnabled(e.target.checked)} className="h-5 w-5 accent-[var(--emerald)]" />
            <span>{t.merchant.enabledLabel}</span>
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="space-y-1 text-xs font-semibold text-[var(--text-secondary)]">
            <span>{t.merchant.spendUnitLabel}</span>
            <input className="tapora-input tabular-nums" type="number" min={1} value={effSpendUnit} onChange={(e) => setSpendUnitUzs(e.target.value)} />
          </label>
          <label className="space-y-1 text-xs font-semibold text-[var(--text-secondary)]">
            <span>{t.merchant.pointsPerUnitLabel}</span>
            <input className="tapora-input tabular-nums" type="number" min={0} max={10000} value={effPoints} onChange={(e) => setPointsPerUnit(e.target.value)} />
          </label>
          <label className="space-y-1 text-xs font-semibold text-[var(--text-secondary)]">
            <span>{t.merchant.cashbackBpsLabel}</span>
            <input className="tapora-input tabular-nums" type="number" min={0} max={10000} value={effBps} onChange={(e) => setCashbackBps(e.target.value)} />
          </label>
        </div>
        <button type="submit" disabled={busy} className="tapora-btn-primary text-xs">
          <GiftIcon size={15} />
          <span>{t.save}</span>
        </button>
      </form>

      <div className="tapora-surface rounded-3xl p-6 space-y-4">
        <h3 className="text-base font-bold">{t.merchant.partnerOffersTitle}</h3>
        <form onSubmit={(e) => void createOffer(e)} className="grid gap-3 sm:grid-cols-[1fr_1.5fr_auto]">
          <input className="tapora-input" value={offerTitle} onChange={(e) => setOfferTitle(e.target.value)} placeholder={t.merchant.offerTitlePlaceholder} maxLength={120} required />
          <input className="tapora-input" value={offerDesc} onChange={(e) => setOfferDesc(e.target.value)} placeholder={t.merchant.offerDescPlaceholder} maxLength={400} required />
          <button type="submit" disabled={busy} className="tapora-btn-primary text-xs">
            <SparklesIcon size={15} />
            <span>{t.create}</span>
          </button>
        </form>
        {offErr && <Notice error>{offErr}</Notice>}
        <ul className="divide-y divide-[var(--border-color)] text-sm">
          {(offers?.items ?? []).map((o) => (
            <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <p className="font-bold">{o.title}</p>
                <p className="text-xs text-[var(--text-secondary)]">{o.description}</p>
                <p className="text-[11px] text-[var(--text-muted)]">{dateTime(o.startsAt)} → {dateTime(o.endsAt)}</p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void toggleOffer(o)}
                className={`min-h-[38px] rounded-full px-3.5 text-xs font-bold ${
                  o.active ? 'bg-[var(--bg-emerald-soft)] text-[var(--emerald)] dark:text-[var(--mint)]' : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                }`}
              >
                {o.active ? t.merchant.activeStatus : t.merchant.pausedStatus}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/* 6. TELEGRAM REPORTING + ACTIVITY + INTEGRATIONS */
export function TelegramSection({ merchantId, token }: { merchantId: string; token: string }) {
  const { t, dateTime, label } = useI18n();
  const [rev, setRev] = useState(0);
  const { data: settings, error: settingsErr } = useResource<TelegramSettings>(`/business/${merchantId}/telegram/settings`, token, rev);
  const { data: deliveries, error: delErr } = useResource<Paged<TelegramDeliveryRow>>(`/business/${merchantId}/telegram/deliveries?page=1&limit=30`, token, rev);

  const [period, setPeriod] = useState<'day' | 'week' | 'month' | 'year'>('day');
  const [date, setDate] = useState(() => todayTashkentDate());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  async function toggleEnabled(next: boolean) {
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      await mutate<MutationResult>(`/business/${merchantId}/telegram/settings`, token, 'PUT', { enabled: next });
      setRev((v) => v + 1);
      setMsg(t.save);
    } catch (failure) {
      setErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function queueSnapshot(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      await mutate<MutationResult>(`/business/${merchantId}/telegram/deliveries`, token, 'POST', { period, date });
      setRev((v) => v + 1);
      setMsg(t.save);
    } catch (failure) {
      setErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5 animate-fade-up">
      {err && <Notice error>{err}</Notice>}
      {msg && <Notice>{msg}</Notice>}
      {settingsErr && <Notice error>{settingsErr}</Notice>}

      <div className="tapora-surface rounded-3xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">{t.merchant.telegram}</h2>
            <p className="text-xs text-[var(--text-muted)]">
              {t.merchant.telegramBotConfig} <strong>{settings?.configured ? t.merchant.yesConfigured : t.merchant.noConfigured}</strong>
            </p>
          </div>
          {settings && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void toggleEnabled(!settings.enabled)}
              className={settings.enabled ? 'tapora-btn-secondary text-xs' : 'tapora-btn-primary text-xs'}
            >
              {settings.enabled ? t.merchant.disableOwner : t.merchant.enableOwner}
            </button>
          )}
        </div>

        <form onSubmit={(e) => void queueSnapshot(e)} className="flex flex-wrap items-center gap-2 border-t border-[var(--border-color)] pt-4">
          <select className="tapora-input w-auto" value={period} onChange={(e) => setPeriod(e.target.value as typeof period)}>
            <option value="day">{t.merchant.daily}</option>
            <option value="week">{t.merchant.weekly}</option>
            <option value="month">{t.merchant.monthly}</option>
            <option value="year">{t.merchant.yearly}</option>
          </select>
          <input type="date" className="tapora-input w-auto" value={date} onChange={(e) => setDate(e.target.value)} required />
          <button type="submit" disabled={busy || !settings?.enabled} className="tapora-btn-primary text-xs">
            <SendIcon size={14} />
            <span>{t.merchant.queueSnapshotBtn}</span>
          </button>
        </form>
      </div>

      {delErr && <Notice error>{delErr}</Notice>}
      <div className="tapora-surface rounded-3xl p-5 space-y-3">
        <h3 className="text-base font-bold">{t.merchant.deliveryQueueTitle}</h3>
        {!deliveries ? <SkeletonList rows={2} /> : deliveries.items.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">{t.merchant.noDeliveries}</p>
        ) : (
          <ul className="divide-y divide-[var(--border-color)] text-xs">
            {deliveries.items.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div>
                  <span className="receipt-tag">{label(d.state)}</span>
                  <span className="ml-2 font-semibold">{d.period.toUpperCase()} · {d.periodStart.slice(0, 10)}</span>
                  <p className="mt-1 text-[var(--text-muted)]">{dateTime(d.createdAt)}</p>
                </div>
                <span className="font-mono text-[var(--text-muted)]">{d.id.slice(0, 8)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function ActivitySection({ merchantId, token }: { merchantId: string; token: string }) {
  const { t, dateTime } = useI18n();
  const { data, error } = useResource<Paged<BusinessActivityRow>>(`/business/${merchantId}/activity?page=1&limit=50`, token);

  return (
    <div className="space-y-4 animate-fade-up">
      {error && <Notice error>{error}</Notice>}
      {!data && !error && <SkeletonList rows={3} />}
      {data && (
        <div className="tapora-surface rounded-3xl p-5 space-y-3">
          <h2 className="text-lg font-bold">{t.merchant.activity}</h2>
          {data.items.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">{t.merchant.noActivity}</p>
          ) : (
            <ul className="divide-y divide-[var(--border-color)] text-xs">
              {data.items.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div>
                    <span className="receipt-tag">{row.action}</span>
                    <span className="ml-2 font-mono text-[var(--text-muted)]">{row.resourceId.slice(0, 12)}</span>
                  </div>
                  <span className="text-[var(--text-muted)]">{dateTime(row.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

export function IntegrationsBoundarySection() {
  const { t } = useI18n();
  return (
    <div className="space-y-4 animate-fade-up">
      <ApiPendingBanner
        title={t.merchant.integrations}
        detail={t.merchant.integrationsDetail}
        endpoint="docs/pos-integration.md"
      />
      <div className="tapora-surface rounded-3xl p-6 text-sm text-[var(--text-secondary)] space-y-2">
        <div className="flex items-center gap-2 font-bold text-[var(--text-primary)]">
          <SettingsIcon size={16} className="text-[var(--emerald)] dark:text-[var(--mint)]" />
          <span>{t.merchant.fiscalBoundaryTitle}</span>
        </div>
        <p>{t.nonFiscalHint}</p>
      </div>
    </div>
  );
}

export const MERCHANT_NAV_ICONS = {
  activity: <ActivityIcon size={16} />,
};
