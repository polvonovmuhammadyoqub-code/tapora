import { useMemo, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Profile, StaffReceipt, TerminalInfo } from '@tapora/shared';
import { BarTrendChart, DonutChart } from '@tapora/shared/charts';
import { downloadCsv, downloadReportPdf } from '@tapora/shared/export';
import { useI18n } from '@tapora/shared/i18n';
import {
  ActivityIcon, BoxIcon, CardIcon, ChartIcon, DownloadIcon, GiftIcon, ReceiptIcon,
  RefreshIcon, RefundIcon, SearchIcon, SendIcon, SettingsIcon, SparklesIcon, StoreIcon,
  TagIcon, TerminalIcon, UsersIcon,
} from '@tapora/shared/icons';
import {
  ApiPendingBanner, AuthWorkspace, EmptyState, NonFiscal, Notice, PageTitle,
  SkeletonList, StatCard, useResource,
} from '@tapora/shared/ui';
import '@tapora/shared/theme.css';

type MerchantTab =
  | 'overview'
  | 'transactions'
  | 'products'
  | 'branches'
  | 'inventory'
  | 'refunds'
  | 'loyalty'
  | 'telegram'
  | 'ai'
  | 'integrations';

type Period = 'daily' | 'weekly' | 'monthly' | 'yearly';

