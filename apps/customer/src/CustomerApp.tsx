import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { io } from 'socket.io-client';
import {
  claimTokenPattern, receiptUpdatedEvent,
  type ClaimChannel, type Profile, type ReceiptDetail, type ReceiptSummary,
} from '@tapora/shared';
import { BarTrendChart, DonutChart } from '@tapora/shared/charts';
import { downloadCsv, downloadReceiptPdf, downloadReportPdf } from '@tapora/shared/export';
import { useI18n } from '@tapora/shared/i18n';
import {
  ArrowLeftIcon, ChartIcon, CheckIcon, ChecklistIcon, DownloadIcon, GiftIcon, HomeIcon,
  LeafIcon, NfcIcon, PlusIcon, PrintIcon, QrIcon, ReceiptIcon, RefreshIcon, SearchIcon,
  SendIcon, ShieldIcon, SparklesIcon, TagIcon, TrashIcon, UserIcon, UsersIcon, WalletIcon,
} from '@tapora/shared/icons';
import {
  ApiPendingBanner, EmptyState, NonFiscal, Notice, SkeletonList, StatCard,
  errorText, request, useResource, useTheme, type ThemeMode,
} from '@tapora/shared/ui';
import {
  CATEGORY_COLORS, CATEGORY_LABELS, answerReceiptQuestion, buildPriceHistory,
  classifyItemOrMerchant, computeEcoImpact,
} from './CustomerHelpers';
import { LandingPage } from './LandingPage';

export type CustomerTab =
  | 'home'
  | 'wallet'
  | 'claim'
  | 'analytics'
  | 'warranties'
  | 'loyalty'
  | 'prices'
  | 'lists'
  | 'family'
  | 'offers'
  | 'assistant'
  | 'eco'
  | 'profile'
  | 'landing';

interface LocalWarranty {
  id: string;
  receiptId: string;
  merchantName: string;
  productName: string;
  months: number;
  purchasedAt: string;
  note: string;
}

interface ShoppingItem {
  id: string;
  name: string;
  qty: number;
  checked: boolean;
}

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage errors
  }
}

export function ClaimView({
  channel,
  accessToken,
  suppliedToken,
}: {
  channel: ClaimChannel;
  accessToken: string;
  suppliedToken: string;
}) {
  const { t } = useI18n();
  const [code, setCode] = useState(suppliedToken);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    let secret = code.trim();
    if (channel === 'NFC' && !claimTokenPattern.test(secret)) {
      try {
        const url = new URL(secret);
        if (url.origin === location.origin && url.pathname === '/pair') {
          secret = new URLSearchParams(url.hash.slice(1)).get('t') ?? '';
        }
      } catch {
        setError(t.customer.pairPlaceholder);
        return;
      }
    }
    if (!claimTokenPattern.test(secret)) {
      setError(t.customer.scanPrompt);
      return;
    }
    setBusy(true);
    try {
      const result = await request<{ receiptId: string }>('/claims', accessToken, {
        method: 'POST',
        body: JSON.stringify({ token: secret, channel }),
      });
      location.replace(`/receipt/${result.receiptId}`);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  if (channel === 'QR' && !suppliedToken) {
    return (
      <div className="tapora-surface max-w-xl space-y-4 rounded-3xl p-6">
        <Notice>{t.customer.scanPrompt}</Notice>
        <a className="tapora-btn-secondary w-fit" href="/">
          <ArrowLeftIcon size={15} />
          <span>{t.customer.backToWallet}</span>
        </a>
      </div>
    );
  }

  return (
    <form className="tapora-surface max-w-xl space-y-5 rounded-3xl p-6 sm:p-8" onSubmit={(event) => void save(event)}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--bg-emerald-soft)] text-[var(--emerald)]">
            {channel === 'NFC' ? <NfcIcon size={22} /> : <QrIcon size={22} />}
          </span>
          <div>
            <h2 className="text-xl font-bold">{channel === 'NFC' ? t.customer.pairTitle : t.customer.claimTitle}</h2>
            <p className="text-xs text-[var(--text-secondary)]">{t.customer.claimNote}</p>
          </div>
        </div>
        <NonFiscal />
      </div>

      {channel === 'NFC' && !suppliedToken && (
        <label className="block space-y-1.5 text-xs font-semibold text-[var(--text-secondary)]">
          <span>{t.customer.enterPairCode}</span>
          <input
            className="tapora-input font-mono text-xs"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder={t.customer.pairPlaceholder}
            autoComplete="off"
            spellCheck={false}
            required
          />
        </label>
      )}

      {error && <Notice error>{error}</Notice>}

      <div className="flex flex-wrap items-center gap-3">
        <button className="tapora-btn-primary" disabled={busy}>
          <CheckIcon size={16} />
          <span>{busy ? t.customer.saving : t.customer.saveReceipt}</span>
        </button>
        <a className="tapora-btn-secondary" href="/">
          {t.customer.backToWallet}
        </a>
      </div>
    </form>
  );
}

