import { useState, type FormEvent } from 'react';
import type {
  AssistantConsent, AssistantContext, ComparablePriceQuote, ComparableProduct,
  CustomerLoyaltyResponse, CustomerOffer, CustomerReceiptDetail, CustomerReceiptSummary,
  FamilyShareRecord, MutationResult, Paged, PaperSavingsResponse, PriceHistoryObservation,
  ShoppingListItemRecord, ShoppingListSummary, SpendingCategoryRef, SpendingSummary,
  WarrantyRecord,
} from '@tapora/shared';
import { BarTrendChart, DonutChart } from '@tapora/shared/charts';
import { useI18n } from '@tapora/shared/i18n';
import {
  CheckIcon, ChecklistIcon, GiftIcon, LeafIcon, PlusIcon, ReceiptIcon, RefreshIcon,
  SearchIcon, SendIcon, ShieldIcon, SparklesIcon, TagIcon, TrashIcon, UsersIcon,
} from '@tapora/shared/icons';
import {
  ApiPendingBanner, CopyButton, EmptyState, Notice, SimulatedBadge,
  SkeletonList, StatCard, addDaysYmd, errorText, mutate, request, todayTashkentDate, useResource,
} from '@tapora/shared/ui';
import { answerReceiptQuestion } from './CustomerHelpers';