function MerchantConsole({ token }: { token: string }) {
  const { t, money, dateTime, shortDate } = useI18n();
  const [tab, setTab] = useState<MerchantTab>('overview');
  const [period, setPeriod] = useState<Period>('monthly');
  const [selection, setSelection] = useState('');
  const [revision, setRevision] = useState(0);
  const [search, setSearch] = useState('');
  const [claimFilter, setClaimFilter] = useState<'all' | 'claimed' | 'unclaimed'>('all');

  const { data: profile, error: profileError } = useResource<Profile>('/me', token, revision);
  const { data: terminals } = useResource<TerminalInfo[]>('/terminals', token, revision);

  const merchants = useMemo(
    () => profile?.memberships.filter(({ role }) => role === 'OWNER' || role === 'MANAGER') ?? [],
    [profile],
  );
  const merchantId = selection || merchants[0]?.merchantId || '';
  const activeMerchant = merchants.find((m) => m.merchantId === merchantId);

  const { data: receipts, error: receiptsError } = useResource<StaffReceipt[]>(
    merchantId ? `/merchants/${merchantId}/receipts` : null,
    token,
    revision,
  );

  const merchantTerminals = useMemo(
    () => (terminals ?? []).filter((term) => term.merchantId === merchantId),
    [terminals, merchantId],
  );

  const periodReceipts = useMemo(() => {
    const list = receipts ?? [];
    const now = Date.now();
    const maxAgeDays = period === 'daily' ? 1 : period === 'weekly' ? 7 : period === 'monthly' ? 30 : 365;
    return list.filter((r) => now - Date.parse(r.occurredAt) <= maxAgeDays * 86_400_000);
  }, [receipts, period]);

  const filteredTransactions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (receipts ?? []).filter((r) => {
      if (claimFilter === 'claimed' && !r.isClaimed) return false;
      if (claimFilter === 'unclaimed' && r.isClaimed) return false;
      if (!q) return true;
      return (
        r.externalSaleId.toLowerCase().includes(q) ||
        r.storeName.toLowerCase().includes(q) ||
        r.terminalId.toLowerCase().includes(q)
      );
    });
  }, [receipts, search, claimFilter]);

  const totalRevenueTiyin = useMemo(
    () => periodReceipts.reduce((acc, r) => acc + r.totalTiyin, 0),
    [periodReceipts],
  );
  const claimedCount = useMemo(
    () => periodReceipts.filter((r) => r.isClaimed).length,
    [periodReceipts],
  );
  const avgValueTiyin = periodReceipts.length > 0 ? Math.round(totalRevenueTiyin / periodReceipts.length) : 0;
  const claimRatePct = periodReceipts.length > 0 ? Math.round((claimedCount / periodReceipts.length) * 100) : 0;

  const revenueSeries = useMemo(() => {
    const buckets = new Map<string, number>();
    for (const r of [...periodReceipts].reverse()) {
      const label = shortDate(r.occurredAt);
      buckets.set(label, (buckets.get(label) ?? 0) + r.totalTiyin);
    }
    return Array.from(buckets.entries()).slice(-12).map(([label, value]) => ({ label, value }));
  }, [periodReceipts, shortDate]);

  const uniqueStores = useMemo(() => {
    const map = new Map<string, { name: string; terminals: TerminalInfo[] }>();
    for (const term of merchantTerminals) {
      const bucket = map.get(term.storeName) ?? { name: term.storeName, terminals: [] };
      bucket.terminals.push(term);
      map.set(term.storeName, bucket);
    }
    return Array.from(map.values());
  }, [merchantTerminals]);

  if (profileError) return <Notice error>{profileError}</Notice>;
  if (!profile) return <SkeletonList rows={4} />;
  if (!merchantId) {
    return (
      <EmptyState
        icon={<StoreIcon size={26} />}
        title={t.workspaces.merchant}
        description={t.merchant.noAccess}
      />
    );
  }

  function exportExcelCsv() {
    downloadCsv(
      `tapora-merchant-${merchantId.slice(0, 8)}`,
      ['ExternalSaleID', 'Store', 'TerminalID', 'OccurredAt', 'Claimed', 'TotalUZS', 'NonFiscal'],
      filteredTransactions.map((r) => [
        r.externalSaleId,
        r.storeName,
        r.terminalId,
        r.occurredAt,
        r.isClaimed,
        r.totalTiyin / 100,
        true,
      ]),
    );
  }

  function exportPdfReport() {
    downloadReportPdf({
      filename: `tapora-merchant-${merchantId.slice(0, 8)}.pdf`,
      title: activeMerchant?.merchantName ?? 'Merchant Report',
      subtitle: `${period.toUpperCase()} · ${filteredTransactions.length} receipts`,
      badge: t.nonFiscal,
      kpis: [
        { label: t.merchant.revenue, value: money(totalRevenueTiyin) },
        { label: t.merchant.receiptsCount, value: String(periodReceipts.length) },
        { label: t.merchant.avgCheck, value: money(avgValueTiyin) },
        { label: t.merchant.claimRate, value: `${claimRatePct}%` },
      ],
      columns: ['Sale ID', 'Store', 'Date', 'Status', 'Total'],
      rows: filteredTransactions.map((r) => [
        r.externalSaleId,
        r.storeName,
        dateTime(r.occurredAt),
        r.isClaimed ? t.merchant.claimed : t.merchant.unclaimed,
        money(r.totalTiyin),
      ]),
    });
  }

  const navItems: Array<{ id: MerchantTab; label: string; icon: ReactNode }> = [
    { id: 'overview', label: t.merchant.overview, icon: <ChartIcon size={16} /> },
    { id: 'transactions', label: t.merchant.transactions, icon: <ReceiptIcon size={16} /> },
    { id: 'products', label: t.merchant.products, icon: <TagIcon size={16} /> },
    { id: 'branches', label: t.merchant.branches, icon: <StoreIcon size={16} /> },
    { id: 'inventory', label: t.merchant.inventory, icon: <BoxIcon size={16} /> },
    { id: 'refunds', label: t.merchant.refunds, icon: <RefundIcon size={16} /> },
    { id: 'loyalty', label: t.merchant.loyalty, icon: <GiftIcon size={16} /> },
    { id: 'telegram', label: t.merchant.telegram, icon: <SendIcon size={16} /> },
    { id: 'ai', label: t.merchant.ai, icon: <SparklesIcon size={16} /> },
    { id: 'integrations', label: t.merchant.integrations, icon: <SettingsIcon size={16} /> },
  ];

  return (
    <div className="space-y-6">
      <PageTitle
        title={activeMerchant?.merchantName ?? t.workspaces.merchant}
        description={t.nonFiscalHint}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              className="tapora-input w-auto min-w-[180px]"
              value={merchantId}
              onChange={(e) => setSelection(e.target.value)}
              aria-label={t.merchant.selectMerchant}
            >
              {merchants.map((m) => (
                <option key={m.merchantId} value={m.merchantId}>
                  {m.merchantName} ({m.role})
                </option>
              ))}
            </select>
            <button type="button" onClick={() => setRevision((v) => v + 1)} className="tapora-btn-secondary text-xs">
              <RefreshIcon size={14} />
              <span>{t.refresh}</span>
            </button>
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[235px_1fr]">
        <aside className="hidden lg:block">
          <nav className="tapora-surface sticky top-20 space-y-1 rounded-3xl p-3" aria-label="Merchant sections">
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

        <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1 lg:hidden">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-semibold ${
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
          {receiptsError && <Notice error>{receiptsError}</Notice>}

          {/* OVERVIEW */}
          {tab === 'overview' && (
            <div className="space-y-6 animate-fade-up">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] p-1">
                  {(['daily', 'weekly', 'monthly', 'yearly'] as Period[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPeriod(p)}
                      className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                        period === p ? 'bg-[var(--emerald)] text-white dark:text-[#071912]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {t.merchant[p]}
                    </button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={exportExcelCsv} disabled={!receipts?.length} className="tapora-btn-secondary text-xs">
                    <DownloadIcon size={14} />
                    <span>{t.downloadCsv}</span>
                  </button>
                  <button type="button" onClick={exportPdfReport} disabled={!receipts?.length} className="tapora-btn-primary text-xs">
                    <DownloadIcon size={14} />
                    <span>{t.downloadPdf}</span>
                  </button>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <StatCard accent label={t.merchant.revenue} value={money(totalRevenueTiyin)} hint={`${periodReceipts.length} receipts`} icon={<ChartIcon size={18} />} />
                <StatCard label={t.merchant.receiptsCount} value={String(periodReceipts.length)} hint={`${merchantTerminals.length} terminals`} icon={<ReceiptIcon size={18} />} />
                <StatCard label={t.merchant.avgCheck} value={money(avgValueTiyin)} icon={<ActivityIcon size={18} />} />
                <StatCard label={t.merchant.claimRate} value={`${claimRatePct}%`} hint={`${claimedCount} ${t.merchant.claimed.toLowerCase()}`} icon={<UsersIcon size={18} />} />
              </div>

              <div className="grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
                <div className="tapora-surface rounded-3xl p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-lg font-bold">{t.merchant.revenue}</h2>
                    <NonFiscal compact />
                  </div>
                  <BarTrendChart data={revenueSeries} formatValue={money} emptyLabel="No receipts in period" />
                </div>

                <div className="tapora-surface rounded-3xl p-6 space-y-4">
                  <h2 className="text-lg font-bold">{t.merchant.claimRate}</h2>
                  <DonutChart
                    slices={[
                      { label: t.merchant.claimed, value: claimedCount, color: '#0E6B4B' },
                      { label: t.merchant.unclaimed, value: Math.max(0, periodReceipts.length - claimedCount), color: '#C9F27B' },
                    ]}
                    centerLabel={t.merchant.receiptsCount}
                    centerValue={String(periodReceipts.length)}
                    formatValue={(v) => String(v)}
                  />
                </div>
              </div>

              {/* Cash vs Card Payment Statistics (honest API boundary) */}
              <div className="tapora-surface rounded-3xl p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <CardIcon size={18} className="text-[var(--emerald)]" />
                  <h2 className="text-lg font-bold">Cash &amp; Card Payment Breakdown</h2>
                </div>
                <ApiPendingBanner
                  title="Payment method split requires ReceiptInput.paymentMethod"
                  detail={`Total recorded revenue is ${money(totalRevenueTiyin)}. Pilot v1 ingestion omits payment method metadata; cash vs Uzcard/Humo/Visa split will activate once the POS adapter schema extension ships.`}
                  endpoint="GET /api/v1/merchants/:merchantId/analytics"
                />
              </div>
            </div>
          )}

          {/* TRANSACTIONS & EXCEL/PDF EXPORTS */}
          {tab === 'transactions' && (
            <div className="space-y-4 animate-fade-up">
              <div className="tapora-surface rounded-3xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-lg font-bold">{t.merchant.transactions}</h2>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={exportExcelCsv} disabled={filteredTransactions.length === 0} className="tapora-btn-secondary text-xs">
                      <DownloadIcon size={14} />
                      <span>{t.downloadCsv}</span>
                    </button>
                    <button type="button" onClick={exportPdfReport} disabled={filteredTransactions.length === 0} className="tapora-btn-primary text-xs">
                      <DownloadIcon size={14} />
                      <span>{t.downloadPdf}</span>
                    </button>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="relative">
                    <SearchIcon size={15} className="pointer-events-none absolute top-3 left-3.5 text-[var(--text-muted)]" />
                    <input
                      className="tapora-input pl-9"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder={`${t.search} (sale ID, store)…`}
                    />
                  </div>
                  <select className="tapora-input" value={claimFilter} onChange={(e) => setClaimFilter(e.target.value as 'all' | 'claimed' | 'unclaimed')}>
                    <option value="all">{t.all}</option>
                    <option value="claimed">{t.merchant.claimed}</option>
                    <option value="unclaimed">{t.merchant.unclaimed}</option>
                  </select>
                </div>

                {!receipts ? (
                  <SkeletonList rows={4} />
                ) : filteredTransactions.length === 0 ? (
                  <EmptyState icon={<ReceiptIcon size={24} />} title={t.merchant.transactions} description="No matching receipts found." />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-[var(--border-color)] text-xs text-[var(--text-muted)]">
                        <tr>
                          <th className="py-3 pr-3 font-semibold">Sale ID</th>
                          <th className="py-3 pr-3 font-semibold">Branch</th>
                          <th className="py-3 pr-3 font-semibold">Date (UZT)</th>
                          <th className="py-3 pr-3 font-semibold">Status</th>
                          <th className="py-3 text-right font-semibold">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-color)]">
                        {filteredTransactions.map((r) => (
                          <tr key={r.id}>
                            <td className="py-3 pr-3 font-mono text-xs font-semibold">{r.externalSaleId}</td>
                            <td className="py-3 pr-3 text-xs text-[var(--text-secondary)]">{r.storeName}</td>
                            <td className="py-3 pr-3 text-xs text-[var(--text-muted)]">{dateTime(r.occurredAt)}</td>
                            <td className="py-3 pr-3">
                              <span
                                className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                                  r.isClaimed
                                    ? 'bg-[var(--bg-emerald-soft)] text-[var(--emerald)]'
                                    : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                                }`}
                              >
                                {r.isClaimed ? t.merchant.claimed : t.merchant.unclaimed}
                              </span>
                            </td>
                            <td className="tabular-nums py-3 text-right font-bold">{money(r.totalTiyin)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TOP PRODUCTS */}
          {tab === 'products' && (
            <div className="space-y-4 animate-fade-up">
              <ApiPendingBanner
                title={t.merchant.products}
                detail="Staff receipt summaries omit line items in Pilot v1. SKU-level sales aggregation requires the merchant analytics rollup endpoint."
                endpoint="GET /api/v1/merchants/:merchantId/analytics/top-products"
              />
              <EmptyState icon={<TagIcon size={24} />} title={t.merchant.products} description={t.apiPending} />
            </div>
          )}

          {/* STORES, TERMINALS & CASHIERS */}
          {tab === 'branches' && (
            <div className="space-y-5 animate-fade-up">
              <div className="tapora-surface rounded-3xl p-6 space-y-4">
                <h2 className="text-lg font-bold">{t.merchant.branches}</h2>
                {uniqueStores.length === 0 ? (
                  <p className="text-sm text-[var(--text-muted)]">No active terminals assigned.</p>
                ) : (
                  <div className="grid gap-4 sm:grid-cols-2">
                    {uniqueStores.map((store) => (
                      <div key={store.name} className="tapora-subtle rounded-2xl p-4 space-y-2">
                        <div className="flex items-center gap-2 font-bold">
                          <StoreIcon size={16} className="text-[var(--emerald)]" />
                          <span>{store.name}</span>
                        </div>
                        <ul className="space-y-1 text-xs text-[var(--text-secondary)]">
                          {store.terminals.map((term) => (
                            <li key={term.id} className="flex items-center gap-2 font-mono">
                              <TerminalIcon size={13} />
                              <span>{term.name}</span>
                              <span className="text-[var(--text-muted)]">({term.id.slice(0, 8)})</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <ApiPendingBanner
                title="Self-serve Branch & Cashier Management"
                detail="Store provisioning, terminal key rotation, and cashier staff invitations are operator-controlled in Pilot v1."
                endpoint="GET / POST /api/v1/merchants/:merchantId/staff"
              />
            </div>
          )}

          {/* INVENTORY */}
          {tab === 'inventory' && (
            <div className="space-y-4 animate-fade-up">
              <ApiPendingBanner
                title={t.merchant.inventory}
                detail="SKU stock tracking and barcode catalog management require the Merchant Inventory API."
                endpoint="GET / POST /api/v1/merchants/:merchantId/inventory"
              />
              <EmptyState icon={<BoxIcon size={24} />} title={t.merchant.inventory} description={t.apiPending} />
            </div>
          )}

          {/* REFUNDS */}
          {tab === 'refunds' && (
            <div className="space-y-4 animate-fade-up">
              <ApiPendingBanner
                title={t.merchant.refunds}
                detail="TAPORA never initiates card/cash refunds directly. Refund records mirror verified fiscal POS returns via the Refunds API."
                endpoint="POST /api/v1/merchants/:merchantId/refunds"
              />
              <EmptyState icon={<RefundIcon size={24} />} title={t.merchant.refunds} description={t.apiPending} />
            </div>
          )}

          {/* LOYALTY */}
          {tab === 'loyalty' && (
            <div className="space-y-4 animate-fade-up">
              <ApiPendingBanner
                title={t.merchant.loyalty}
                detail="Cashback percentages and tier rules require server-side ledger verification before activation."
                endpoint="GET / PUT /api/v1/merchants/:merchantId/loyalty"
              />
              <EmptyState icon={<GiftIcon size={24} />} title={t.merchant.loyalty} description={t.apiPending} />
            </div>
          )}

          {/* TELEGRAM REPORTING */}
          {tab === 'telegram' && (
            <div className="space-y-4 animate-fade-up">
              <ApiPendingBanner
                title={t.merchant.telegram}
                detail="Automated shift summaries and anomaly alerts via Telegram Bot require encrypted bot-chat binding on the server."
                endpoint="PUT /api/v1/merchants/:merchantId/integrations/telegram"
              />
              <EmptyState icon={<SendIcon size={24} />} title={t.merchant.telegram} description={t.apiPending} />
            </div>
          )}

          {/* AI ANALYTICS */}
          {tab === 'ai' && (
            <div className="space-y-5 animate-fade-up">
              <ApiPendingBanner
                local
                title={t.merchant.ai}
                detail="Live heuristics below are computed directly from your real receipts; predictive forecasting requires the server AI endpoint."
                endpoint="POST /api/v1/merchants/:merchantId/analytics/ai"
              />
              <div className="tapora-surface rounded-3xl p-6 space-y-3">
                <h3 className="text-base font-bold">Observed Signals</h3>
                <ul className="space-y-2 text-sm text-[var(--text-secondary)]">
                  <li>• Claim adoption in current period: <strong>{claimRatePct}%</strong> ({claimedCount}/{periodReceipts.length}).</li>
                  <li>• Average receipt basket: <strong className="tabular-nums">{money(avgValueTiyin)}</strong>.</li>
                  <li>• Active terminals reporting: <strong>{merchantTerminals.length}</strong>.</li>
                </ul>
              </div>
            </div>
          )}

          {/* INTEGRATIONS */}
          {tab === 'integrations' && (
            <div className="space-y-4 animate-fade-up">
              <ApiPendingBanner
                title={t.merchant.integrations}
                detail="POS adapters (iiko, Poster, 1C, R-Keeper) and Soliq fiscal receipt reference linking require vendor integration endpoints."
                endpoint="GET / PUT /api/v1/merchants/:merchantId/integrations"
              />
              <div className="tapora-surface rounded-3xl p-6 text-sm text-[var(--text-secondary)]">
                <strong>Fiscal boundary:</strong> {t.nonFiscalHint}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <AuthWorkspace
    section="Merchant"
    wide
    hintEmail="owner@tapora.test"
    title="Merchant dashboard"
    description="Real-time non-fiscal sales analytics, exports, and branch operations."
  >
    {(session) => <MerchantConsole token={session.access_token} />}
  </AuthWorkspace>,
);