export function ReceiptDetailView({
  accessToken,
  id,
  userId,
}: {
  accessToken: string;
  id: string;
  userId: string;
}) {
  const { t, money, dateTime } = useI18n();
  const { data, error } = useResource<ReceiptDetail>(`/receipts/${id}`, accessToken);
  const [warrantyNotice, setWarrantyNotice] = useState('');

  function exportPdf() {
    if (!data) return;
    downloadReceiptPdf(data, {
      nonFiscal: t.nonFiscal,
      receiptTitle: t.customer.wallet,
      storeLabel: t.customer.store,
      dateLabel: t.customer.date,
      totalLabel: t.customer.total,
      footerNote: t.nonFiscalHint,
      formatMoney: money,
      formatDate: dateTime,
    });
  }

  function addWarranty() {
    if (!data) return;
    const key = `tapora-warranties:${userId}`;
    const existing = loadJson<LocalWarranty[]>(key, []);
    if (existing.some((w) => w.receiptId === data.id)) {
      setWarrantyNotice(t.copied);
      return;
    }
    const next: LocalWarranty = {
      id: crypto.randomUUID(),
      receiptId: data.id,
      merchantName: data.merchantName,
      productName: data.items[0]?.name ?? data.merchantName,
      months: 12,
      purchasedAt: data.occurredAt,
      note: data.storeName,
    };
    saveJson(key, [next, ...existing]);
    setWarrantyNotice(t.customer.warranties);
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <a className="tapora-btn-secondary text-xs" href="/">
          <ArrowLeftIcon size={15} />
          <span>{t.customer.backToWallet}</span>
        </a>
        {data && (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={exportPdf} className="tapora-btn-primary text-xs">
              <DownloadIcon size={15} />
              <span>{t.downloadPdf}</span>
            </button>
            <button type="button" onClick={() => window.print()} className="tapora-btn-secondary text-xs">
              <PrintIcon size={15} />
              <span>{t.print}</span>
            </button>
            <button type="button" onClick={addWarranty} className="tapora-btn-secondary text-xs">
              <ShieldIcon size={15} />
              <span>{t.customer.warranties}</span>
            </button>
          </div>
        )}
      </div>

      {warrantyNotice && <Notice>{t.localPreview}: {warrantyNotice}</Notice>}
      {error && <Notice error>{error}</Notice>}
      {!error && !data && <SkeletonList rows={4} />}

      {data && (
        <article className="tapora-surface receipt-paper-edge overflow-hidden rounded-3xl">
          <div className="bg-gradient-to-r from-[#093d2d] to-[#0e6b4b] p-6 text-white sm:p-8">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#c9f27b]">TAPORA</p>
                <h2 className="mt-1 text-2xl font-bold">{data.merchantName}</h2>
                <p className="mt-1 text-sm text-emerald-100/90">{data.storeName}</p>
                <p className="mt-0.5 text-xs text-emerald-100/75">{dateTime(data.occurredAt)} · UZT</p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#c9f27b] px-3 py-1 text-xs font-bold text-[#093d2d]">
                <ShieldIcon size={13} />
                {t.nonFiscal}
              </span>
            </div>
          </div>

          <div className="p-6 sm:p-8">
            <ul className="divide-y divide-dashed divide-[var(--border-color)]">
              {data.items.map((item) => (
                <li key={item.position} className="flex items-center justify-between gap-4 py-3.5">
                  <div className="min-w-0">
                    <p className="font-semibold text-[var(--text-primary)]">{item.name}</p>
                    <p className="tabular-nums text-xs text-[var(--text-muted)]">
                      {item.quantity} × {money(item.unitPriceTiyin)}
                    </p>
                  </div>
                  <span className="tabular-nums shrink-0 font-bold text-[var(--text-primary)]">
                    {money(item.lineTotalTiyin)}
                  </span>
                </li>
              ))}
            </ul>

            <div className="mt-5 flex items-baseline justify-between border-t-2 border-[var(--text-primary)]/15 pt-5">
              <span className="text-sm font-semibold text-[var(--text-secondary)]">{t.customer.total}</span>
              <strong className="tabular-nums text-2xl font-extrabold text-[var(--emerald)]">
                {money(data.totalTiyin)}
              </strong>
            </div>

            <div className="mt-6 rounded-2xl bg-[var(--bg-subtle)] p-4 text-xs leading-relaxed text-[var(--text-secondary)]">
              <p className="font-mono text-[11px] text-[var(--text-muted)]">ID: {data.id}</p>
              <p className="mt-1">{t.nonFiscalHint}</p>
            </div>
          </div>
        </article>
      )}
    </div>
  );
}

