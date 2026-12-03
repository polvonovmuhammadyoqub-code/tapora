import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import {
  simulatedSale,
  type ClaimChannel, type Handoff, type IngestionResult, type Paged, type PaymentMethod,
  type ProductRow, type Profile, type ReceiptInput, type TerminalInfo,
} from '@tapora/shared';
import { receiptInput } from '@tapora/shared/validation';
import { useI18n } from '@tapora/shared/i18n';
import {
  CardIcon, CheckIcon, MinusIcon, NfcIcon, PlusIcon, QrIcon, ReceiptIcon,
  RefreshIcon, SearchIcon, TrashIcon, WifiOffIcon,
} from '@tapora/shared/icons';
import {
  AuthWorkspace, CopyButton, EmptyState, NonFiscal, Notice, PageTitle, RequestError,
  SkeletonList, errorText, request, useOnlineStatus, useResource,
} from '@tapora/shared/ui';
import '@tapora/shared/theme.css';

interface CartLine {
  name: string;
  quantity: number;
  unitPriceTiyin: number;
  productId?: string;
}

interface SessionSale {
  receiptId: string;
  externalSaleId: string;
  totalTiyin: number;
  occurredAt: string;
  paymentMethod: PaymentMethod;
  itemCount: number;
}

interface OfflineEntry {
  key: string;
  sale: ReceiptInput;
  createdAt: number;
  blockedReason?: string;
}

const QUICK_CATALOG: Array<{ name: string; unitPriceTiyin: number; category: string }> = [
  { name: 'Non bread', unitPriceTiyin: 650_000, category: 'Bakery' },
  { name: 'Green tea', unitPriceTiyin: 2_500_000, category: 'Drinks' },
  { name: 'Fresh milk 1L', unitPriceTiyin: 1_400_000, category: 'Dairy' },
  { name: 'Chorsu mineral water', unitPriceTiyin: 400_000, category: 'Drinks' },
  { name: 'Tandoor samsa', unitPriceTiyin: 1_200_000, category: 'Bakery' },
  { name: 'Espresso', unitPriceTiyin: 2_200_000, category: 'Cafe' },
  { name: 'Olive oil 500ml', unitPriceTiyin: 7_800_000, category: 'Pantry' },
  { name: 'Mountain honey 250g', unitPriceTiyin: 6_500_000, category: 'Pantry' },
];

const PAYMENT_OPTIONS: PaymentMethod[] = ['CASH', 'CARD', 'TRANSFER', 'WALLET', 'OTHER', 'UNKNOWN'];

async function openCashierDb() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('tapora-cashier-outbox', 1);
    req.onupgradeneeded = () => {
      const store = req.result.createObjectStore('sales', { keyPath: 'key' });
      store.createIndex('terminal', 'sale.terminalId');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function outboxTx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openCashierDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('sales', mode);
      const op = run(tx.objectStore('sales'));
      tx.oncomplete = () => resolve(op.result);
      tx.onabort = () => reject(tx.error ?? new Error('Outbox update interrupted.'));
    });
  } finally {
    db.close();
  }
}

function Countdown({ expiresAt }: { expiresAt: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(id);
  }, []);
  const diff = Math.max(0, Math.floor((Date.parse(expiresAt) - now) / 1_000));
  const min = String(Math.floor(diff / 60)).padStart(2, '0');
  const sec = String(diff % 60).padStart(2, '0');
  return <span className="tabular-nums font-mono text-xs font-bold text-[var(--emerald)]">{min}:{sec}</span>;
}

