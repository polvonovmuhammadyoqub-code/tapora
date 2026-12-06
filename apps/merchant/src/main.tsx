import { useMemo, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type {
  BranchRow, BusinessAnalytics, CashierRow, Paged, Profile, StaffReceipt, TerminalInfo,
} from '@tapora/shared';
import { BarTrendChart, DonutChart } from '@tapora/shared/charts';
import { useI18n } from '@tapora/shared/i18n';
import {
  ActivityIcon, BoxIcon, ChartIcon, DownloadIcon, GiftIcon, ReceiptIcon, RefreshIcon,
  RefundIcon, SearchIcon, SendIcon, SettingsIcon, StoreIcon, TagIcon, UsersIcon,
} from '@tapora/shared/icons';
import {
  AuthWorkspace, NonFiscal, Notice, PageTitle, SkeletonList, StatCard,
  downloadAuthenticatedFile, errorText, todayTashkentDate, useResource,
} from '@tapora/shared/ui';
import '@tapora/shared/theme.css';
import {
  ActivitySection, BranchesCashiersSection, CatalogSection, IntegrationsBoundarySection,
  InventorySection, LoyaltyOffersSection, RefundsSection, TelegramSection,
} from './MerchantSections';

import { BusinessApplicationForm } from './BusinessApplicationForm';

type MerchantTab =
  | 'overview'
  | 'transactions'
  | 'products'
  | 'branches'
  | 'inventory'
  | 'refunds'
  | 'loyalty'
  | 'telegram'
  | 'activity'
  | 'integrations';

type Period = 'day' | 'week' | 'month' | 'year';

function MerchantConsole({ token }: { token: string }) {
  const { t, money, moneyBig, dateTime } = useI18n();
  const [tab, setTab] = useState<MerchantTab>('overview');
  const [period, setPeriod] = useState<Period>('month');
  const [anchorDate, setAnchorDate] = useState(() => todayTashkentDate());
  const [storeFilter, setStoreFilter] = useState('');
  const [cashierFilter, setCashierFilter] = useState('');
  const [selection, setSelection] = useState('');
  const [revision, setRevision] = useState(0);
  const [search, setSearch] = useState('');
  const [exportErr, setExportErr] = useState('');

  const { data: profile, error: profileError } = useResource<Profile>('/me', token, revision);
  const { data: terminals } = useResource<TerminalInfo[]>('/terminals', token, revision);

  const merchants = useMemo(
    () => profile?.memberships.filter(({ role }) => role === 'OWNER' || role === 'MANAGER') ?? [],
    [profile],
  );
  const merchantId = selection || merchants[0]?.merchantId || '';
  const activeMerchant = merchants.find((m) => m.merchantId === merchantId);

  const analyticsParams = new URLSearchParams({ period, date: anchorDate });
  if (storeFilter) analyticsParams.set('storeId', storeFilter);
  if (cashierFilter) analyticsParams.set('cashierId', cashierFilter);

  const { data: analytics, error: analyticsErr } = useResource<BusinessAnalytics>(
    merchantId ? `/business/${merchantId}/analytics?${analyticsParams.toString()}` : null,
    token,
    revision,
  );
  const { data: receipts, error: receiptsError } = useResource<StaffReceipt[]>(
    merchantId ? `/merchants/${merchantId}/receipts` : null,
    token,
    revision,
  );
  const { data: branches } = useResource<Paged<BranchRow>>(
    merchantId ? `/business/${merchantId}/branches?page=1&limit=99` : null,
    token,
    revision,
  );
  const { data: cashiers } = useResource<Paged<CashierRow>>(
    merchantId ? `/business/${merchantId}/cashiers?page=1&limit=99` : null,
    token,
    revision,
  );

  const merchantTerminals = useMemo(
    () => (terminals ?? []).filter((term) => term.merchantId === merchantId),
    [terminals, merchantId],
  );

  const filteredTransactions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (receipts ?? []).filter((r) =>
      !q || r.externalSaleId.toLowerCase().includes(q) || r.storeName.toLowerCase().includes(q),
    );
  }, [receipts, search]);

  if (profileError) return <Notice error>{profileError}</Notice>;
  if (!profile) return <SkeletonList rows={4} />;
  if (!merchantId) {
    return <BusinessApplicationForm token={token} />;
  }

  async function downloadServerReport(format: 'pdf' | 'xlsx') {
    setExportErr('');
    try {
      await downloadAuthenticatedFile(
        `/business/${merchantId}/reports/sales?${analyticsParams.toString()}&format=${format}`,
        token,
        `tapora-sales-${anchorDate}.${format}`,
      );
    } catch (failure) {
      setExportErr(errorText(failure));
    }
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
    { id: 'activity', label: t.merchant.activity, icon: <ActivityIcon size={16} /> },
    { id: 'integrations', label: t.merchant.integrations, icon: <SettingsIcon size={16} /> },
  ];

  const methodColors = ['#065F46', '#10B981', '#34D399', '#DCC18A', '#2B6CB0', '#5C726A'];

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
              onChange={(e) => { setSelection(e.target.value); setStoreFilter(''); setCashierFilter(''); }}
              aria-label={t.merchant.selectMerchant}
            >
              {merchants.map((m) => (
                <option key={m.merchantId} value={m.merchantId}>{m.merchantName} ({m.role})</option>
              ))}
            </select>
            <button type="button" onClick={() => setRevision((v) => v + 1)} className="tapora-btn-secondary text-xs">
              <RefreshIcon size={14} />
              <span>{t.refresh}</span>
            </button>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
        <aside className="hidden lg:block">
          <nav className="tapora-surface sticky top-20 space-y-1 rounded-3xl p-3" aria-label="Merchant sections">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex min-h-[44px] w-full items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-left text-xs font-semibold transition ${
                  tab === item.id
                    ? 'bg-[var(--bg-emerald-soft)] text-[var(--emerald)] dark:text-[var(--mint)]'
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
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border px-4 text-xs font-semibold ${
                tab === item.id
                  ? 'border-[var(--emerald-bright)] bg-[var(--bg-emerald-soft)] text-[var(--emerald)] dark:text-[var(--mint)]'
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
          {analyticsErr && <Notice error>{analyticsErr}</Notice>}
          {exportErr && <Notice error>{exportErr}</Notice>}

          {/* OVERVIEW */}
          {tab === 'overview' && (
            <div className="space-y-6 animate-fade-up">
              <div className="tapora-surface flex flex-wrap items-center justify-between gap-3 rounded-3xl p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-full border border-[var(--border-color)] bg-[var(--bg-subtle)] p-1">
                    {(
                      [
                        ['day', t.merchant.daily],
                        ['week', t.merchant.weekly],
                        ['month', t.merchant.monthly],
                        ['year', t.merchant.yearly],
                      ] as const
                    ).map(([p, label]) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setPeriod(p)}
                        className={`min-h-[38px] rounded-full px-3.5 text-xs font-bold transition ${
                          period === p ? 'bg-[var(--emerald)] text-white' : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <input type="date" className="tapora-input w-auto py-1.5 text-xs" value={anchorDate} onChange={(e) => setAnchorDate(e.target.value)} />
                  <select className="tapora-input w-auto py-1.5 text-xs" value={storeFilter} onChange={(e) => setStoreFilter(e.target.value)}>
                    <option value="">{t.merchant.allBranches}</option>
                    {(branches?.items ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </select>
                  <select className="tapora-input w-auto py-1.5 text-xs" value={cashierFilter} onChange={(e) => setCashierFilter(e.target.value)}>
                    <option value="">{t.merchant.allCashiers}</option>
                    {(cashiers?.items ?? []).map((c) => <option key={c.userId} value={c.userId}>{c.userId.slice(0, 8)}…</option>)}
                  </select>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => void downloadServerReport('xlsx')} className="tapora-btn-secondary text-xs">
                    <DownloadIcon size={14} />
                    <span>{t.downloadXlsx}</span>
                  </button>
                  <button type="button" onClick={() => void downloadServerReport('pdf')} className="tapora-btn-primary text-xs">
                    <DownloadIcon size={14} />
                    <span>{t.downloadPdf}</span>
                  </button>
                </div>
              </div>

              {!analytics && !analyticsErr && <SkeletonList rows={3} />}

              {analytics && (
                <>
                  <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    <StatCard accent label={t.merchant.netSales} value={moneyBig(analytics.netSalesTiyin)} hint={`${analytics.startDate} → ${analytics.endDateExclusive}`} icon={<ChartIcon size={18} />} />
                    <StatCard label={t.merchant.revenue} value={moneyBig(analytics.revenueTiyin)} hint={`${analytics.transactionCount} ${t.merchant.salesCountSuffix}`} icon={<ReceiptIcon size={18} />} />
                    <StatCard label={t.merchant.avgCheck} value={moneyBig(analytics.averageReceiptTiyin)} hint={`${analytics.refundCount} ${t.merchant.refundsCountSuffix}`} icon={<UsersIcon size={18} />} />
                    <StatCard label={t.merchant.refundsTotal} value={moneyBig(analytics.refundTiyin)} icon={<RefundIcon size={18} />} />
                  </div>

                  <div className="grid gap-6 xl:grid-cols-2">
                    <div className="tapora-surface rounded-3xl p-6 space-y-4">
                      <h3 className="text-base font-bold">{t.merchant.paymentMethodsTitle}</h3>
                      <DonutChart
                        slices={analytics.paymentMethods.map((m, i) => ({
                          label: m.paymentMethod,
                          value: Math.max(0, Number(BigInt(m.netSalesTiyin))),
                          color: methodColors[i % methodColors.length] ?? '#065F46',
                        }))}
                        centerLabel={t.merchant.netSales}
                        centerValue={moneyBig(analytics.netSalesTiyin)}
                        formatValue={(v) => moneyBig(v)}
                      />
                    </div>

                    <div className="tapora-surface rounded-3xl p-6 space-y-4">
                      <h3 className="text-base font-bold">{t.merchant.topProductsTitle}</h3>
                      <BarTrendChart
                        data={analytics.products.slice(0, 8).map((p) => ({
                          label: p.name,
                          value: Number(BigInt(p.revenueTiyin)),
                        }))}
                        formatValue={(v) => moneyBig(v)}
                        emptyLabel={t.merchant.noProductSales}
                      />
                    </div>
                  </div>
                </>
              )}

              <section className="tapora-surface rounded-3xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-bold">{t.merchant.transactions}</h2>
                  <NonFiscal />
                </div>
                {!receipts ? <SkeletonList rows={2} /> : receipts.length === 0 ? (
                  <Notice>{t.merchant.noReceiptsYet}</Notice>
                ) : (
                  <ul className="divide-y divide-[var(--border-color)]">
                    {receipts.slice(0, 10).map((r) => (
                      <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                        <div className="min-w-0 break-all">
                          <strong className="font-mono text-sm">{r.externalSaleId}</strong>
                          <p className="text-xs text-[var(--text-muted)]">{r.storeName} · {dateTime(r.occurredAt)}</p>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="text-xs font-semibold text-[var(--text-secondary)]">
                            {r.isClaimed ? t.merchant.claimed : t.merchant.unclaimed}
                          </span>
                          <NonFiscal />
                          <strong className="tabular-nums text-sm">{money(r.totalTiyin)}</strong>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )}

          {/* FULL TRANSACTIONS LIST */}
          {tab === 'transactions' && (
            <div className="tapora-surface rounded-3xl p-6 space-y-4 animate-fade-up">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-bold">{t.merchant.transactions}</h2>
                <div className="relative w-full sm:w-72">
                  <SearchIcon size={15} className="pointer-events-none absolute top-3.5 left-3.5 text-[var(--text-muted)]" />
                  <input className="tapora-input pl-10" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`${t.search}…`} />
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[var(--border-color)] text-xs text-[var(--text-muted)]">
                    <tr>
                      <th className="py-3 pr-3">{t.merchant.saleIdCol}</th>
                      <th className="py-3 pr-3">{t.merchant.branchCol}</th>
                      <th className="py-3 pr-3">{t.merchant.dateCol}</th>
                      <th className="py-3 pr-3">{t.merchant.statusCol}</th>
                      <th className="py-3 text-right">{t.merchant.amountCol}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-color)]">
                    {filteredTransactions.map((r) => (
                      <tr key={r.id}>
                        <td className="py-3 pr-3 font-mono text-xs font-semibold">{r.externalSaleId}</td>
                        <td className="py-3 pr-3 text-xs">{r.storeName}</td>
                        <td className="py-3 pr-3 text-xs text-[var(--text-muted)]">{dateTime(r.occurredAt)}</td>
                        <td className="py-3 pr-3 text-xs font-semibold">{r.isClaimed ? t.merchant.claimed : t.merchant.unclaimed}</td>
                        <td className="tabular-nums py-3 text-right font-bold">{money(r.totalTiyin)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'products' && <CatalogSection merchantId={merchantId} token={token} />}
          {tab === 'branches' && <BranchesCashiersSection merchantId={merchantId} token={token} terminals={merchantTerminals} />}
          {tab === 'inventory' && <InventorySection merchantId={merchantId} token={token} />}
          {tab === 'refunds' && <RefundsSection merchantId={merchantId} token={token} receipts={receipts ?? []} />}
          {tab === 'loyalty' && <LoyaltyOffersSection merchantId={merchantId} token={token} />}
          {tab === 'telegram' && <TelegramSection merchantId={merchantId} token={token} />}
          {tab === 'activity' && <ActivitySection merchantId={merchantId} token={token} />}
          {tab === 'integrations' && <IntegrationsBoundarySection />}
        </div>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <AuthWorkspace
    section="Merchant"
    allowEmailRegistration
    registrationPath="/merchant/"
    wide
    hintEmail="owner@tapora.test"
    title="Biznes boshqaruv paneli"
    description="Savdo tahlili, mahsulotlar katalogi, filiallar, ombor, qaytarishlar va Telegram hisobotlari."
  >
    {(session) => <MerchantConsole token={session.access_token} />}
  </AuthWorkspace>,
);