export function CustomerDashboard({
  accessToken,
  userId,
}: {
  accessToken: string;
  userId: string;
}) {
  const { lang, t, money, dateTime, shortDate } = useI18n();
  const { mode, setMode } = useTheme();
  const [tab, setTab] = useState<CustomerTab>('home');
  const [revision, setRevision] = useState(0);
  const { data: receipts, error } = useResource<ReceiptSummary[]>('/receipts', accessToken, revision);
  const { data: profile } = useResource<Profile>('/me', accessToken);

  // Hydrate owned details safely (up to 15) for itemized search, price history, and categories
  const [detailsMap, setDetailsMap] = useState<Record<string, ReceiptDetail>>({});
  const attemptedHydration = useRef(new Set<string>());
  useEffect(() => {
    if (!receipts || receipts.length === 0) return;
    let active = true;
    const missing = receipts.slice(0, 15).filter((r) => !attemptedHydration.current.has(r.id));
    if (missing.length === 0) return;

    (async () => {
      for (const summary of missing) {
        if (!active) break;
        attemptedHydration.current.add(summary.id);
        try {
          const detail = await request<ReceiptDetail>(`/receipts/${summary.id}`, accessToken);
          if (active) {
            setDetailsMap((prev) => ({ ...prev, [summary.id]: detail }));
          }
        } catch {
          // ignore individual hydration hiccup
        }
      }
    })();

    return () => { active = false; };
  }, [accessToken, receipts]);

  // Real-time Socket.IO subscription
  useEffect(() => {
    const socket = io({ auth: { accessToken }, transports: ['websocket'] });
    const refresh = () => setRevision((v) => v + 1);
    socket.on(receiptUpdatedEvent, refresh);
    let reconnect: ReturnType<typeof setTimeout> | undefined;
    socket.on('disconnect', (reason) => {
      if (reason === 'io server disconnect') reconnect = setTimeout(() => socket.connect(), 1_000);
    });
    window.addEventListener('focus', refresh);
    return () => {
      clearTimeout(reconnect);
      socket.disconnect();
      window.removeEventListener('focus', refresh);
    };
  }, [accessToken]);

  // Wallet Search & Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [merchantFilter, setMerchantFilter] = useState('ALL');
  const [dateWindow, setDateWindow] = useState<'all' | '7d' | '30d'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'highest' | 'lowest'>('newest');

  // Local device previews (warranties, shopping list, AI chat)
  const warrantyKey = `tapora-warranties:${userId}`;
  const listKey = `tapora-shopping-list:${userId}`;
  const [warranties, setWarranties] = useState<LocalWarranty[]>(() => loadJson(warrantyKey, []));
  const [warrantyReceiptId, setWarrantyReceiptId] = useState('');
  const [warrantyProduct, setWarrantyProduct] = useState('');
  const [warrantyMonths, setWarrantyMonths] = useState(12);

  const [shoppingList, setShoppingList] = useState<ShoppingItem[]>(() =>
    loadJson(listKey, [
      { id: '1', name: 'Non bread', qty: 2, checked: false },
      { id: '2', name: 'Green tea', qty: 1, checked: true },
    ]),
  );
  const [newListItem, setNewListItem] = useState('');

  // Inline NFC pair state
  const [pairCode, setPairCode] = useState('');
  const [pairBusy, setPairBusy] = useState(false);
  const [pairError, setPairError] = useState('');

  // AI Assistant state
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiHistory, setAiHistory] = useState<Array<{ q: string; a: string }>>([]);

  const detailsList = useMemo(() => Object.values(detailsMap), [detailsMap]);
  const list = useMemo(() => receipts ?? [], [receipts]);

  const merchantOptions = useMemo(
    () => Array.from(new Set(list.map((r) => r.merchantName))).sort(),
    [list],
  );

  const filteredReceipts = useMemo(() => {
    const now = Date.now();
    const q = searchQuery.trim().toLowerCase();
    return list
      .filter((r) => {
        if (merchantFilter !== 'ALL' && r.merchantName !== merchantFilter) return false;
        if (dateWindow === '7d' && now - Date.parse(r.occurredAt) > 7 * 86_400_000) return false;
        if (dateWindow === '30d' && now - Date.parse(r.occurredAt) > 30 * 86_400_000) return false;
        if (!q) return true;
        const detail = detailsMap[r.id];
        const inItems = detail?.items.some((i) => i.name.toLowerCase().includes(q));
        return (
          r.merchantName.toLowerCase().includes(q) ||
          r.storeName.toLowerCase().includes(q) ||
          String(r.totalTiyin / 100).includes(q) ||
          Boolean(inItems)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'highest') return b.totalTiyin - a.totalTiyin;
        if (sortBy === 'lowest') return a.totalTiyin - b.totalTiyin;
        return Date.parse(b.occurredAt) - Date.parse(a.occurredAt);
      });
  }, [list, searchQuery, merchantFilter, dateWindow, sortBy, detailsMap]);

  const totalSpentTiyin = useMemo(() => list.reduce((s, r) => s + r.totalTiyin, 0), [list]);
  const avgReceiptTiyin = list.length > 0 ? Math.round(totalSpentTiyin / list.length) : 0;
  const eco = useMemo(() => computeEcoImpact(list, detailsList), [list, detailsList]);
  const priceHistory = useMemo(() => buildPriceHistory(detailsList), [detailsList]);

  const categoryBreakdown = useMemo(() => {
    const totals = new Map<keyof typeof CATEGORY_COLORS, number>();
    for (const r of list) {
      const detail = detailsMap[r.id];
      if (detail) {
        for (const item of detail.items) {
          const cat = classifyItemOrMerchant(`${item.name} ${r.merchantName}`);
          totals.set(cat, (totals.get(cat) ?? 0) + item.lineTotalTiyin);
        }
      } else {
        const cat = classifyItemOrMerchant(r.merchantName);
        totals.set(cat, (totals.get(cat) ?? 0) + r.totalTiyin);
      }
    }
    return Array.from(totals.entries())
      .map(([cat, value]) => ({
        label: CATEGORY_LABELS[lang][cat],
        value,
        color: CATEGORY_COLORS[cat],
      }))
      .sort((a, b) => b.value - a.value);
  }, [list, detailsMap, lang]);

  const spendSeries = useMemo(() => {
    const buckets = new Map<string, number>();
    for (const r of [...list].reverse()) {
      const label = shortDate(r.occurredAt);
      buckets.set(label, (buckets.get(label) ?? 0) + r.totalTiyin);
    }
    return Array.from(buckets.entries()).slice(-10).map(([label, value]) => ({ label, value }));
  }, [list, shortDate]);

  if (tab === 'landing') {
    return (
      <div className="space-y-4">
        <button type="button" onClick={() => setTab('home')} className="tapora-btn-secondary text-xs">
          <ArrowLeftIcon size={15} />
          <span>{t.customer.home}</span>
        </button>
        <LandingPage isAuthenticated onContinueToApp={() => setTab('home')} />
      </div>
    );
  }

  const navItems: Array<{ id: CustomerTab; label: string; icon: ReactNode }> = [
    { id: 'home', label: t.customer.home, icon: <HomeIcon size={16} /> },
    { id: 'wallet', label: t.customer.wallet, icon: <WalletIcon size={16} /> },
    { id: 'claim', label: t.customer.claim, icon: <QrIcon size={16} /> },
    { id: 'analytics', label: t.customer.analytics, icon: <ChartIcon size={16} /> },
    { id: 'warranties', label: t.customer.warranties, icon: <ShieldIcon size={16} /> },
    { id: 'prices', label: t.customer.prices, icon: <TagIcon size={16} /> },
    { id: 'lists', label: t.customer.lists, icon: <ChecklistIcon size={16} /> },
    { id: 'loyalty', label: t.customer.loyalty, icon: <GiftIcon size={16} /> },
    { id: 'family', label: t.customer.family, icon: <UsersIcon size={16} /> },
    { id: 'offers', label: t.customer.offers, icon: <SparklesIcon size={16} /> },
    { id: 'assistant', label: t.customer.assistant, icon: <SparklesIcon size={16} /> },
    { id: 'eco', label: t.customer.eco, icon: <LeafIcon size={16} /> },
    { id: 'profile', label: t.customer.profile, icon: <UserIcon size={16} /> },
  ];

  async function redeemInlineNfc(event: FormEvent) {
    event.preventDefault();
    setPairError('');
    let secret = pairCode.trim();
    if (!claimTokenPattern.test(secret)) {
      try {
        const u = new URL(secret);
        if (u.origin === location.origin && u.pathname === '/pair') {
          secret = new URLSearchParams(u.hash.slice(1)).get('t') ?? '';
        }
      } catch {
        setPairError(t.customer.pairPlaceholder);
        return;
      }
    }
    if (!claimTokenPattern.test(secret)) {
      setPairError(t.customer.pairPlaceholder);
      return;
    }
    setPairBusy(true);
    try {
      const res = await request<{ receiptId: string }>('/claims', accessToken, {
        method: 'POST',
        body: JSON.stringify({ token: secret, channel: 'NFC' }),
      });
      setPairCode('');
      setRevision((v) => v + 1);
      location.assign(`/receipt/${res.receiptId}`);
    } catch (err) {
      setPairError(errorText(err));
    } finally {
      setPairBusy(false);
    }
  }

  function addWarrantyItem(event: FormEvent) {
    event.preventDefault();
    const chosen = list.find((r) => r.id === warrantyReceiptId) ?? list[0];
    if (!chosen || !warrantyProduct.trim()) return;
    const entry: LocalWarranty = {
      id: crypto.randomUUID(),
      receiptId: chosen.id,
      merchantName: chosen.merchantName,
      productName: warrantyProduct.trim(),
      months: warrantyMonths,
      purchasedAt: chosen.occurredAt,
      note: chosen.storeName,
    };
    const next = [entry, ...warranties];
    setWarranties(next);
    saveJson(warrantyKey, next);
    setWarrantyProduct('');
  }

  function addListItem(event: FormEvent) {
    event.preventDefault();
    if (!newListItem.trim()) return;
    const next = [...shoppingList, { id: crypto.randomUUID(), name: newListItem.trim(), qty: 1, checked: false }];
    setShoppingList(next);
    saveJson(listKey, next);
    setNewListItem('');
  }

  function exportSummaryPdf() {
    downloadReportPdf({
      filename: 'tapora-my-receipts.pdf',
      title: t.customer.wallet,
      subtitle: `${list.length} ${t.customer.savedReceipts}`,
      badge: t.nonFiscal,
      kpis: [
        { label: t.customer.totalSpent, value: money(totalSpentTiyin) },
        { label: t.customer.savedReceipts, value: String(list.length) },
        { label: t.customer.avgReceipt, value: money(avgReceiptTiyin) },
      ],
      columns: ['Merchant', 'Branch', 'Date', 'Total'],
      rows: list.map((r) => [r.merchantName, r.storeName, dateTime(r.occurredAt), money(r.totalTiyin)]),
    });
  }

  function askAssistant(event: FormEvent) {
    event.preventDefault();
    if (!aiPrompt.trim()) return;
    const q = aiPrompt.trim();
    const a = answerReceiptQuestion(q, list, detailsList, lang, money, dateTime);
    setAiHistory((prev) => [...prev, { q, a }]);
    setAiPrompt('');
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[240px_1fr]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block">
        <nav className="tapora-surface sticky top-20 space-y-1 rounded-3xl p-3" aria-label="Customer sections">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`flex w-full items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-left text-xs font-semibold transition ${
                tab === item.id
                  ? 'bg-[var(--bg-emerald-soft)] text-[var(--emerald)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
              }`}
            >
              {item.icon}
              <span className="truncate">{item.label}</span>
            </button>
          ))}
        </nav>
      </aside>

      {/* Mobile horizontal nav */}
      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1 lg:hidden">
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-semibold transition ${
              tab === item.id
                ? 'border-[var(--emerald)] bg-[var(--bg-emerald-soft)] text-[var(--emerald)]'
                : 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
            }`}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </div>

      {/* Main Content */}
      <div className="min-w-0 space-y-6">
        {error && (
          <Notice
            error
            action={
              <button type="button" onClick={() => setRevision((v) => v + 1)} className="tapora-btn-secondary text-xs">
                <RefreshIcon size={14} />
                <span>{t.retry}</span>
              </button>
            }
          >
            {error}
          </Notice>
        )}

        {/* HOME DASHBOARD */}
        {tab === 'home' && (
          <div className="space-y-6 animate-fade-up">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard
                accent
                label={t.customer.totalSpent}
                value={money(totalSpentTiyin)}
                hint={`${list.length} ${t.customer.savedReceipts.toLowerCase()}`}
                icon={<WalletIcon size={18} />}
              />
              <StatCard
                label={t.customer.savedReceipts}
                value={String(list.length)}
                hint={t.nonFiscal}
                icon={<ReceiptIcon size={18} />}
              />
              <StatCard
                label={t.customer.avgReceipt}
                value={money(avgReceiptTiyin)}
                icon={<ChartIcon size={18} />}
              />
              <StatCard
                label={t.customer.paperSaved}
                value={`${eco.paperMeters} m`}
                hint={`${eco.co2Grams} g CO₂e`}
                icon={<LeafIcon size={18} />}
              />
            </div>

            {/* Quick Action Strip */}
            <div className="flex flex-wrap gap-2.5">
              <button type="button" onClick={() => setTab('claim')} className="tapora-btn-primary text-xs">
                <QrIcon size={15} />
                <span>{t.customer.claim}</span>
              </button>
              <button type="button" onClick={exportSummaryPdf} disabled={list.length === 0} className="tapora-btn-secondary text-xs">
                <DownloadIcon size={15} />
                <span>{t.downloadPdf}</span>
              </button>
              <button type="button" onClick={() => setTab('analytics')} className="tapora-btn-secondary text-xs">
                <ChartIcon size={15} />
                <span>{t.customer.analytics}</span>
              </button>
              <button type="button" onClick={() => setTab('assistant')} className="tapora-btn-secondary text-xs">
                <SparklesIcon size={15} />
                <span>{t.customer.assistant}</span>
              </button>
            </div>

            {!receipts && !error && <SkeletonList rows={3} />}

            {receipts && receipts.length === 0 && (
              <EmptyState
                icon={<ReceiptIcon size={26} />}
                title={t.customer.noReceipts}
                description={t.customer.noReceiptsHint}
                action={
                  <a href="/pair" className="tapora-btn-primary">
                    <NfcIcon size={16} />
                    <span>{t.customer.enterPairCode}</span>
                  </a>
                }
              />
            )}

            {receipts && receipts.length > 0 && (
              <div className="grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
                {/* Recent Apple-Wallet style stack */}
                <section className="tapora-surface rounded-3xl p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-lg font-bold">{t.customer.recentReceipts}</h2>
                    <button type="button" onClick={() => setTab('wallet')} className="text-xs font-bold text-[var(--emerald)] hover:underline">
                      {t.customer.viewAll} →
                    </button>
                  </div>
                  <ul className="divide-y divide-[var(--border-color)]">
                    {list.slice(0, 5).map((r) => (
                      <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3.5 first:pt-1 last:pb-1">
                        <div className="min-w-0">
                          <a href={`/receipt/${r.id}`} className="font-bold text-[var(--text-primary)] hover:text-[var(--emerald)] hover:underline">
                            {r.merchantName}
                          </a>
                          <p className="text-xs text-[var(--text-muted)]">
                            {r.storeName} · {dateTime(r.occurredAt)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <NonFiscal compact />
                          <strong className="tabular-nums text-sm font-bold">{money(r.totalTiyin)}</strong>
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>

                <section className="tapora-surface rounded-3xl p-5 sm:p-6 space-y-4">
                  <h2 className="text-lg font-bold">{t.customer.analytics}</h2>
                  <BarTrendChart data={spendSeries} formatValue={money} emptyLabel={t.customer.noReceipts} height={175} />
                </section>
              </div>
            )}
          </div>
        )}

        {/* DIGITAL RECEIPT WALLET + SEARCH & FILTER */}
        {tab === 'wallet' && (
          <div className="space-y-5 animate-fade-up">
            <div className="tapora-surface rounded-3xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-xl font-bold">{t.customer.wallet}</h2>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={filteredReceipts.length === 0}
                    onClick={() =>
                      downloadCsv(
                        'tapora-receipts',
                        ['ID', 'Merchant', 'Store', 'OccurredAt', 'TotalUZS', 'NonFiscal'],
                        filteredReceipts.map((r) => [r.id, r.merchantName, r.storeName, r.occurredAt, r.totalTiyin / 100, true]),
                      )
                    }
                    className="tapora-btn-secondary text-xs"
                  >
                    <DownloadIcon size={14} />
                    <span>{t.downloadCsv}</span>
                  </button>
                  <button type="button" disabled={filteredReceipts.length === 0} onClick={exportSummaryPdf} className="tapora-btn-primary text-xs">
                    <DownloadIcon size={14} />
                    <span>{t.downloadPdf}</span>
                  </button>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="relative">
                  <SearchIcon size={15} className="pointer-events-none absolute top-3 left-3.5 text-[var(--text-muted)]" />
                  <input
                    className="tapora-input pl-9"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={`${t.search}…`}
                    aria-label={t.search}
                  />
                </div>
                <select className="tapora-input" value={merchantFilter} onChange={(e) => setMerchantFilter(e.target.value)}>
                  <option value="ALL">{t.all}</option>
                  {merchantOptions.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
                <select className="tapora-input" value={dateWindow} onChange={(e) => setDateWindow(e.target.value as 'all' | '7d' | '30d')}>
                  <option value="all">{t.all}</option>
                  <option value="7d">7d</option>
                  <option value="30d">30d</option>
                </select>
                <select className="tapora-input" value={sortBy} onChange={(e) => setSortBy(e.target.value as 'newest' | 'highest' | 'lowest')}>
                  <option value="newest">↓ Date</option>
                  <option value="highest">↓ UZS</option>
                  <option value="lowest">↑ UZS</option>
                </select>
              </div>
            </div>

            {!receipts ? (
              <SkeletonList rows={5} />
            ) : filteredReceipts.length === 0 ? (
              <EmptyState
                icon={<SearchIcon size={24} />}
                title={t.customer.noReceipts}
                description={t.customer.noReceiptsHint}
                action={<a href="/pair" className="tapora-btn-primary text-xs">{t.customer.enterPairCode}</a>}
              />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {filteredReceipts.map((r) => {
                  const detail = detailsMap[r.id];
                  return (
                    <a
                      key={r.id}
                      href={`/receipt/${r.id}`}
                      className="tapora-surface group flex flex-col justify-between gap-4 rounded-3xl p-5 transition hover:-translate-y-0.5 hover:border-[var(--emerald)]"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="truncate text-base font-bold text-[var(--text-primary)] group-hover:text-[var(--emerald)]">
                            {r.merchantName}
                          </h3>
                          <p className="text-xs text-[var(--text-muted)]">{r.storeName}</p>
                        </div>
                        <NonFiscal compact />
                      </div>
                      {detail && (
                        <p className="truncate text-xs text-[var(--text-secondary)]">
                          {detail.items.map((i) => `${i.name} ×${i.quantity}`).join(' · ')}
                        </p>
                      )}
                      <div className="flex items-baseline justify-between border-t border-[var(--border-color)] pt-3">
                        <span className="text-xs text-[var(--text-muted)]">{dateTime(r.occurredAt)}</span>
                        <strong className="tabular-nums text-base font-extrabold text-[var(--emerald)]">
                          {money(r.totalTiyin)}
                        </strong>
                      </div>
                    </a>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* QR & NFC CLAIMING */}
        {tab === 'claim' && (
          <div className="grid gap-6 lg:grid-cols-2 animate-fade-up">
            <form className="tapora-surface space-y-4 rounded-3xl p-6" onSubmit={(e) => void redeemInlineNfc(e)}>
              <div className="flex items-center gap-3">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--bg-emerald-soft)] text-[var(--emerald)]">
                  <NfcIcon size={20} />
                </span>
                <div>
                  <h2 className="text-lg font-bold">{t.customer.pairTitle}</h2>
                  <p className="text-xs text-[var(--text-muted)]">{t.customer.claimNote}</p>
                </div>
              </div>
              <input
                className="tapora-input font-mono text-xs"
                value={pairCode}
                onChange={(e) => setPairCode(e.target.value)}
                placeholder={t.customer.pairPlaceholder}
                required
              />
              {pairError && <Notice error>{pairError}</Notice>}
              <div className="flex flex-wrap gap-2">
                <button type="submit" disabled={pairBusy} className="tapora-btn-primary text-xs">
                  {pairBusy ? t.customer.saving : t.customer.saveReceipt}
                </button>
                <a href="/pair" className="tapora-btn-secondary text-xs">/pair</a>
              </div>
            </form>

            <div className="tapora-surface space-y-4 rounded-3xl p-6">
              <div className="flex items-center gap-3">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--bg-mint-soft)] text-[var(--emerald)]">
                  <QrIcon size={20} />
                </span>
                <div>
                  <h2 className="text-lg font-bold">{t.customer.claimTitle}</h2>
                  <p className="text-xs text-[var(--text-muted)]">{t.customer.scanPrompt}</p>
                </div>
              </div>
              <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                {t.nonFiscalHint}
              </p>
              <a href="/claim" className="tapora-btn-secondary w-fit text-xs">/claim</a>
            </div>
          </div>
        )}

        {/* SPENDING ANALYTICS */}
        {tab === 'analytics' && (
          <div className="space-y-6 animate-fade-up">
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="tapora-surface rounded-3xl p-6 space-y-4">
                <h2 className="text-lg font-bold">{t.customer.analytics}</h2>
                <BarTrendChart data={spendSeries} formatValue={money} emptyLabel={t.customer.noReceipts} />
              </div>
              <div className="tapora-surface rounded-3xl p-6 space-y-4">
                <h2 className="text-lg font-bold">{t.customer.totalSpent}</h2>
                <DonutChart
                  slices={categoryBreakdown}
                  centerLabel={t.customer.total}
                  centerValue={money(totalSpentTiyin)}
                  formatValue={money}
                />
              </div>
            </div>
          </div>
        )}

        {/* WARRANTY TRACKER */}
        {tab === 'warranties' && (
          <div className="space-y-5 animate-fade-up">
            <ApiPendingBanner
              local
              title={t.customer.warranties}
              detail="Warranties attach to your real claimed receipts and persist locally on this device. Cross-device warranty cloud sync requires the /api/v1/warranties endpoints."
              endpoint="POST /api/v1/warranties"
            />
            <form onSubmit={addWarrantyItem} className="tapora-surface grid gap-3 rounded-3xl p-5 sm:grid-cols-4">
              <select
                className="tapora-input"
                value={warrantyReceiptId || list[0]?.id || ''}
                onChange={(e) => setWarrantyReceiptId(e.target.value)}
                disabled={list.length === 0}
              >
                {list.map((r) => (
                  <option key={r.id} value={r.id}>{r.merchantName} · {shortDate(r.occurredAt)}</option>
                ))}
              </select>
              <input
                className="tapora-input"
                value={warrantyProduct}
                onChange={(e) => setWarrantyProduct(e.target.value)}
                placeholder="Product / Item name"
                required
              />
              <select
                className="tapora-input"
                value={warrantyMonths}
                onChange={(e) => setWarrantyMonths(Number(e.target.value))}
              >
                <option value={6}>6 months</option>
                <option value={12}>12 months</option>
                <option value={24}>24 months</option>
              </select>
              <button type="submit" disabled={list.length === 0} className="tapora-btn-primary text-xs">
                <PlusIcon size={15} />
                <span>{t.save}</span>
              </button>
            </form>

            {warranties.length === 0 ? (
              <EmptyState icon={<ShieldIcon size={24} />} title={t.customer.warranties} description={t.customer.noReceiptsHint} />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {warranties.map((w) => {
                  const expires = new Date(w.purchasedAt);
                  expires.setMonth(expires.getMonth() + w.months);
                  return (
                    <div key={w.id} className="tapora-surface flex items-start justify-between gap-3 rounded-2xl p-4">
                      <div>
                        <p className="font-bold">{w.productName}</p>
                        <p className="text-xs text-[var(--text-muted)]">{w.merchantName} · {w.months}m</p>
                        <p className="mt-1 text-xs font-semibold text-[var(--emerald)]">
                          Valid until {shortDate(expires.toISOString())}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const next = warranties.filter((x) => x.id !== w.id);
                          setWarranties(next);
                          saveJson(warrantyKey, next);
                        }}
                        className="text-[var(--text-muted)] hover:text-red-500"
                        aria-label="Remove"
                      >
                        <TrashIcon size={16} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* PRICE HISTORY & COMPARISON */}
        {tab === 'prices' && (
          <div className="space-y-5 animate-fade-up">
            <div className="tapora-surface rounded-3xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-bold">{t.customer.prices}</h2>
                <span className="receipt-tag">{detailsList.length} receipts indexed</span>
              </div>
              {priceHistory.length === 0 ? (
                <p className="text-sm text-[var(--text-muted)]">{t.customer.noReceipts}</p>
              ) : (
                <div className="divide-y divide-[var(--border-color)]">
                  {priceHistory.map((item) => (
                    <div key={item.productName} className="flex flex-wrap items-center justify-between gap-4 py-3.5">
                      <div>
                        <p className="font-bold">{item.productName}</p>
                        <p className="text-xs text-[var(--text-muted)]">
                          {item.observations.map((o) => o.merchantName).filter((v, i, a) => a.indexOf(v) === i).join(', ')}
                          {' · '}({item.observations.length}×)
                        </p>
                      </div>
                      <div className="tabular-nums text-right">
                        <p className="font-bold text-[var(--emerald)]">{money(item.latestTiyin)}</p>
                        {item.minTiyin !== item.maxTiyin && (
                          <p className="text-xs text-[var(--text-muted)]">
                            {money(item.minTiyin)} – {money(item.maxTiyin)}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* SHOPPING LISTS */}
        {tab === 'lists' && (
          <div className="space-y-5 animate-fade-up">
            <ApiPendingBanner
              local
              title={t.customer.lists}
              detail="Shopping lists save on this device and estimate prices from your real past receipts. Cloud sync requires /api/v1/shopping-lists."
              endpoint="GET /api/v1/shopping-lists"
            />
            <div className="tapora-surface rounded-3xl p-6 space-y-4">
              <form onSubmit={addListItem} className="flex gap-2">
                <input
                  className="tapora-input"
                  value={newListItem}
                  onChange={(e) => setNewListItem(e.target.value)}
                  placeholder="Non bread, Green tea…"
                />
                <button type="submit" className="tapora-btn-primary shrink-0 text-xs">
                  <PlusIcon size={16} />
                  <span>{t.save}</span>
                </button>
              </form>
              <ul className="divide-y divide-[var(--border-color)]">
                {shoppingList.map((item) => {
                  const match = priceHistory.find((p) => p.productName.toLowerCase() === item.name.toLowerCase());
                  return (
                    <li key={item.id} className="flex items-center justify-between gap-3 py-3">
                      <label className="flex cursor-pointer items-center gap-3">
                        <input
                          type="checkbox"
                          checked={item.checked}
                          onChange={() => {
                            const next = shoppingList.map((x) => (x.id === item.id ? { ...x, checked: !x.checked } : x));
                            setShoppingList(next);
                            saveJson(listKey, next);
                          }}
                          className="h-4 w-4 accent-[var(--emerald)]"
                        />
                        <span className={item.checked ? 'line-through text-[var(--text-muted)]' : 'font-medium'}>
                          {item.name}
                        </span>
                      </label>
                      <div className="flex items-center gap-3">
                        {match && (
                          <span className="tabular-nums text-xs text-[var(--emerald)]">~{money(match.latestTiyin)}</span>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            const next = shoppingList.filter((x) => x.id !== item.id);
                            setShoppingList(next);
                            saveJson(listKey, next);
                          }}
                          className="text-[var(--text-muted)] hover:text-red-500"
                        >
                          <TrashIcon size={15} />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        )}

        {/* CASHBACK & LOYALTY (Honest Pending) */}
        {tab === 'loyalty' && (
          <div className="space-y-5 animate-fade-up">
            <ApiPendingBanner
              title={t.customer.loyalty}
              detail="Verified cashback balances and loyalty point settlement are unavailable in Pilot v1 and are never simulated on the client."
              endpoint="GET /api/v1/loyalty/accounts"
            />
            <EmptyState
              icon={<GiftIcon size={26} />}
              title={t.customer.loyalty}
              description={t.apiPending}
            />
          </div>
        )}

        {/* FAMILY WALLET (Honest Pending) */}
        {tab === 'family' && (
          <div className="space-y-5 animate-fade-up">
            <ApiPendingBanner
              title={t.customer.family}
              detail="Shared household wallets require consent-based receipt sharing and invite endpoints on the server."
              endpoint="GET /api/v1/family-wallet"
            />
            <EmptyState
              icon={<UsersIcon size={26} />}
              title={t.customer.family}
              description={t.apiPending}
            />
          </div>
        )}

        {/* PARTNER OFFERS (Honest Pending) */}
        {tab === 'offers' && (
          <div className="space-y-5 animate-fade-up">
            <ApiPendingBanner
              title={t.customer.offers}
              detail="Live merchant coupons and partner offer activation require the server-side Offers API."
              endpoint="GET /api/v1/offers"
            />
            <EmptyState
              icon={<SparklesIcon size={26} />}
              title={t.customer.offers}
              description={t.apiPending}
            />
          </div>
        )}

        {/* AI ASSISTANT */}
        {tab === 'assistant' && (
          <div className="space-y-5 animate-fade-up">
            <ApiPendingBanner
              local
              title={t.customer.assistant}
              detail="Answers below are computed deterministically from your real loaded receipts. Cloud LLM conversation requires POST /api/v1/assistant/query."
              endpoint="POST /api/v1/assistant/query"
            />
            <div className="tapora-surface rounded-3xl p-6 space-y-4">
              <div className="space-y-3">
                {aiHistory.length === 0 && (
                  <p className="text-sm text-[var(--text-muted)]">
                    Ask about total spend, highest receipt, or product prices (e.g. &ldquo;Non bread&rdquo;, &ldquo;max&rdquo;).
                  </p>
                )}
                {aiHistory.map((item, idx) => (
                  <div key={idx} className="space-y-2">
                    <div className="ml-auto w-fit max-w-[85%] rounded-2xl bg-[var(--emerald)] px-4 py-2.5 text-sm font-medium text-white dark:text-[#071912]">
                      {item.q}
                    </div>
                    <div className="w-fit max-w-[85%] rounded-2xl border border-[var(--border-color)] bg-[var(--bg-subtle)] px-4 py-2.5 text-sm">
                      {item.a}
                    </div>
                  </div>
                ))}
              </div>
              <form onSubmit={askAssistant} className="flex gap-2 pt-2">
                <input
                  className="tapora-input"
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  placeholder="Ask about your receipts…"
                />
                <button type="submit" className="tapora-btn-primary shrink-0">
                  <SendIcon size={16} />
                </button>
              </form>
            </div>
          </div>
        )}

        {/* ECOLOGICAL IMPACT */}
        {tab === 'eco' && (
          <div className="space-y-5 animate-fade-up">
            <div className="grid gap-4 sm:grid-cols-3">
              <StatCard accent label={t.customer.savedReceipts} value={String(eco.receiptCount)} icon={<ReceiptIcon size={18} />} />
              <StatCard label={t.customer.paperSaved} value={`${eco.paperMeters} m`} hint={`${eco.thermalGrams} g`} icon={<LeafIcon size={18} />} />
              <StatCard label="CO₂e avoided" value={`${eco.co2Grams} g`} icon={<SparklesIcon size={18} />} />
            </div>
            <div className="tapora-surface rounded-3xl p-6 text-sm text-[var(--text-secondary)]">
              Calculated strictly from your {eco.receiptCount} claimed non-fiscal receipts (~18 cm base + 2.2 cm per line item).
            </div>
          </div>
        )}

        {/* PROFILE & SETTINGS */}
        {tab === 'profile' && (
          <div className="tapora-surface max-w-2xl space-y-6 rounded-3xl p-6 animate-fade-up">
            <h2 className="text-xl font-bold">{t.customer.profile}</h2>
            <div className="space-y-2 rounded-2xl bg-[var(--bg-subtle)] p-4 text-sm">
              <p className="text-xs font-semibold text-[var(--text-muted)]">User ID</p>
              <p className="font-mono text-xs break-all">{profile?.id ?? userId}</p>
              {profile && profile.memberships.length > 0 && (
                <div className="pt-2">
                  <p className="text-xs font-semibold text-[var(--text-muted)]">Staff memberships</p>
                  <ul className="mt-1 space-y-1">
                    {profile.memberships.map((m) => (
                      <li key={m.merchantId} className="text-xs font-semibold">
                        {m.merchantName} · {m.role}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">Theme</p>
              <div className="flex flex-wrap gap-2">
                {(['light', 'dark', 'system'] as ThemeMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    className={mode === m ? 'tapora-btn-primary text-xs' : 'tapora-btn-secondary text-xs'}
                  >
                    {m === 'light' ? t.themeLight : m === 'dark' ? t.themeDark : t.themeSystem}
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-2">
              <button type="button" onClick={() => setTab('landing')} className="tapora-btn-secondary text-xs">
                {t.workspaces.landing}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