function CashierPos({ token }: { token: string }) {
  const { t, money, dateTime } = useI18n();
  const online = useOnlineStatus();
  const { data: terminals, error: terminalError } = useResource<TerminalInfo[]>('/terminals', token);
  const { data: profile } = useResource<Profile>('/me', token);

  const [selectedTerminal, setSelectedTerminal] = useState('');
  const activeTerminal = terminals?.find((term) => term.id === selectedTerminal) ?? terminals?.[0];
  const terminalId = activeTerminal?.id ?? '';

  const canReadMerchantCatalog = Boolean(
    activeTerminal &&
      profile?.memberships.some(
        (m) => m.merchantId === activeTerminal.merchantId && (m.role === 'OWNER' || m.role === 'MANAGER'),
      ),
  );
  const { data: merchantProducts } = useResource<Paged<ProductRow>>(
    canReadMerchantCatalog && activeTerminal ? `/business/${activeTerminal.merchantId}/products?page=1&limit=50` : null,
    token,
  );

  const [catalogSearch, setCatalogSearch] = useState('');
  const [cart, setCart] = useState<CartLine[]>([
    { name: 'Non bread', quantity: 2, unitPriceTiyin: 650_000 },
    { name: 'Green tea', quantity: 1, unitPriceTiyin: 2_500_000 },
  ]);
  const [customName, setCustomName] = useState('');
  const [customQty, setCustomQty] = useState('1');
  const [customPriceUzs, setCustomPriceUzs] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CARD');

  const [pending, setPending] = useState<{ key: string; sale: ReceiptInput }>();
  const [activeReceipt, setActiveReceipt] = useState<{ id: string; externalSaleId: string; totalTiyin: number }>();
  const [handoff, setHandoff] = useState<Handoff>();
  const [sessionHistory, setSessionHistory] = useState<SessionSale[]>([]);
  const [offlineQueue, setOfflineQueue] = useState<OfflineEntry[]>([]);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  useEffect(() => {
    if (!terminalId) return;
    let active = true;
    outboxTx<OfflineEntry[]>('readonly', (s) => s.index('terminal').getAll(terminalId))
      .then((rows) => { if (active) setOfflineQueue(rows.sort((a, b) => a.createdAt - b.createdAt)); })
      .catch(() => {});
    return () => { active = false; };
  }, [terminalId]);

  const catalogItems = useMemo(() => {
    const fromMerchant = (merchantProducts?.items ?? [])
      .filter((p) => p.active)
      .map((p) => ({ name: p.name, unitPriceTiyin: p.listPriceTiyin, category: p.sku, productId: p.id }));
    const combined = [
      ...fromMerchant,
      ...QUICK_CATALOG.map((q) => ({ ...q, productId: undefined as string | undefined })),
    ];
    const search = catalogSearch.trim().toLowerCase();
    return search
      ? combined.filter((c) => c.name.toLowerCase().includes(search) || c.category.toLowerCase().includes(search))
      : combined;
  }, [merchantProducts, catalogSearch]);

  const cartTotalTiyin = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity * item.unitPriceTiyin, 0),
    [cart],
  );

  function addCatalogItem(name: string, unitPriceTiyin: number, qty = 1, productId?: string) {
    setCart((prev) => {
      const idx = prev.findIndex((x) => x.name === name && x.unitPriceTiyin === unitPriceTiyin && x.productId === productId);
      if (idx >= 0) {
        return prev.map((x, i) => (i === idx ? { ...x, quantity: Math.min(10_000, x.quantity + qty) } : x));
      }
      return [...prev, { name, quantity: qty, unitPriceTiyin, ...(productId && { productId }) }];
    });
  }

  function addCustomLine(event: FormEvent) {
    event.preventDefault();
    const qty = Math.max(1, Math.min(10_000, Math.floor(Number(customQty) || 1)));
    const tiyin = Math.max(0, Math.round((Number(customPriceUzs) || 0) * 100));
    if (!customName.trim()) return;
    addCatalogItem(customName.trim(), tiyin, qty);
    setCustomName('');
    setCustomQty('1');
    setCustomPriceUzs('');
  }

  function updateQty(index: number, delta: number) {
    setCart((prev) =>
      prev
        .map((item, i) => (i === index ? { ...item, quantity: item.quantity + delta } : item))
        .filter((item) => item.quantity > 0),
    );
  }

  function buildSalePayload(key: string): ReceiptInput {
    const candidate: ReceiptInput = {
      terminalId,
      externalSaleId: `pos-${key.slice(0, 18)}`,
      occurredAt: new Date().toISOString(),
      currency: 'UZS',
      paymentMethod,
      totalTiyin: cartTotalTiyin,
      items: cart.map((item) => ({
        name: item.name,
        quantity: item.quantity,
        unitPriceTiyin: item.unitPriceTiyin,
        ...(item.productId && { productId: item.productId }),
      })),
    };
    return receiptInput.parse(candidate);
  }

  async function ingestSale(overrideSale?: ReceiptInput, overrideKey?: string) {
    if (!terminalId) return;
    setError('');
    setStatusMsg('');
    const key = overrideKey ?? pending?.key ?? crypto.randomUUID();
    let sale: ReceiptInput;
    try {
      sale = overrideSale ?? pending?.sale ?? buildSalePayload(key);
    } catch (failure) {
      setError(errorText(failure));
      return;
    }

    const entry = { key, sale };
    setPending(entry);
    setBusy(true);
    try {
      const result = await request<IngestionResult>('/receipts/ingest', token, {
        method: 'POST',
        headers: { 'Idempotency-Key': entry.key },
        body: JSON.stringify(entry.sale),
      });
      setActiveReceipt({ id: result.receiptId, externalSaleId: entry.sale.externalSaleId, totalTiyin: entry.sale.totalTiyin });
      setSessionHistory((prev) => [
        {
          receiptId: result.receiptId,
          externalSaleId: entry.sale.externalSaleId,
          totalTiyin: entry.sale.totalTiyin,
          occurredAt: entry.sale.occurredAt,
          paymentMethod: entry.sale.paymentMethod ?? paymentMethod,
          itemCount: entry.sale.items.length,
        },
        ...prev,
      ]);
      setPending(undefined);
      setHandoff(undefined);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function recordSimulatedPreset() {
    if (!terminalId) return;
    const key = pending?.key ?? crypto.randomUUID();
    const preset = { ...simulatedSale(terminalId, key), paymentMethod };
    await ingestSale(preset, key);
  }

  async function queueOfflineSale() {
    if (!terminalId || cart.length === 0) return;
    setError('');
    setStatusMsg('');
    try {
      const key = pending?.key ?? crypto.randomUUID();
      const sale = pending?.sale ?? buildSalePayload(key);
      await outboxTx('readwrite', (s) => s.put({ key, sale, createdAt: Date.now() }));
      const rows = await outboxTx<OfflineEntry[]>('readonly', (s) => s.index('terminal').getAll(terminalId));
      setOfflineQueue(rows.sort((a, b) => a.createdAt - b.createdAt));
      setPending(undefined);
      setStatusMsg(`${t.cashier.offlineQueue}: ${sale.externalSaleId}`);
    } catch (failure) {
      setError(errorText(failure));
    }
  }

  async function syncOfflineQueue() {
    if (!terminalId) return;
    setBusy(true);
    setError('');
    setStatusMsg('');
    let synced = 0;
    try {
      const rows = await outboxTx<OfflineEntry[]>('readonly', (s) => s.index('terminal').getAll(terminalId));
      for (const entry of rows) {
        if (entry.blockedReason) continue;
        try {
          const res = await request<IngestionResult>('/receipts/ingest', token, {
            method: 'POST',
            headers: { 'Idempotency-Key': entry.key },
            body: JSON.stringify(entry.sale),
          });
          await outboxTx('readwrite', (s) => s.delete(entry.key));
          synced++;
          setActiveReceipt({ id: res.receiptId, externalSaleId: entry.sale.externalSaleId, totalTiyin: entry.sale.totalTiyin });
          setSessionHistory((prev) => [
            {
              receiptId: res.receiptId,
              externalSaleId: entry.sale.externalSaleId,
              totalTiyin: entry.sale.totalTiyin,
              occurredAt: entry.sale.occurredAt,
              paymentMethod: entry.sale.paymentMethod ?? 'UNKNOWN',
              itemCount: entry.sale.items.length,
            },
            ...prev,
          ]);
        } catch (err) {
          if (err instanceof RequestError && [400, 409, 413, 422].includes(err.status)) {
            await outboxTx('readwrite', (s) => s.put({ ...entry, blockedReason: err.message }));
            continue;
          }
          throw err;
        }
      }
      const next = await outboxTx<OfflineEntry[]>('readonly', (s) => s.index('terminal').getAll(terminalId));
      setOfflineQueue(next.sort((a, b) => a.createdAt - b.createdAt));
      if (synced > 0) setStatusMsg(`Synced ${synced}`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function issueHandoff(channel: ClaimChannel, receiptOverride?: { id: string; externalSaleId: string; totalTiyin: number }) {
    const target = receiptOverride ?? activeReceipt;
    if (!target) return;
    if (receiptOverride) setActiveReceipt(receiptOverride);
    setBusy(true);
    setError('');
    setHandoff(undefined);
    try {
      const res = await request<Handoff>(`/staff/receipts/${target.id}/handoff`, token, {
        method: 'POST',
        body: JSON.stringify({ channel }),
      });
      setHandoff(res);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageTitle
        title={t.cashier.title}
        description={t.nonFiscalHint}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <NonFiscal />
            <a href="/agent/" className="tapora-btn-secondary text-xs">
              {t.workspaces.agent}
            </a>
          </div>
        }
      />

      {terminalError && <Notice error>{terminalError}</Notice>}
      {!terminalError && !terminals && <SkeletonList rows={3} />}
      {terminals?.length === 0 && (
        <EmptyState
          icon={<ReceiptIcon size={24} />}
          title="No active terminals"
          description="No active terminals are assigned to this staff account."
        />
      )}

      {!!terminals?.length && (
        <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[1.15fr_0.85fr]">
          {/* LEFT: Terminal, Quick Catalog, Custom Item, Cart */}
          <div className="min-w-0 space-y-5">
            <div className="tapora-surface rounded-3xl p-5 space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <label className="flex-1 min-w-[220px] space-y-1.5 text-xs font-semibold text-[var(--text-secondary)]">
                  <span>{t.cashier.terminal}</span>
                  <select
                    className="tapora-input"
                    value={terminalId}
                    onChange={(e) => setSelectedTerminal(e.target.value)}
                    disabled={busy || !!pending}
                  >
                    {terminals.map((term) => (
                      <option key={term.id} value={term.id}>
                        {term.merchantName} · {term.storeName} · {term.name}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void recordSimulatedPreset()}
                    disabled={busy}
                    className="tapora-btn-secondary text-xs"
                  >
                    {t.cashier.recordSimulated}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCart([])}
                    disabled={busy || !!pending || cart.length === 0}
                    className="tapora-btn-secondary text-xs"
                  >
                    {t.cashier.clearCart}
                  </button>
                </div>
              </div>

              {/* Catalog Search */}
              <div className="space-y-3 pt-1">
                <h2 className="text-sm font-bold uppercase tracking-wider text-[var(--text-muted)]">{t.cashier.catalog}</h2>
                <div className="relative">
                  <SearchIcon size={15} className="pointer-events-none absolute top-3 left-3.5 text-[var(--text-muted)]" />
                  <input
                    className="tapora-input pl-9"
                    value={catalogSearch}
                    onChange={(e) => setCatalogSearch(e.target.value)}
                    placeholder={`${t.search}…`}
                  />
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {catalogItems.map((item, idx) => (
                    <button
                      key={`${item.name}-${item.productId ?? idx}`}
                      type="button"
                      disabled={busy || !!pending}
                      onClick={() => addCatalogItem(item.name, item.unitPriceTiyin, 1, item.productId)}
                      className="tapora-subtle flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-left transition hover:border-[var(--emerald)]"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">{item.name}</p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {item.category} {item.productId ? '· SKU' : ''}
                        </p>
                      </div>
                      <span className="tabular-nums shrink-0 text-xs font-bold text-[var(--emerald)]">
                        {money(item.unitPriceTiyin)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Custom Item Form */}
              <form onSubmit={addCustomLine} className="grid gap-2 border-t border-[var(--border-color)] pt-4 sm:grid-cols-[1.5fr_0.6fr_1fr_auto]">
                <input
                  className="tapora-input"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder={t.cashier.customItem}
                  disabled={busy || !!pending}
                  required
                />
                <input
                  className="tapora-input tabular-nums"
                  type="number"
                  min={1}
                  max={10000}
                  value={customQty}
                  onChange={(e) => setCustomQty(e.target.value)}
                  disabled={busy || !!pending}
                />
                <input
                  className="tapora-input tabular-nums"
                  type="number"
                  min={0}
                  step="100"
                  value={customPriceUzs}
                  onChange={(e) => setCustomPriceUzs(e.target.value)}
                  placeholder="UZS"
                  disabled={busy || !!pending}
                  required
                />
                <button type="submit" disabled={busy || !!pending} className="tapora-btn-secondary">
                  <PlusIcon size={16} />
                </button>
              </form>
            </div>

            {/* Cart & Checkout */}
            <div className="tapora-surface rounded-3xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold">{t.cashier.cart}</h2>
                <span className="tabular-nums text-xs font-bold text-[var(--text-muted)]">{cart.length} lines</span>
              </div>

              {cart.length === 0 ? (
                <p className="py-4 text-sm text-[var(--text-muted)]">{t.cashier.emptyCart}</p>
              ) : (
                <ul className="divide-y divide-[var(--border-color)]">
                  {cart.map((line, idx) => (
                    <li key={`${line.name}-${idx}`} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold">{line.name}</p>
                        <p className="tabular-nums text-xs text-[var(--text-muted)]">{money(line.unitPriceTiyin)}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => updateQty(idx, -1)}
                          disabled={busy || !!pending}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border-color)]"
                        >
                          <MinusIcon size={13} />
                        </button>
                        <span className="tabular-nums w-6 text-center text-sm font-bold">{line.quantity}</span>
                        <button
                          type="button"
                          onClick={() => updateQty(idx, 1)}
                          disabled={busy || !!pending}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border-color)]"
                        >
                          <PlusIcon size={13} />
                        </button>
                      </div>
                      <span className="tabular-nums w-28 text-right text-sm font-bold">
                        {money(line.quantity * line.unitPriceTiyin)}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateQty(idx, -line.quantity)}
                        disabled={busy || !!pending}
                        className="text-[var(--text-muted)] hover:text-red-500"
                      >
                        <TrashIcon size={15} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {/* Payment method sent to POST /receipts/ingest */}
              <div className="space-y-2 border-t border-[var(--border-color)] pt-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 font-semibold text-[var(--text-secondary)]">
                    <CardIcon size={14} />
                    {t.cashier.paymentMethod}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {PAYMENT_OPTIONS.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setPaymentMethod(opt)}
                      className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                        paymentMethod === opt
                          ? 'border-[var(--emerald)] bg-[var(--bg-emerald-soft)] text-[var(--emerald)]'
                          : 'border-[var(--border-color)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-baseline justify-between border-t border-dashed border-[var(--border-color)] pt-4">
                <span className="text-sm font-semibold text-[var(--text-secondary)]">{t.customer.total}</span>
                <strong className="tabular-nums text-2xl font-extrabold text-[var(--emerald)]">
                  {money(cartTotalTiyin)}
                </strong>
              </div>

              {error && <Notice error>{error}</Notice>}
              {statusMsg && <Notice>{statusMsg}</Notice>}

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => void ingestSale()}
                  disabled={busy || cart.length === 0}
                  className="tapora-btn-primary flex-1"
                >
                  <CheckIcon size={16} />
                  <span>{pending ? t.cashier.retrySale : t.cashier.completeSale}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void queueOfflineSale()}
                  disabled={busy || cart.length === 0}
                  className="tapora-btn-secondary"
                >
                  <WifiOffIcon size={15} />
                  <span>{t.cashier.queueOffline}</span>
                </button>
              </div>
            </div>
          </div>

          {/* RIGHT: QR/NFC Handoff + Offline Outbox + Shift History */}
          <div className="space-y-5">
            <section className="tapora-surface rounded-3xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold">{t.cashier.handoff}</h2>
                {handoff && <Countdown expiresAt={handoff.expiresAt} />}
              </div>

              {activeReceipt ? (
                <>
                  <div className="tapora-subtle flex items-center justify-between rounded-2xl px-4 py-3 text-xs">
                    <span className="font-mono break-all text-[var(--text-secondary)]">{activeReceipt.externalSaleId}</span>
                    <strong className="tabular-nums text-sm text-[var(--emerald)]">{money(activeReceipt.totalTiyin)}</strong>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void issueHandoff('QR')}
                      disabled={busy || !!pending}
                      className="tapora-btn-primary flex-1 text-xs"
                    >
                      <QrIcon size={16} />
                      <span>{t.cashier.generateQr}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void issueHandoff('NFC')}
                      disabled={busy || !!pending}
                      className="tapora-btn-secondary flex-1 text-xs"
                    >
                      <NfcIcon size={16} />
                      <span>{t.cashier.createNfc}</span>
                    </button>
                  </div>

                  {handoff && (
                    <div className="space-y-4 border-t border-[var(--border-color)] pt-4 animate-fade-up">
                      {handoff.qrImage ? (
                        <div className="flex flex-col items-center rounded-2xl bg-white p-4 shadow-inner">
                          <img
                            className="h-52 w-52"
                            width={288}
                            height={288}
                            alt="Scan to claim this receipt"
                            src={handoff.qrImage}
                          />
                        </div>
                      ) : (
                        <div className="flex flex-col items-center gap-2 rounded-2xl bg-[var(--bg-emerald-soft)] p-5 text-center">
                          <div className="relative flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--emerald)] text-[#c9f27b]">
                            <NfcIcon size={28} />
                          </div>
                          <p className="text-xs font-bold text-[var(--emerald)]">NFC One-Time Pairing Ready</p>
                        </div>
                      )}

                      <p className="text-xs text-[var(--text-muted)]">
                        Expires {dateTime(handoff.expiresAt)} UZT
                      </p>

                      <label className="block space-y-1.5 text-xs font-semibold text-[var(--text-secondary)]">
                        <span>{handoff.channel === 'QR' ? t.cashier.claimLinkLabel : t.cashier.pairLinkLabel}</span>
                        <input
                          className="tapora-input font-mono text-xs"
                          value={handoff.url}
                          readOnly
                          onFocus={(e) => e.currentTarget.select()}
                        />
                      </label>
                      <CopyButton value={handoff.url} />
                    </div>
                  )}
                </>
              ) : (
                <p className="text-sm text-[var(--text-muted)]">
                  Complete a sale on the left to generate a 5-minute QR code or NFC pairing link.
                </p>
              )}
            </section>

            {/* Offline Outbox Card */}
            <section className="tapora-surface rounded-3xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold">{t.cashier.offlineQueue} ({offlineQueue.length})</h3>
                <button
                  type="button"
                  disabled={busy || !online || !offlineQueue.some((e) => !e.blockedReason)}
                  onClick={() => void syncOfflineQueue()}
                  className="tapora-btn-secondary text-xs"
                >
                  <RefreshIcon size={14} />
                  <span>{t.cashier.syncOffline}</span>
                </button>
              </div>
              {offlineQueue.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">{t.agent.emptyOutbox}</p>
              ) : (
                <ul className="divide-y divide-[var(--border-color)] text-xs">
                  {offlineQueue.map((entry) => (
                    <li key={entry.key} className="flex items-center justify-between gap-2 py-2">
                      <span className="truncate font-mono">{entry.sale.externalSaleId}</span>
                      <span className="tabular-nums font-bold">{money(entry.sale.totalTiyin)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Shift Session History */}
            <section className="tapora-surface rounded-3xl p-5 space-y-3">
              <h3 className="text-sm font-bold">{t.cashier.sessionHistory}</h3>
              {sessionHistory.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">No receipts recorded in this browser session yet.</p>
              ) : (
                <ul className="divide-y divide-[var(--border-color)] text-xs">
                  {sessionHistory.map((item) => (
                    <li key={item.receiptId} className="flex items-center justify-between gap-2 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate font-mono font-semibold">{item.externalSaleId}</p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {item.paymentMethod} · {item.itemCount} items
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="tabular-nums font-bold">{money(item.totalTiyin)}</span>
                        <button
                          type="button"
                          onClick={() =>
                            void issueHandoff('QR', {
                              id: item.receiptId,
                              externalSaleId: item.externalSaleId,
                              totalTiyin: item.totalTiyin,
                            })
                          }
                          className="rounded-lg border border-[var(--border-color)] px-2 py-1 font-semibold hover:border-[var(--emerald)]"
                        >
                          QR
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <AuthWorkspace
    section="Cashier"
    wide
    hintEmail="cashier@tapora.test"
    title="Cashier POS workspace"
    description="Record sales and hand non-fiscal digital receipts to customers via QR or NFC."
  >
    {(session) => <CashierPos token={session.access_token} />}
  </AuthWorkspace>,
);
