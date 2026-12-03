import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { io } from 'socket.io-client';
import {
  claimTokenPattern, receiptUpdatedEvent,
  type ClaimChannel, type CustomerReceiptDetail, type CustomerReceiptSummary,
  type MutationResult, type Paged, type PaperSavingsResponse, type PaymentMethod,
  type Profile, type SpendingCategoryRef,
} from '@tapora/shared';
import { BarTrendChart } from '@tapora/shared/charts';
import { downloadCsv } from '@tapora/shared/export';
import { useI18n } from '@tapora/shared/i18n';
import {
  ArrowLeftIcon, ChartIcon, CheckIcon, ChecklistIcon, DownloadIcon, GiftIcon, HomeIcon,
  LeafIcon, NfcIcon, PrintIcon, QrIcon, ReceiptIcon, RefreshIcon, SearchIcon,
  ShieldIcon, SparklesIcon, TagIcon, UserIcon, UsersIcon, WalletIcon,
} from '@tapora/shared/icons';
import {
  CopyButton, EmptyState, NonFiscal, Notice, SkeletonList, StatCard,
  downloadAuthenticatedFile, errorText, mutate, request, useResource, useTheme, type ThemeMode,
} from '@tapora/shared/ui';
import {
  AnalyticsSection, AssistantSection, EcoSection, FamilySection, LoyaltySection,
  OffersSection, PricesSection, ShoppingListsSection, WarrantiesSection,
} from './CustomerSections';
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
}: {
  accessToken: string;
  id: string;
}) {
  const { t, money, dateTime } = useI18n();
  const [rev, setRev] = useState(0);
  const { data, error } = useResource<CustomerReceiptDetail>(`/customer/receipts/${id}`, accessToken, rev);
  const { data: cats } = useResource<Paged<SpendingCategoryRef>>('/customer/categories?page=1&limit=99', accessToken);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [actionErr, setActionErr] = useState('');

  async function downloadServerPdf() {
    if (!data) return;
    setBusy(true);
    setActionErr('');
    try {
      await downloadAuthenticatedFile(`/customer/receipts/${data.id}/pdf`, accessToken, `tapora-receipt-${data.id}.pdf`);
    } catch (failure) {
      setActionErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function assignCategory(categoryId: string) {
    if (!data) return;
    setBusy(true);
    setActionErr('');
    setNotice('');
    try {
      await mutate<MutationResult>(`/customer/receipts/${data.id}/category`, accessToken, 'PUT', {
        categoryId: categoryId || null,
      });
      setRev((v) => v + 1);
      setNotice(t.save);
    } catch (failure) {
      setActionErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function accrueLoyalty() {
    if (!data) return;
    setBusy(true);
    setActionErr('');
    setNotice('');
    try {
      await mutate<MutationResult>(`/customer/loyalty/receipts/${data.id}/accrual`, accessToken, 'POST');
      setNotice(t.simulatedBadge);
    } catch (failure) {
      setActionErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <a className="tapora-btn-secondary text-xs" href="/">
          <span>{t.customer.backToWallet}</span>
        </a>
        {data && (
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void downloadServerPdf()} className="tapora-btn-primary text-xs">
              <DownloadIcon size={15} />
              <span>{t.downloadPdf}</span>
            </button>
            <button type="button" onClick={() => window.print()} className="tapora-btn-secondary text-xs">
              <PrintIcon size={15} />
              <span>{t.print}</span>
            </button>
            <button type="button" disabled={busy} onClick={() => void accrueLoyalty()} className="tapora-btn-secondary text-xs">
              <GiftIcon size={15} />
              <span>{t.customer.accrueLoyalty}</span>
            </button>
          </div>
        )}
      </div>

      {notice && <Notice>{notice}</Notice>}
      {actionErr && <Notice error>{actionErr}</Notice>}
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
                <p className="mt-0.5 text-xs text-emerald-100/75">
                  {dateTime(data.occurredAt)} · UZT · {data.paymentMethod}
                </p>
              </div>
              <NonFiscal />
            </div>
          </div>

          <div className="p-6 sm:p-8 space-y-5">
            {cats && (
              <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--bg-subtle)] p-3 text-xs">
                <span className="font-semibold text-[var(--text-secondary)]">{t.customer.categories}</span>
                <select
                  className="tapora-input w-auto min-w-[180px] py-1.5 text-xs"
                  value={data.category?.id ?? ''}
                  disabled={busy}
                  onChange={(e) => void assignCategory(e.target.value)}
                >
                  <option value="">—</option>
                  {cats.items.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
            )}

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

            <div className="space-y-2 border-t-2 border-[var(--text-primary)]/15 pt-4">
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-semibold text-[var(--text-secondary)]">{t.customer.total}</span>
                <strong className="tabular-nums text-2xl font-extrabold text-[var(--emerald)]">
                  {money(data.totalTiyin)}
                </strong>
              </div>
              {data.refundTiyin > 0 && (
                <>
                  <div className="flex items-baseline justify-between text-xs text-amber-700 dark:text-amber-300">
                    <span>{t.merchant.refundsTotal}</span>
                    <span className="tabular-nums font-semibold">-{money(data.refundTiyin)}</span>
                  </div>
                  <div className="flex items-baseline justify-between text-sm font-bold">
                    <span>{t.merchant.netSales}</span>
                    <span className="tabular-nums">{money(data.netTiyin)}</span>
                  </div>
                </>
              )}
            </div>

            <div className="rounded-2xl bg-[var(--bg-subtle)] p-4 text-xs leading-relaxed text-[var(--text-secondary)]">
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
  const { t, money, dateTime, shortDate } = useI18n();
  const { mode, setMode } = useTheme();
  const [tab, setTab] = useState<CustomerTab>('home');
  const [revision, setRevision] = useState(0);

  // Server-side filters + pagination
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'' | PaymentMethod>('');

  const queryParams = new URLSearchParams({ page: String(page), limit: '30' });
  if (q.trim()) queryParams.set('q', q.trim());
  if (fromDate && toDate && fromDate < toDate) {
    queryParams.set('from', fromDate);
    queryParams.set('to', toDate);
  }
  if (categoryId) queryParams.set('categoryId', categoryId);
  if (paymentMethod) queryParams.set('paymentMethod', paymentMethod);

  const { data: receiptsPage, error } = useResource<Paged<CustomerReceiptSummary>>(
    `/customer/receipts?${queryParams.toString()}`,
    accessToken,
    revision,
  );
  const { data: categories } = useResource<Paged<SpendingCategoryRef>>('/customer/categories?page=1&limit=99', accessToken, revision);
  const { data: paperSavings } = useResource<PaperSavingsResponse>('/customer/paper-savings', accessToken, revision);
  const { data: profile } = useResource<Profile>('/me', accessToken);

  // Hydrate up to 15 owned receipt details for catalog SKU price history + local assistant
  const [detailsMap, setDetailsMap] = useState<Record<string, CustomerReceiptDetail>>({});
  const attemptedHydration = useRef(new Set<string>());
  const list = useMemo(() => receiptsPage?.items ?? [], [receiptsPage]);

  useEffect(() => {
    if (list.length === 0) return;
    let active = true;
    const missing = list.slice(0, 15).filter((r) => !attemptedHydration.current.has(r.id));
    if (missing.length === 0) return;
    (async () => {
      for (const summary of missing) {
        if (!active) break;
        attemptedHydration.current.add(summary.id);
        try {
          const detail = await request<CustomerReceiptDetail>(`/customer/receipts/${summary.id}`, accessToken);
          if (active) setDetailsMap((prev) => ({ ...prev, [summary.id]: detail }));
        } catch {
          // ignore
        }
      }
    })();
    return () => { active = false; };
  }, [accessToken, list]);

  // Real-time Socket.IO invalidation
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

  // Inline NFC pairing
  const [pairCode, setPairCode] = useState('');
  const [pairBusy, setPairBusy] = useState(false);
  const [pairError, setPairError] = useState('');
  const [profileNotice, setProfileNotice] = useState('');

  const detailsList = useMemo(() => Object.values(detailsMap), [detailsMap]);
  const totalSpentTiyin = useMemo(() => list.reduce((s, r) => s + r.totalTiyin, 0), [list]);
  const avgReceiptTiyin = list.length > 0 ? Math.round(totalSpentTiyin / list.length) : 0;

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
    { id: 'lists', label: t.customer.lists, icon: <ChecklistIcon size={16} /> },
    { id: 'prices', label: t.customer.prices, icon: <TagIcon size={16} /> },
    { id: 'family', label: t.customer.family, icon: <UsersIcon size={16} /> },
    { id: 'loyalty', label: t.customer.loyalty, icon: <GiftIcon size={16} /> },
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
      location.assign(`/receipt/${res.receiptId}`);
    } catch (err) {
      setPairError(errorText(err));
    } finally {
      setPairBusy(false);
    }
  }

  async function registerProfile() {
    setProfileNotice('');
    try {
      await mutate<MutationResult>('/customer/profile', accessToken, 'POST');
      setProfileNotice(t.customer.registerProfile);
    } catch (err) {
      setProfileNotice(errorText(err));
    }
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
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

      <div className="no-scrollbar flex min-w-0 max-w-full gap-2 overflow-x-auto pb-1 lg:hidden">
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
                value={String(paperSavings?.digitalReceiptCount ?? list.length)}
                hint={t.nonFiscal}
                icon={<ReceiptIcon size={18} />}
              />
              <StatCard label={t.customer.avgReceipt} value={money(avgReceiptTiyin)} icon={<ChartIcon size={18} />} />
              <StatCard
                label={t.customer.paperSaved}
                value={paperSavings ? `${(paperSavings.potentialPaperLengthMm / 1000).toFixed(2)} m` : '—'}
                icon={<LeafIcon size={18} />}
              />
            </div>

            <div className="flex flex-wrap gap-2.5">
              <button type="button" onClick={() => setTab('claim')} className="tapora-btn-primary text-xs">
                <QrIcon size={15} />
                <span>{t.customer.claim}</span>
              </button>
              <button type="button" onClick={() => setTab('analytics')} className="tapora-btn-secondary text-xs">
                <ChartIcon size={15} />
                <span>{t.customer.analytics}</span>
              </button>
              <button type="button" onClick={() => setTab('warranties')} className="tapora-btn-secondary text-xs">
                <ShieldIcon size={15} />
                <span>{t.customer.warranties}</span>
              </button>
              <button type="button" onClick={() => setTab('family')} className="tapora-btn-secondary text-xs">
                <UsersIcon size={15} />
                <span>{t.customer.family}</span>
              </button>
            </div>

            {!receiptsPage && !error && <SkeletonList rows={3} />}

            {receiptsPage && list.length === 0 && (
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

            {receiptsPage && list.length > 0 && (
              <div className="grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
                <section className="tapora-surface rounded-3xl p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-lg font-bold">{t.customer.recentReceipts}</h2>
                    <button type="button" onClick={() => setTab('wallet')} className="text-xs font-bold text-[var(--emerald)] hover:underline">
                      {t.customer.viewAll} →
                    </button>
                  </div>
                  <ul className="divide-y divide-[var(--border-color)]">
                    {list.slice(0, 6).map((r) => (
                      <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3.5 first:pt-1 last:pb-1">
                        <div className="min-w-0">
                          <a href={`/receipt/${r.id}`} className="font-bold text-[var(--text-primary)] hover:text-[var(--emerald)] hover:underline">
                            {r.merchantName}
                          </a>
                          <p className="text-xs text-[var(--text-muted)]">
                            {r.storeName} · {dateTime(r.occurredAt)} · {r.paymentMethod}
                            {r.category ? ` · ${r.category.name}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <NonFiscal />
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

        {/* DIGITAL WALLET WITH SERVER-SIDE SEARCH, FILTERS & PAGINATION */}
        {tab === 'wallet' && (
          <div className="space-y-5 animate-fade-up">
            <div className="tapora-surface rounded-3xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-xl font-bold">{t.customer.wallet}</h2>
                <button
                  type="button"
                  disabled={list.length === 0}
                  onClick={() =>
                    downloadCsv(
                      'tapora-receipts',
                      ['ID', 'Merchant', 'Store', 'OccurredAt', 'Payment', 'Category', 'TotalUZS', 'NonFiscal'],
                      list.map((r) => [
                        r.id, r.merchantName, r.storeName, r.occurredAt, r.paymentMethod,
                        r.category?.name ?? '', r.totalTiyin / 100, true,
                      ]),
                    )
                  }
                  className="tapora-btn-secondary text-xs"
                >
                  <DownloadIcon size={14} />
                  <span>{t.downloadCsv}</span>
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <div className="relative lg:col-span-2">
                  <SearchIcon size={15} className="pointer-events-none absolute top-3 left-3.5 text-[var(--text-muted)]" />
                  <input
                    className="tapora-input pl-9"
                    value={q}
                    onChange={(e) => { setQ(e.target.value); setPage(1); }}
                    placeholder={`${t.search} (merchant, item, sale ID)…`}
                    aria-label={t.search}
                  />
                </div>
                <select
                  className="tapora-input"
                  value={categoryId}
                  onChange={(e) => { setCategoryId(e.target.value); setPage(1); }}
                >
                  <option value="">{t.customer.categories}: {t.all}</option>
                  {(categories?.items ?? []).map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
                <select
                  className="tapora-input"
                  value={paymentMethod}
                  onChange={(e) => { setPaymentMethod(e.target.value as '' | PaymentMethod); setPage(1); }}
                >
                  <option value="">{t.cashier.paymentMethod}: {t.all}</option>
                  {(['CASH', 'CARD', 'TRANSFER', 'WALLET', 'OTHER', 'UNKNOWN'] as PaymentMethod[]).map((pm) => (
                    <option key={pm} value={pm}>{pm}</option>
                  ))}
                </select>
                <div className="flex gap-2">
                  <input
                    type="date"
                    className="tapora-input text-xs"
                    value={fromDate}
                    onChange={(e) => { setFromDate(e.target.value); setPage(1); }}
                    aria-label="From date"
                  />
                  <input
                    type="date"
                    className="tapora-input text-xs"
                    value={toDate}
                    onChange={(e) => { setToDate(e.target.value); setPage(1); }}
                    aria-label="To date"
                  />
                </div>
              </div>
            </div>

            {!receiptsPage ? (
              <SkeletonList rows={5} />
            ) : list.length === 0 ? (
              <EmptyState
                icon={<SearchIcon size={24} />}
                title={t.customer.noReceipts}
                description={t.customer.noReceiptsHint}
                action={<a href="/pair" className="tapora-btn-primary text-xs">{t.customer.enterPairCode}</a>}
              />
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  {list.map((r) => (
                    <div key={r.id} className="tapora-surface flex flex-col justify-between gap-3 rounded-3xl p-5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <a href={`/receipt/${r.id}`} className="block truncate text-base font-bold text-[var(--text-primary)] hover:text-[var(--emerald)] hover:underline">
                            {r.merchantName}
                          </a>
                          <p className="text-xs text-[var(--text-muted)]">{r.storeName} · {r.paymentMethod}</p>
                        </div>
                        <NonFiscal />
                      </div>
                      {r.category && <span className="receipt-tag w-fit">{r.category.name}</span>}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-color)] pt-3">
                        <span className="text-xs text-[var(--text-muted)]">{dateTime(r.occurredAt)}</span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void downloadAuthenticatedFile(`/customer/receipts/${r.id}/pdf`, accessToken, `tapora-receipt-${r.id}.pdf`)}
                            className="rounded-lg border border-[var(--border-color)] px-2 py-1 text-xs font-semibold hover:border-[var(--emerald)]"
                            title={t.downloadPdf}
                          >
                            PDF
                          </button>
                          <strong className="tabular-nums text-base font-extrabold text-[var(--emerald)]">
                            {money(r.totalTiyin)}
                          </strong>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between">
                  <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="tapora-btn-secondary text-xs">
                    ← Prev
                  </button>
                  <span className="text-xs font-semibold text-[var(--text-muted)]">Page {page}</span>
                  <button type="button" disabled={!receiptsPage.hasMore} onClick={() => setPage((p) => p + 1)} className="tapora-btn-secondary text-xs">
                    Next →
                  </button>
                </div>
              </>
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
              <p className="text-sm leading-relaxed text-[var(--text-secondary)]">{t.nonFiscalHint}</p>
              <a href="/claim" className="tapora-btn-secondary w-fit text-xs">/claim</a>
            </div>
          </div>
        )}

        {tab === 'analytics' && <AnalyticsSection accessToken={accessToken} />}
        {tab === 'warranties' && <WarrantiesSection accessToken={accessToken} receipts={list} />}
        {tab === 'lists' && <ShoppingListsSection accessToken={accessToken} />}
        {tab === 'prices' && <PricesSection accessToken={accessToken} detailsList={detailsList} />}
        {tab === 'family' && <FamilySection accessToken={accessToken} userId={userId} receipts={list} />}
        {tab === 'loyalty' && <LoyaltySection accessToken={accessToken} receipts={list} />}
        {tab === 'offers' && <OffersSection accessToken={accessToken} />}
        {tab === 'assistant' && <AssistantSection accessToken={accessToken} receipts={list} detailsList={detailsList} />}
        {tab === 'eco' && <EcoSection accessToken={accessToken} />}

        {/* PROFILE & SETTINGS */}
        {tab === 'profile' && (
          <div className="tapora-surface max-w-2xl space-y-6 rounded-3xl p-6 animate-fade-up">
            <h2 className="text-xl font-bold">{t.customer.profile}</h2>
            <div className="space-y-3 rounded-2xl bg-[var(--bg-subtle)] p-4 text-sm">
              <p className="text-xs font-semibold text-[var(--text-muted)]">TAPORA Account UUID</p>
              <p className="font-mono text-xs break-all">{profile?.id ?? userId}</p>
              <div className="flex flex-wrap gap-2 pt-1">
                <CopyButton value={profile?.id ?? userId} />
                <button type="button" onClick={() => void registerProfile()} className="tapora-btn-secondary text-xs">
                  <CheckIcon size={14} />
                  <span>{t.customer.registerProfile}</span>
                </button>
              </div>
              {profileNotice && <Notice>{profileNotice}</Notice>}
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