/* 1. SPENDING ANALYTICS + CATEGORIES */
export function AnalyticsSection({ accessToken }: { accessToken: string }) {
  const { t, moneyBig } = useI18n();
  const today = todayTashkentDate();
  const [from, setFrom] = useState(() => addDaysYmd(today, -30));
  const [to, setTo] = useState(() => addDaysYmd(today, 1));
  const [rev, setRev] = useState(0);
  const [catName, setCatName] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const { data: spending, error: spendErr } = useResource<SpendingSummary>(
    `/customer/spending?from=${from}&to=${to}`,
    accessToken,
    rev,
  );
  const { data: cats } = useResource<Paged<SpendingCategoryRef>>('/customer/categories?page=1&limit=99', accessToken, rev);

  async function createCategory(e: FormEvent) {
    e.preventDefault();
    if (!catName.trim()) return;
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      await mutate<MutationResult>('/customer/categories', accessToken, 'POST', { name: catName.trim() });
      setCatName('');
      setRev((v) => v + 1);
      setMsg(t.save);
    } catch (failure) {
      setErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  const palette = ['#0E6B4B', '#1FB881', '#2B6CB0', '#D69E2E', '#805AD5', '#6C7F79'];
  const slices = (spending?.categories ?? []).map((c, idx) => ({
    label: c.name ?? 'Uncategorized',
    value: Math.max(0, Number(BigInt(c.netTiyin))),
    color: palette[idx % palette.length] ?? '#0E6B4B',
  }));
  const barData = (spending?.categories ?? []).map((c) => ({
    label: c.name ?? 'Other',
    value: Math.max(0, Number(BigInt(c.netTiyin))),
  }));

  return (
    <div className="space-y-6 animate-fade-up">
      <div className="tapora-surface rounded-3xl p-5 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-xl font-bold">{t.customer.analytics}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <input type="date" className="tapora-input w-auto" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From date" />
            <span className="text-xs text-[var(--text-muted)]">→</span>
            <input type="date" className="tapora-input w-auto" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To date" />
            <button type="button" onClick={() => setRev((v) => v + 1)} className="tapora-btn-secondary text-xs">
              <RefreshIcon size={14} />
            </button>
          </div>
        </div>

        {spendErr && <Notice error>{spendErr}</Notice>}
        {!spending && !spendErr && <SkeletonList rows={3} />}
        {spending && (
          <div className="grid gap-4 sm:grid-cols-4">
            <StatCard accent label={t.customer.totalSpent} value={moneyBig(spending.netTiyin)} icon={<ReceiptIcon size={18} />} />
            <StatCard label={t.merchant.revenue} value={moneyBig(spending.grossTiyin)} />
            <StatCard label={t.merchant.refundsTotal} value={moneyBig(spending.refundTiyin)} />
            <StatCard label={t.customer.savedReceipts} value={String(spending.receiptCount)} />
          </div>
        )}
      </div>

      {spending && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="tapora-surface rounded-3xl p-6 space-y-4">
            <h3 className="text-base font-bold">{t.customer.categories}</h3>
            <DonutChart
              slices={slices}
              centerLabel={t.customer.total}
              centerValue={moneyBig(spending.netTiyin)}
              formatValue={(v) => moneyBig(v)}
            />
          </div>
          <div className="tapora-surface rounded-3xl p-6 space-y-4">
            <h3 className="text-base font-bold">{t.customer.analytics}</h3>
            <BarTrendChart data={barData} formatValue={(v) => moneyBig(v)} emptyLabel={t.customer.noReceipts} />
          </div>
        </div>
      )}

      {/* Manage Categories */}
      <div className="tapora-surface rounded-3xl p-6 space-y-4">
        <h3 className="text-base font-bold">{t.customer.categories}</h3>
        <form onSubmit={(e) => void createCategory(e)} className="flex flex-wrap gap-2">
          <input
            className="tapora-input flex-1 min-w-[200px]"
            value={catName}
            onChange={(e) => setCatName(e.target.value)}
            placeholder="Groceries, Electronics, Pharmacy…"
            maxLength={80}
            required
          />
          <button type="submit" disabled={busy} className="tapora-btn-primary text-xs">
            <PlusIcon size={15} />
            <span>{t.create}</span>
          </button>
        </form>
        {err && <Notice error>{err}</Notice>}
        {msg && <Notice>{msg}</Notice>}
        <div className="flex flex-wrap gap-2">
          {(cats?.items ?? []).map((c) => (
            <span key={c.id} className="receipt-tag">{c.name}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

/* 2. WARRANTIES */
export function WarrantiesSection({
  accessToken,
  receipts,
}: {
  accessToken: string;
  receipts: CustomerReceiptSummary[];
}) {
  const { t } = useI18n();
  const [rev, setRev] = useState(0);
  const { data: list, error } = useResource<Paged<WarrantyRecord>>('/customer/warranties?page=1&limit=50', accessToken, rev);

  const [selectedReceiptId, setSelectedReceiptId] = useState('');
  const targetReceiptId = selectedReceiptId || receipts[0]?.id || '';
  const { data: receiptDetail } = useResource<CustomerReceiptDetail>(
    targetReceiptId ? `/customer/receipts/${targetReceiptId}` : null,
    accessToken,
  );

  const [position, setPosition] = useState(0);
  const [expiresOn, setExpiresOn] = useState(() => addDaysYmd(todayTashkentDate(), 365));
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  async function addWarranty(e: FormEvent) {
    e.preventDefault();
    if (!targetReceiptId) return;
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      await mutate<MutationResult>('/customer/warranties', accessToken, 'POST', {
        receiptId: targetReceiptId,
        position,
        expiresOn,
        ...(details.trim() ? { details: details.trim() } : {}),
      });
      setDetails('');
      setRev((v) => v + 1);
      setMsg(t.save);
    } catch (failure) {
      setErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function removeWarranty(id: string) {
    setBusy(true);
    setErr('');
    try {
      await mutate<MutationResult>(`/customer/warranties/${id}`, accessToken, 'DELETE');
      setRev((v) => v + 1);
    } catch (failure) {
      setErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5 animate-fade-up">
      <form onSubmit={(e) => void addWarranty(e)} className="tapora-surface grid gap-3 rounded-3xl p-5 sm:grid-cols-2 lg:grid-cols-5">
        <select
          className="tapora-input"
          value={targetReceiptId}
          onChange={(e) => { setSelectedReceiptId(e.target.value); setPosition(0); }}
          disabled={receipts.length === 0}
        >
          {receipts.map((r) => (
            <option key={r.id} value={r.id}>{r.merchantName} ({r.occurredAt.slice(0, 10)})</option>
          ))}
        </select>

        <select
          className="tapora-input"
          value={position}
          onChange={(e) => setPosition(Number(e.target.value))}
          disabled={!receiptDetail?.items.length}
        >
          {(receiptDetail?.items ?? []).map((item) => (
            <option key={item.position} value={item.position}>#{item.position + 1}: {item.name}</option>
          ))}
        </select>

        <input type="date" className="tapora-input" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} required />

        <input
          className="tapora-input"
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          placeholder="Serial / Warranty note"
          maxLength={300}
        />

        <button type="submit" disabled={busy || !receiptDetail?.items.length} className="tapora-btn-primary text-xs">
          <PlusIcon size={15} />
          <span>{t.save}</span>
        </button>
      </form>

      {err && <Notice error>{err}</Notice>}
      {msg && <Notice>{msg}</Notice>}
      {error && <Notice error>{error}</Notice>}
      {!list && !error && <SkeletonList rows={3} />}

      {list && list.items.length === 0 && (
        <EmptyState icon={<ShieldIcon size={24} />} title={t.customer.warranties} description={t.customer.noReceiptsHint} />
      )}

      {list && list.items.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {list.items.map((w) => (
            <div key={w.id} className="tapora-surface flex items-start justify-between gap-3 rounded-2xl p-4">
              <div className="min-w-0 space-y-1">
                <a href={`/receipt/${w.receiptId}`} className="text-sm font-bold text-[var(--emerald)] hover:underline">
                  Receipt {w.receiptId.slice(0, 8)} · Line #{w.position + 1}
                </a>
                <p className="text-xs font-semibold text-[var(--text-primary)]">Expires: {w.expiresOn}</p>
                {w.details && <p className="text-xs text-[var(--text-secondary)] break-words">{w.details}</p>}
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void removeWarranty(w.id)}
                className="text-[var(--text-muted)] hover:text-red-500"
                aria-label={t.delete}
              >
                <TrashIcon size={16} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* 3. SHOPPING LISTS */
export function ShoppingListsSection({ accessToken }: { accessToken: string }) {
  const { t } = useI18n();
  const [rev, setRev] = useState(0);
  const { data: lists, error } = useResource<Paged<ShoppingListSummary>>('/customer/shopping-lists?page=1&limit=50', accessToken, rev);

  const [selectedListId, setSelectedListId] = useState('');
  const activeListId = selectedListId || lists?.items[0]?.id || '';
  const { data: itemsPage } = useResource<Paged<ShoppingListItemRecord>>(
    activeListId ? `/customer/shopping-lists/${activeListId}/items?page=1&limit=99` : null,
    accessToken,
    rev,
  );

  const [newListName, setNewListName] = useState('');
  const [newItemName, setNewItemName] = useState('');
  const [newItemQty, setNewItemQty] = useState(1);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function createList(e: FormEvent) {
    e.preventDefault();
    if (!newListName.trim()) return;
    setBusy(true);
    setErr('');
    try {
      const res = await mutate<MutationResult>('/customer/shopping-lists', accessToken, 'POST', { name: newListName.trim() });
      setNewListName('');
      setSelectedListId(res.id);
      setRev((v) => v + 1);
    } catch (failure) {
      setErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function deleteList(id: string) {
    setBusy(true);
    setErr('');
    try {
      await mutate<MutationResult>(`/customer/shopping-lists/${id}`, accessToken, 'DELETE');
      if (selectedListId === id) setSelectedListId('');
      setRev((v) => v + 1);
    } catch (failure) {
      setErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function addItem(e: FormEvent) {
    e.preventDefault();
    if (!activeListId || !newItemName.trim()) return;
    setBusy(true);
    setErr('');
    try {
      await mutate<MutationResult>(`/customer/shopping-lists/${activeListId}/items`, accessToken, 'POST', {
        name: newItemName.trim(),
        quantity: Math.max(1, Math.min(10_000, newItemQty)),
        checked: false,
      });
      setNewItemName('');
      setNewItemQty(1);
      setRev((v) => v + 1);
    } catch (failure) {
      setErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function toggleItem(item: ShoppingListItemRecord) {
    if (!activeListId) return;
    setBusy(true);
    setErr('');
    try {
      await mutate<MutationResult>(
        `/customer/shopping-lists/${activeListId}/items/${item.id}`,
        accessToken,
        'PATCH',
        { checked: !item.checked },
      );
      setRev((v) => v + 1);
    } catch (failure) {
      setErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function deleteItem(itemId: string) {
    if (!activeListId) return;
    setBusy(true);
    setErr('');
    try {
      await mutate<MutationResult>(`/customer/shopping-lists/${activeListId}/items/${itemId}`, accessToken, 'DELETE');
      setRev((v) => v + 1);
    } catch (failure) {
      setErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[280px_1fr] animate-fade-up">
      <div className="tapora-surface rounded-3xl p-5 space-y-4">
        <h2 className="text-base font-bold">{t.customer.lists}</h2>
        <form onSubmit={(e) => void createList(e)} className="flex gap-2">
          <input
            className="tapora-input"
            value={newListName}
            onChange={(e) => setNewListName(e.target.value)}
            placeholder="Weekly Market…"
            maxLength={100}
            required
          />
          <button type="submit" disabled={busy} className="tapora-btn-primary shrink-0 px-3">
            <PlusIcon size={15} />
          </button>
        </form>
        {error && <Notice error>{error}</Notice>}
        {!lists && !error && <SkeletonList rows={2} />}
        <ul className="space-y-1.5">
          {(lists?.items ?? []).map((list) => (
            <li key={list.id} className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setSelectedListId(list.id)}
                className={`flex flex-1 items-center justify-between rounded-2xl px-3 py-2 text-left text-xs font-semibold ${
                  list.id === activeListId
                    ? 'bg-[var(--bg-emerald-soft)] text-[var(--emerald)]'
                    : 'hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <span className="truncate">{list.name}</span>
                <span className="tabular-nums opacity-75">{list.itemCount}</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void deleteList(list.id)}
                className="p-1.5 text-[var(--text-muted)] hover:text-red-500"
                aria-label={t.delete}
              >
                <TrashIcon size={14} />
              </button>
            </li>
          ))}
        </ul>
      </div>

      <div className="tapora-surface rounded-3xl p-6 space-y-4">
        {err && <Notice error>{err}</Notice>}
        {!activeListId ? (
          <EmptyState icon={<ChecklistIcon size={24} />} title={t.customer.lists} description="Create a shopping list to start adding items." />
        ) : (
          <>
            <form onSubmit={(e) => void addItem(e)} className="flex flex-wrap gap-2">
              <input
                className="tapora-input flex-1 min-w-[180px]"
                value={newItemName}
                onChange={(e) => setNewItemName(e.target.value)}
                placeholder="Non bread, Green tea…"
                maxLength={160}
                required
              />
              <input
                type="number"
                min={1}
                max={10000}
                className="tapora-input w-24 tabular-nums"
                value={newItemQty}
                onChange={(e) => setNewItemQty(Number(e.target.value) || 1)}
              />
              <button type="submit" disabled={busy} className="tapora-btn-primary text-xs">
                <PlusIcon size={15} />
                <span>{t.save}</span>
              </button>
            </form>

            <ul className="divide-y divide-[var(--border-color)]">
              {(itemsPage?.items ?? []).map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-3 py-3">
                  <label className="flex cursor-pointer items-center gap-3">
                    <input
                      type="checkbox"
                      checked={item.checked}
                      disabled={busy}
                      onChange={() => void toggleItem(item)}
                      className="h-4 w-4 accent-[var(--emerald)]"
                    />
                    <span className={item.checked ? 'line-through text-[var(--text-muted)]' : 'font-medium'}>
                      {item.name} × {item.quantity}
                    </span>
                  </label>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void deleteItem(item.id)}
                    className="text-[var(--text-muted)] hover:text-red-500"
                  >
                    <TrashIcon size={15} />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}

/* 4. FAMILY WALLET & CONSENT */
export function FamilySection({
  accessToken,
  userId,
  receipts,
}: {
  accessToken: string;
  userId: string;
  receipts: CustomerReceiptSummary[];
}) {
  const { t, money, dateTime } = useI18n();
  const [rev, setRev] = useState(0);
  const { data: shares, error } = useResource<Paged<FamilyShareRecord>>('/customer/family-shares?page=1&limit=50', accessToken, rev);

  const [receiptId, setReceiptId] = useState('');
  const [recipientId, setRecipientId] = useState('');
  const [sharedDetail, setSharedDetail] = useState<CustomerReceiptDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  async function registerProfile() {
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      await mutate<MutationResult>('/customer/profile', accessToken, 'POST');
      setMsg(t.customer.registerProfile);
    } catch (failure) {
      setErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function sendInvite(e: FormEvent) {
    e.preventDefault();
    const chosen = receiptId || receipts[0]?.id;
    if (!chosen || !recipientId.trim()) return;
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      await mutate<MutationResult>('/customer/family-shares', accessToken, 'POST', {
        receiptId: chosen,
        recipientId: recipientId.trim().toLowerCase(),
      });
      setRecipientId('');
      setRev((v) => v + 1);
      setMsg('Invitation sent (30-day grant window).');
    } catch (failure) {
      setErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function decide(id: string, accept: boolean) {
    setBusy(true);
    setErr('');
    try {
      await mutate<MutationResult>(`/customer/family-shares/${id}/decision`, accessToken, 'POST', { accept });
      setRev((v) => v + 1);
    } catch (failure) {
      setErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    setBusy(true);
    setErr('');
    try {
      await mutate<MutationResult>(`/customer/family-shares/${id}`, accessToken, 'DELETE');
      setSharedDetail(null);
      setRev((v) => v + 1);
    } catch (failure) {
      setErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function openSharedReceipt(shareId: string) {
    setBusy(true);
    setErr('');
    try {
      const detail = await request<CustomerReceiptDetail>(`/customer/family-shares/${shareId}/receipt`, accessToken);
      setSharedDetail(detail);
    } catch (failure) {
      setErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5 animate-fade-up">
      <div className="tapora-surface flex flex-wrap items-center justify-between gap-4 rounded-3xl p-5">
        <div className="min-w-0 space-y-1">
          <p className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">Your TAPORA Account UUID</p>
          <p className="font-mono text-xs break-all text-[var(--text-primary)]">{userId}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <CopyButton value={userId} />
          <button type="button" disabled={busy} onClick={() => void registerProfile()} className="tapora-btn-secondary text-xs">
            <CheckIcon size={14} />
            <span>{t.customer.registerProfile}</span>
          </button>
        </div>
      </div>

      <form onSubmit={(e) => void sendInvite(e)} className="tapora-surface grid gap-3 rounded-3xl p-5 sm:grid-cols-[1fr_1.4fr_auto]">
        <select
          className="tapora-input"
          value={receiptId || receipts[0]?.id || ''}
          onChange={(e) => setReceiptId(e.target.value)}
          disabled={receipts.length === 0}
        >
          {receipts.map((r) => (
            <option key={r.id} value={r.id}>{r.merchantName} · {money(r.totalTiyin)}</option>
          ))}
        </select>
        <input
          className="tapora-input font-mono text-xs"
          value={recipientId}
          onChange={(e) => setRecipientId(e.target.value)}
          placeholder="Recipient UUID (must have registered profile)"
          required
        />
        <button type="submit" disabled={busy || receipts.length === 0} className="tapora-btn-primary text-xs">
          <UsersIcon size={15} />
          <span>Share receipt</span>
        </button>
      </form>

      {err && <Notice error>{err}</Notice>}
      {msg && <Notice>{msg}</Notice>}
      {error && <Notice error>{error}</Notice>}

      {sharedDetail && (
        <div className="tapora-surface rounded-3xl p-6 space-y-4 border-2 border-[var(--emerald)]">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-lg font-bold">{sharedDetail.merchantName}</h3>
              <p className="text-xs text-[var(--text-muted)]">{sharedDetail.storeName} · {dateTime(sharedDetail.occurredAt)}</p>
            </div>
            <button type="button" onClick={() => setSharedDetail(null)} className="tapora-btn-secondary text-xs">{t.close}</button>
          </div>
          <ul className="divide-y divide-[var(--border-color)] text-sm">
            {sharedDetail.items.map((item) => (
              <li key={item.position} className="flex justify-between py-2">
                <span>{item.name} × {item.quantity}</span>
                <span className="tabular-nums font-bold">{money(item.lineTotalTiyin)}</span>
              </li>
            ))}
          </ul>
          <div className="flex justify-between border-t border-[var(--border-color)] pt-3 font-bold">
            <span>{t.customer.total}</span>
            <span className="tabular-nums text-[var(--emerald)]">{money(sharedDetail.totalTiyin)}</span>
          </div>
        </div>
      )}

      {!shares && !error && <SkeletonList rows={2} />}
      {shares && shares.items.length === 0 && (
        <EmptyState icon={<UsersIcon size={24} />} title={t.customer.family} description="No incoming or outgoing shared receipts yet." />
      )}
      {shares && shares.items.length > 0 && (
        <div className="space-y-3">
          {shares.items.map((s) => (
            <div key={s.id} className="tapora-surface flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
              <div className="space-y-1 text-xs">
                <div className="flex items-center gap-2">
                  <span className="receipt-tag">{s.direction}</span>
                  <span className="font-bold">{s.state}</span>
                </div>
                <p className="font-mono text-[var(--text-muted)]">Account: {s.accountId}</p>
                <p className="text-[var(--text-muted)]">Expires: {dateTime(s.expiresAt)}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {s.direction === 'INCOMING' && s.state === 'PENDING' && (
                  <>
                    <button type="button" disabled={busy} onClick={() => void decide(s.id, true)} className="tapora-btn-primary text-xs">Accept</button>
                    <button type="button" disabled={busy} onClick={() => void decide(s.id, false)} className="tapora-btn-secondary text-xs">Decline</button>
                  </>
                )}
                {s.direction === 'INCOMING' && s.state === 'ACCEPTED' && (
                  <button type="button" disabled={busy} onClick={() => void openSharedReceipt(s.id)} className="tapora-btn-primary text-xs">
                    View receipt
                  </button>
                )}
                {(s.state === 'PENDING' || s.state === 'ACCEPTED') && (
                  <button type="button" disabled={busy} onClick={() => void revoke(s.id)} className="tapora-btn-secondary text-xs">
                    Revoke
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* 5. SIMULATED LOYALTY & PILOT OFFERS */
export function LoyaltySection({
  accessToken,
  receipts,
}: {
  accessToken: string;
  receipts: CustomerReceiptSummary[];
}) {
  const { t, moneyBig, dateTime } = useI18n();
  const [rev, setRev] = useState(0);
  const { data: loyalty, error } = useResource<CustomerLoyaltyResponse>('/customer/loyalty?page=1&limit=30', accessToken, rev);
  const [selectedReceipt, setSelectedReceipt] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  async function accrue(e: FormEvent) {
    e.preventDefault();
    const id = selectedReceipt || receipts[0]?.id;
    if (!id) return;
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      await mutate<MutationResult>(`/customer/loyalty/receipts/${id}/accrual`, accessToken, 'POST');
      setRev((v) => v + 1);
      setMsg('Simulated pilot award recorded.');
    } catch (failure) {
      setErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5 animate-fade-up">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">{t.customer.loyalty}</h2>
        <SimulatedBadge />
      </div>

      <form onSubmit={(e) => void accrue(e)} className="tapora-surface flex flex-wrap gap-3 rounded-3xl p-5">
        <select
          className="tapora-input flex-1 min-w-[220px]"
          value={selectedReceipt || receipts[0]?.id || ''}
          onChange={(e) => setSelectedReceipt(e.target.value)}
          disabled={receipts.length === 0}
        >
          {receipts.map((r) => (
            <option key={r.id} value={r.id}>{r.merchantName} · {dateTime(r.occurredAt)}</option>
          ))}
        </select>
        <button type="submit" disabled={busy || receipts.length === 0} className="tapora-btn-primary text-xs">
          <GiftIcon size={15} />
          <span>{t.customer.accrueLoyalty}</span>
        </button>
      </form>

      {err && <Notice error>{err}</Notice>}
      {msg && <Notice>{msg}</Notice>}
      {error && <Notice error>{error}</Notice>}
      {!loyalty && !error && <SkeletonList rows={3} />}

      {loyalty && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {loyalty.balances.map((b) => (
              <StatCard
                key={b.merchantId}
                label={b.merchantName}
                value={`${b.points} pts`}
                hint={`${moneyBig(b.cashbackTiyin)} (${t.simulatedBadge})`}
                icon={<GiftIcon size={18} />}
              />
            ))}
          </div>

          {loyalty.entries.items.length === 0 ? (
            <EmptyState icon={<GiftIcon size={24} />} title={t.customer.loyalty} description="No simulated loyalty entries yet. Accrue on a receipt from an enrolled pilot merchant." />
          ) : (
            <div className="tapora-surface rounded-3xl p-5">
              <ul className="divide-y divide-[var(--border-color)] text-sm">
                {loyalty.entries.items.map((entry) => (
                  <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <div>
                      <span className="receipt-tag">{entry.kind}</span>
                      <p className="mt-1 text-xs text-[var(--text-muted)]">{dateTime(entry.occurredAt)}</p>
                    </div>
                    <div className="tabular-nums text-right">
                      <p className="font-bold">{entry.pointsDelta} pts</p>
                      <p className="text-xs text-[var(--emerald)]">{moneyBig(entry.cashbackDeltaTiyin)}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function OffersSection({ accessToken }: { accessToken: string }) {
  const { t, dateTime } = useI18n();
  const { data, error } = useResource<Paged<CustomerOffer>>('/customer/offers?page=1&limit=50', accessToken);

  return (
    <div className="space-y-5 animate-fade-up">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">{t.customer.offers}</h2>
        <SimulatedBadge />
      </div>
      {error && <Notice error>{error}</Notice>}
      {!data && !error && <SkeletonList rows={3} />}
      {data && data.items.length === 0 && (
        <EmptyState icon={<SparklesIcon size={24} />} title={t.customer.offers} description="No active pilot offers at this moment." />
      )}
      {data && data.items.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2">
          {data.items.map((offer) => (
            <div key={offer.id} className="tapora-surface rounded-3xl p-5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--emerald)]">{offer.merchantName}</span>
                <SimulatedBadge />
              </div>
              <h3 className="text-base font-bold">{offer.title}</h3>
              <p className="text-sm text-[var(--text-secondary)]">{offer.description}</p>
              <p className="text-xs text-[var(--text-muted)]">
                {dateTime(offer.startsAt)} → {dateTime(offer.endsAt)}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* 6. PRICE HISTORY & GTIN COMPARABLES */
export function PricesSection({
  accessToken,
  detailsList,
}: {
  accessToken: string;
  detailsList: CustomerReceiptDetail[];
}) {
  const { t, money, dateTime } = useI18n();
  const [gtin, setGtin] = useState('');
  const [selectedComparableId, setSelectedComparableId] = useState('');

  const catalogProductIds = Array.from(
    new Map(
      detailsList
        .flatMap((d) => d.items)
        .filter((i): i is typeof i & { productId: string } => Boolean(i.productId))
        .map((i) => [i.productId, i.name]),
    ).entries(),
  );

  const [selectedProductId, setSelectedProductId] = useState('');
  const activeProductId = selectedProductId || catalogProductIds[0]?.[0] || '';
  const { data: history } = useResource<Paged<PriceHistoryObservation>>(
    activeProductId ? `/customer/price-history?productId=${activeProductId}&page=1&limit=30` : null,
    accessToken,
  );

  const cleanGtin = gtin.trim();
  const compQuery = cleanGtin ? `/customer/comparables?gtin=${encodeURIComponent(cleanGtin)}&page=1&limit=30` : '/customer/comparables?page=1&limit=30';
  const { data: comparables, error: compErr } = useResource<Paged<ComparableProduct>>(compQuery, accessToken);
  const activeCompId = selectedComparableId || comparables?.items[0]?.id || '';
  const { data: quote, error: quoteErr } = useResource<ComparablePriceQuote>(
    activeCompId ? `/customer/comparables/${activeCompId}/prices` : null,
    accessToken,
  );

  return (
    <div className="space-y-6 animate-fade-up">
      {/* Own cataloged SKU price history */}
      <div className="tapora-surface rounded-3xl p-6 space-y-4">
        <h2 className="text-lg font-bold">{t.customer.prices}</h2>
        {catalogProductIds.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)]">
            No cataloged SKUs in your loaded receipts yet. Cataloged merchant products will show your personal purchase price history here.
          </p>
        ) : (
          <>
            <select className="tapora-input max-w-md" value={activeProductId} onChange={(e) => setSelectedProductId(e.target.value)}>
              {catalogProductIds.map(([id, name]) => (
                <option key={id} value={id}>{name}</option>
              ))}
            </select>
            <ul className="divide-y divide-[var(--border-color)] text-sm">
              {(history?.items ?? []).map((obs) => (
                <li key={`${obs.receiptId}-${obs.position}`} className="flex justify-between py-2.5">
                  <div>
                    <strong>{obs.merchantName}</strong>
                    <p className="text-xs text-[var(--text-muted)]">{dateTime(obs.occurredAt)} · qty {obs.quantity}</p>
                  </div>
                  <span className="tabular-nums font-bold text-[var(--emerald)]">{money(obs.unitPriceTiyin)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {/* Verified GTIN Comparable Prices */}
      <div className="tapora-surface rounded-3xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold">Verified GTIN Price Observations (30d)</h3>
            <p className="text-xs text-[var(--text-muted)]">Historical pilot observations across opted-in stores (minimum 3 distinct receipts per store).</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <SearchIcon size={15} className="pointer-events-none absolute top-3 left-3.5 text-[var(--text-muted)]" />
            <input
              className="tapora-input pl-9 font-mono text-xs"
              value={gtin}
              onChange={(e) => setGtin(e.target.value)}
              placeholder="Filter by GTIN (8–14 digits)…"
            />
          </div>
          {comparables && comparables.items.length > 0 && (
            <select className="tapora-input flex-1 min-w-[220px]" value={activeCompId} onChange={(e) => setSelectedComparableId(e.target.value)}>
              {comparables.items.map((c) => (
                <option key={c.id} value={c.id}>{c.name} ({c.packageLabel} · {c.gtin})</option>
              ))}
            </select>
          )}
        </div>

        {compErr && <Notice error>{compErr}</Notice>}
        {quoteErr && <Notice error>{quoteErr}</Notice>}
        {comparables && comparables.items.length === 0 && (
          <EmptyState icon={<TagIcon size={24} />} title="No verified GTIN products" description="Platform admins verify GTINs and map merchant products before comparison quotes appear." />
        )}
        {quote && (
          quote.stores.length === 0 ? (
            <Notice>No stores meet the 30-day minimum of {quote.minimumReceipts} opted-in receipts for {quote.product.name}.</Notice>
          ) : (
            <ul className="divide-y divide-[var(--border-color)] text-sm">
              {quote.stores.map((st) => (
                <li key={st.storeId} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div>
                    <strong>{st.merchantName} · {st.storeName}</strong>
                    <p className="text-xs text-[var(--text-muted)]">{st.receiptCount} receipts · last observed {st.lastObservedDate}</p>
                  </div>
                  <span className="tabular-nums font-bold text-[var(--emerald)]">
                    {money(st.minUnitPriceTiyin)} – {money(st.maxUnitPriceTiyin)}
                  </span>
                </li>
              ))}
            </ul>
          )
        )}
      </div>
    </div>
  );
}

/* 7. ECO & PRIVACY-PRESERVING ASSISTANT */
export function EcoSection({ accessToken }: { accessToken: string }) {
  const { t } = useI18n();
  const { data, error } = useResource<PaperSavingsResponse>('/customer/paper-savings', accessToken);

  return (
    <div className="space-y-5 animate-fade-up">
      {error && <Notice error>{error}</Notice>}
      {!data && !error && <SkeletonList rows={2} />}
      {data && (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard accent label={t.customer.savedReceipts} value={String(data.digitalReceiptCount)} icon={<ReceiptIcon size={18} />} />
            <StatCard
              label={t.customer.paperSaved}
              value={`${(data.potentialPaperLengthMm / 1000).toFixed(2)} m`}
              hint={`${data.potentialPaperAreaMm2} mm² potential`}
              icon={<LeafIcon size={18} />}
            />
            <StatCard label="Verified physical saved" value="—" hint="Actual fiscal paper unchanged" icon={<ShieldIcon size={18} />} />
          </div>
          <div className="tapora-surface rounded-3xl p-6 text-sm text-[var(--text-secondary)]">
            Model assumption: {data.assumption.optionalCopyPerDigitalReceipt} optional {data.assumption.copyLengthMm} × {data.assumption.copyWidthMm} mm copy per digital receipt. Merchants continue printing original fiscal copies.
          </div>
        </>
      )}
    </div>
  );
}

export function AssistantSection({
  accessToken,
  receipts,
  detailsList,
}: {
  accessToken: string;
  receipts: CustomerReceiptSummary[];
  detailsList: CustomerReceiptDetail[];
}) {
  const { lang, t, money, moneyBig, dateTime } = useI18n();
  const [rev, setRev] = useState(0);
  const [month, setMonth] = useState(() => `${todayTashkentDate().slice(0, 7)}-01`);
  const { data: consent } = useResource<AssistantConsent>('/customer/assistant/consent', accessToken, rev);
  const { data: context, error: ctxError } = useResource<AssistantContext>(
    consent?.enabled ? `/customer/assistant/context?month=${month}` : null,
    accessToken,
    rev,
  );

  const [prompt, setPrompt] = useState('');
  const [history, setHistory] = useState<Array<{ q: string; a: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function toggleConsent(next: boolean) {
    setBusy(true);
    setErr('');
    try {
      await mutate<MutationResult>('/customer/assistant/consent', accessToken, 'PUT', { enabled: next });
      setRev((v) => v + 1);
    } catch (failure) {
      setErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  function askLocal(e: FormEvent) {
    e.preventDefault();
    if (!prompt.trim()) return;
    const q = prompt.trim();
    const a = answerReceiptQuestion(q, receipts, detailsList, lang, money, dateTime);
    setHistory((prev) => [...prev, { q, a }]);
    setPrompt('');
  }

  return (
    <div className="space-y-5 animate-fade-up">
      <ApiPendingBanner
        title="External AI provider not connected (providerConnected: false)"
        detail="Server consent and privacy-preserving monthly summary (/api/v1/customer/assistant/context) are active and require ≥3 receipts per month. No data leaves TAPORA."
        endpoint="GET /api/v1/customer/assistant/context"
      />

      <div className="tapora-surface rounded-3xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold">Assistant Context Opt-In</h3>
            <p className="text-xs text-[var(--text-muted)]">
              {consent?.enabled ? 'Enabled — aggregate monthly spend only (excludes items & merchants).' : 'Disabled — opt in to inspect your privacy-preserving monthly context.'}
            </p>
          </div>
          {consent && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void toggleConsent(!consent.enabled)}
              className={consent.enabled ? 'tapora-btn-secondary text-xs' : 'tapora-btn-primary text-xs'}
            >
              {consent.enabled ? 'Revoke consent' : 'Enable consent'}
            </button>
          )}
        </div>

        {err && <Notice error>{err}</Notice>}
        {ctxError && <Notice error>{ctxError}</Notice>}

        {consent?.enabled && (
          <div className="flex flex-wrap items-center gap-3 border-t border-[var(--border-color)] pt-4">
            <input
              type="month"
              className="tapora-input w-auto"
              value={month.slice(0, 7)}
              onChange={(e) => setMonth(`${e.target.value}-01`)}
            />
            {context && (
              context.summary ? (
                <div className="text-sm font-semibold text-[var(--emerald)]">
                  {context.summary.receiptCount} receipts · {moneyBig(context.summary.netSpendingTiyin)}
                </div>
              ) : (
                <span className="text-xs text-[var(--text-muted)]">Fewer than 3 receipts in {month.slice(0, 7)} (privacy threshold returns null).</span>
              )
            )}
          </div>
        )}
      </div>

      {/* Local browser deterministic Q&A */}
      <div className="tapora-surface rounded-3xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold">{t.customer.assistant} ({t.localPreview})</h3>
        </div>
        <div className="space-y-2.5">
          {history.map((item, idx) => (
            <div key={idx} className="space-y-2">
              <div className="ml-auto w-fit max-w-[85%] rounded-2xl bg-[var(--emerald)] px-4 py-2 text-sm font-medium text-white dark:text-[#071912]">
                {item.q}
              </div>
              <div className="w-fit max-w-[85%] rounded-2xl border border-[var(--border-color)] bg-[var(--bg-subtle)] px-4 py-2 text-sm">
                {item.a}
              </div>
            </div>
          ))}
        </div>
        <form onSubmit={askLocal} className="flex gap-2">
          <input
            className="tapora-input"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Ask about your loaded receipts (e.g. Non bread, max)…"
          />
          <button type="submit" className="tapora-btn-primary shrink-0">
            <SendIcon size={16} />
          </button>
        </form>
      </div>
    </div>
  );
}
