import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { AuditEntry, ComparableProduct, MutationResult, Paged, Profile } from '@tapora/shared';
import { BarTrendChart, DonutChart } from '@tapora/shared/charts';
import { downloadCsv, downloadReportPdf } from '@tapora/shared/export';
import { useI18n } from '@tapora/shared/i18n';
import {
  ActivityIcon, ChartIcon, CheckIcon, DownloadIcon, PlusIcon, ReceiptIcon, RefreshIcon,
  SearchIcon, SettingsIcon, ShieldIcon, StoreIcon, TagIcon, TerminalIcon, UsersIcon,
} from '@tapora/shared/icons';
import {
  ApiPendingBanner, AuthWorkspace, EmptyState, Notice, PageTitle, SkeletonList,
  StatCard, errorText, mutate, useResource,
} from '@tapora/shared/ui';
import '@tapora/shared/theme.css';
import { TelegramCampaigns } from './TelegramCampaigns';
import { AdminMfaGate, PilotReview } from './PilotReview';
import { TotpSetup } from './TotpSetup';

type AdminTab = 'overview' | 'audit' | 'comparables' | 'merchants' | 'users' | 'terminals' | 'settings' | 'telegram' | 'pilot';

function AdminConsole({ token, telegramEnabled }: { token: string; telegramEnabled: boolean }) {
  const { t, dateTime, shortDate } = useI18n();
  const [tab, setTab] = useState<AdminTab>('overview');
  const [revision, setRevision] = useState(0);
  const [actionFilter, setActionFilter] = useState<'ALL' | AuditEntry['action']>('ALL');
  const [actorFilter, setActorFilter] = useState<'ALL' | 'USER' | 'TERMINAL'>('ALL');
  const [search, setSearch] = useState('');

  const [gtin, setGtin] = useState('');
  const [compName, setCompName] = useState('');
  const [packageLabel, setPackageLabel] = useState('');
  const [mapProductId, setMapProductId] = useState('');
  const [mapComparableId, setMapComparableId] = useState('');
  const [busy, setBusy] = useState(false);
  const [compErr, setCompErr] = useState('');
  const [compMsg, setCompMsg] = useState('');

  const { data: profile } = useResource<Profile>('/me', token, revision);
  const { data: audit, error } = useResource<AuditEntry[]>('/admin/audit', token, revision);
  const { data: comparables } = useResource<Paged<ComparableProduct>>('/customer/comparables?page=1&limit=99', token, revision);

  const entries = useMemo(() => audit ?? [], [audit]);

  const stats = useMemo(() => {
    const ingested = entries.filter((e) => e.action === 'RECEIPT_INGESTED').length;
    const issued = entries.filter((e) => e.action === 'CLAIM_ISSUED').length;
    const claimed = entries.filter((e) => e.action === 'RECEIPT_CLAIMED').length;
    const merchants = new Map<string, { id: string; name: string; events: number }>();
    const users = new Set<string>();
    const terminals = new Set<string>();

    for (const e of entries) {
      const m = merchants.get(e.merchantId) ?? { id: e.merchantId, name: e.merchantName, events: 0 };
      m.events += 1;
      merchants.set(e.merchantId, m);
      if (e.actorType === 'USER') users.add(e.actorId);
      if (e.actorType === 'TERMINAL') terminals.add(e.actorId);
    }

    return {
      ingested,
      issued,
      claimed,
      merchants: Array.from(merchants.values()),
      userIds: Array.from(users),
      terminalIds: Array.from(terminals),
    };
  }, [entries]);

  const activitySeries = useMemo(() => {
    const buckets = new Map<string, number>();
    for (const e of [...entries].reverse()) {
      const label = shortDate(e.createdAt);
      buckets.set(label, (buckets.get(label) ?? 0) + 1);
    }
    return Array.from(buckets.entries()).slice(-10).map(([label, value]) => ({ label, value }));
  }, [entries, shortDate]);

  const filteredAudit = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (actionFilter !== 'ALL' && e.action !== actionFilter) return false;
      if (actorFilter !== 'ALL' && e.actorType !== actorFilter) return false;
      if (!q) return true;
      return (
        e.merchantName.toLowerCase().includes(q) ||
        e.resourceId.toLowerCase().includes(q) ||
        e.actorId.toLowerCase().includes(q)
      );
    });
  }, [entries, actionFilter, actorFilter, search]);

  const actionLabels: Record<AuditEntry['action'], string> = {
    RECEIPT_INGESTED: t.admin.ingested,
    CLAIM_ISSUED: t.admin.handoffIssued,
    RECEIPT_CLAIMED: t.admin.claimed,
  };

  async function verifyComparable(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setCompErr('');
    setCompMsg('');
    try {
      const res = await mutate<MutationResult>('/admin/advanced/comparables', token, 'POST', {
        gtin: gtin.trim(),
        name: compName.trim(),
        packageLabel: packageLabel.trim(),
      });
      setGtin('');
      setCompName('');
      setPackageLabel('');
      setMapComparableId(res.id);
      setRevision((v) => v + 1);
      setCompMsg(`GTIN: ${res.id}`);
    } catch (failure) {
      setCompErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function mapProductToComparable(e: FormEvent) {
    e.preventDefault();
    if (!mapProductId.trim()) return;
    setBusy(true);
    setCompErr('');
    setCompMsg('');
    try {
      await mutate<MutationResult>(
        `/admin/advanced/products/${mapProductId.trim().toLowerCase()}/comparable`,
        token,
        'PUT',
        { comparableId: mapComparableId.trim() ? mapComparableId.trim().toLowerCase() : null },
      );
      setMapProductId('');
      setCompMsg(t.save);
    } catch (failure) {
      setCompErr(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  function exportAuditCsv() {
    downloadCsv(
      'tapora-admin-audit',
      ['ID', 'Action', 'Merchant', 'ActorType', 'ActorID', 'ResourceID', 'CreatedAt'],
      filteredAudit.map((e) => [e.id, e.action, e.merchantName, e.actorType, e.actorId, e.resourceId, e.createdAt]),
    );
  }

  function exportAuditPdf() {
    downloadReportPdf({
      filename: 'tapora-admin-audit.pdf',
      title: 'TAPORA Super Admin Audit',
      subtitle: `${filteredAudit.length} ${t.admin.eventsLabel}`,
      badge: 'Platform Audit',
      kpis: [
        { label: t.admin.ingested, value: String(stats.ingested) },
        { label: t.admin.handoffIssued, value: String(stats.issued) },
        { label: t.admin.claimed, value: String(stats.claimed) },
        { label: t.admin.merchants, value: String(stats.merchants.length) },
      ],
      columns: ['Action', 'Merchant', 'Actor', 'Resource ID', 'Time (UZT)'],
      rows: filteredAudit.map((e) => [
        actionLabels[e.action],
        e.merchantName,
        e.actorType,
        e.resourceId.slice(0, 14),
        dateTime(e.createdAt),
      ]),
    });
  }

  const navItems: Array<{ id: AdminTab; label: string; icon: ReactNode }> = [
    { id: 'pilot', label: t.workspaces.merchant, icon: <StoreIcon size={16} /> },
    { id: 'overview', label: t.admin.overview, icon: <ChartIcon size={16} /> },
    { id: 'audit', label: t.admin.audit, icon: <ActivityIcon size={16} /> },
    { id: 'comparables', label: t.admin.comparables, icon: <TagIcon size={16} /> },
    { id: 'merchants', label: t.admin.merchants, icon: <StoreIcon size={16} /> },
    { id: 'users', label: t.admin.users, icon: <UsersIcon size={16} /> },
    { id: 'terminals', label: t.admin.terminals, icon: <TerminalIcon size={16} /> },
    { id: 'settings', label: t.admin.settings, icon: <SettingsIcon size={16} /> },
  ];
  const telegramAvailable = telegramEnabled && profile?.isAdmin;
  if (telegramAvailable) navItems.push({ id: 'telegram', label: 'Telegram', icon: <ActivityIcon size={16} /> });

  if (error) return <Notice error>{error}</Notice>;
  if (!audit) return <SkeletonList rows={4} />;

  return (
    <div className="space-y-6">
      <PageTitle
        title={t.workspaces.admin}
        description={t.admin.description}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {profile?.isAdmin && (
              <span className="receipt-tag">
                <ShieldIcon size={12} />
                {t.workspaces.admin}
              </span>
            )}
            <button type="button" onClick={() => setRevision((v) => v + 1)} className="tapora-btn-secondary text-xs">
              <RefreshIcon size={14} />
              <span>{t.refresh}</span>
            </button>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
        <aside className="hidden lg:block">
          <nav className="tapora-surface sticky top-20 space-y-1 rounded-3xl p-3" aria-label="Admin sections">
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
          {tab === 'pilot' && <PilotReview token={token} />}
          {tab === 'overview' && (
            <div className="space-y-6 animate-fade-up">
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <StatCard accent label={t.admin.ingested} value={String(stats.ingested)} hint={t.admin.latestAuditHint} icon={<ReceiptIcon size={18} />} />
                <StatCard label={t.admin.handoffIssued} value={String(stats.issued)} icon={<ActivityIcon size={18} />} />
                <StatCard label={t.admin.claimed} value={String(stats.claimed)} icon={<ShieldIcon size={18} />} />
                <StatCard label={t.admin.merchants} value={String(stats.merchants.length)} hint={`${stats.terminalIds.length} ${t.admin.terminals}`} icon={<StoreIcon size={18} />} />
              </div>

              <div className="grid gap-6 xl:grid-cols-2">
                <div className="tapora-surface rounded-3xl p-6 space-y-4">
                  <h2 className="text-lg font-bold">{t.admin.overview}</h2>
                  <BarTrendChart data={activitySeries} formatValue={(v) => `${v}`} emptyLabel={t.admin.noEvents} />
                </div>
                <div className="tapora-surface rounded-3xl p-6 space-y-4">
                  <h2 className="text-lg font-bold">{t.admin.audit}</h2>
                  <DonutChart
                    slices={[
                      { label: t.admin.ingested, value: stats.ingested, color: '#065F46' },
                      { label: t.admin.handoffIssued, value: stats.issued, color: '#DCC18A' },
                      { label: t.admin.claimed, value: stats.claimed, color: '#10B981' },
                    ]}
                    centerLabel={t.admin.eventsLabel}
                    centerValue={String(entries.length)}
                    formatValue={(v) => String(v)}
                  />
                </div>
              </div>
            </div>
          )}

          {tab === 'audit' && (
            <div className="tapora-surface space-y-4 rounded-3xl p-5 sm:p-6 animate-fade-up">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-bold">{t.admin.audit}</h2>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={exportAuditCsv} disabled={filteredAudit.length === 0} className="tapora-btn-secondary text-xs">
                    <DownloadIcon size={14} />
                    <span>{t.downloadCsv}</span>
                  </button>
                  <button type="button" onClick={exportAuditPdf} disabled={filteredAudit.length === 0} className="tapora-btn-primary text-xs">
                    <DownloadIcon size={14} />
                    <span>{t.downloadPdf}</span>
                  </button>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="relative">
                  <SearchIcon size={15} className="pointer-events-none absolute top-3.5 left-3.5 text-[var(--text-muted)]" />
                  <input className="tapora-input pl-10" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`${t.search}…`} />
                </div>
                <select className="tapora-input" value={actionFilter} onChange={(e) => setActionFilter(e.target.value as 'ALL' | AuditEntry['action'])}>
                  <option value="ALL">{t.all}</option>
                  <option value="RECEIPT_INGESTED">{t.admin.ingested}</option>
                  <option value="CLAIM_ISSUED">{t.admin.handoffIssued}</option>
                  <option value="RECEIPT_CLAIMED">{t.admin.claimed}</option>
                </select>
                <select className="tapora-input" value={actorFilter} onChange={(e) => setActorFilter(e.target.value as 'ALL' | 'USER' | 'TERMINAL')}>
                  <option value="ALL">{t.all}</option>
                  <option value="USER">{t.admin.userActor}</option>
                  <option value="TERMINAL">{t.admin.terminalActor}</option>
                </select>
              </div>

              {filteredAudit.length === 0 ? (
                <EmptyState icon={<ActivityIcon size={24} />} title={t.admin.audit} description={t.admin.noAuditMatches} />
              ) : (
                <ul className="divide-y divide-[var(--border-color)]">
                  {filteredAudit.map((entry) => (
                    <li key={entry.id} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="receipt-tag">{actionLabels[entry.action]}</span>
                          <strong className="text-sm">{entry.merchantName}</strong>
                        </div>
                        <p className="text-xs text-[var(--text-muted)]">
                          {entry.actorType === 'USER' ? t.admin.userActor : t.admin.terminalActor}: <span className="font-mono">{entry.actorId.slice(0, 12)}…</span>
                          {' · '}<span className="font-mono">{entry.resourceId}</span>
                        </p>
                      </div>
                      <span className="tabular-nums text-xs text-[var(--text-muted)]">{dateTime(entry.createdAt)} UZT</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {tab === 'comparables' && (
            <div className="space-y-5 animate-fade-up">
              {compErr && <Notice error>{compErr}</Notice>}
              {compMsg && <Notice>{compMsg}</Notice>}

              <form onSubmit={(e) => void verifyComparable(e)} className="tapora-surface grid gap-3 rounded-3xl p-5 sm:grid-cols-2 lg:grid-cols-4">
                <input className="tapora-input font-mono text-xs" value={gtin} onChange={(e) => setGtin(e.target.value)} placeholder={t.admin.gtinPlaceholder} required />
                <input className="tapora-input" value={compName} onChange={(e) => setCompName(e.target.value)} placeholder={t.admin.verifiedProductPlaceholder} required />
                <input className="tapora-input" value={packageLabel} onChange={(e) => setPackageLabel(e.target.value)} placeholder={t.admin.packagePlaceholder} required />
                <button type="submit" disabled={busy} className="tapora-btn-primary text-xs">
                  <PlusIcon size={15} />
                  <span>{t.admin.verifyGtinBtn}</span>
                </button>
              </form>

              <form onSubmit={(e) => void mapProductToComparable(e)} className="tapora-surface grid gap-3 rounded-3xl p-5 sm:grid-cols-[1.2fr_1.2fr_auto]">
                <input className="tapora-input font-mono text-xs" value={mapProductId} onChange={(e) => setMapProductId(e.target.value)} placeholder={t.admin.merchantProductUuidPlaceholder} required />
                <select className="tapora-input" value={mapComparableId} onChange={(e) => setMapComparableId(e.target.value)}>
                  <option value="">{t.admin.clearMappingOption}</option>
                  {(comparables?.items ?? []).map((c) => (
                    <option key={c.id} value={c.id}>{c.name} · {c.packageLabel} ({c.gtin})</option>
                  ))}
                </select>
                <button type="submit" disabled={busy} className="tapora-btn-secondary text-xs">
                  <CheckIcon size={15} />
                  <span>{t.admin.mapProductBtn}</span>
                </button>
              </form>

              <div className="tapora-surface rounded-3xl p-5 space-y-3">
                <h3 className="text-base font-bold">{t.admin.verifiedComparablesTitle} ({comparables?.items.length ?? 0})</h3>
                <ul className="divide-y divide-[var(--border-color)] text-xs">
                  {(comparables?.items ?? []).map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <div>
                        <strong className="text-sm">{c.name}</strong>
                        <p className="text-[var(--text-muted)]">{c.packageLabel} · GTIN {c.gtin}</p>
                      </div>
                      <span className="font-mono text-[var(--text-muted)]">{c.id}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {tab === 'merchants' && (
            <div className="space-y-4 animate-fade-up">
              <ApiPendingBanner
                title={t.admin.merchants}
                detail={t.admin.merchantsNote}
                endpoint="Operator provisioned"
              />
              <div className="tapora-surface rounded-3xl p-6 space-y-3">
                {stats.merchants.map((m) => (
                  <div key={m.id} className="flex items-center justify-between border-b border-[var(--border-color)] py-3 last:border-b-0">
                    <div>
                      <p className="font-bold">{m.name}</p>
                      <p className="font-mono text-xs text-[var(--text-muted)]">{m.id}</p>
                    </div>
                    <span className="receipt-tag">{m.events} {t.admin.eventsLabel}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'users' && (
            <div className="space-y-4 animate-fade-up">
              <ApiPendingBanner
                title={t.admin.users}
                detail={t.admin.usersNote}
                endpoint="Supabase Auth Admin"
              />
              <div className="tapora-surface rounded-3xl p-6 space-y-2 text-xs">
                <p className="text-sm font-bold">{t.admin.observedUsers} ({stats.userIds.length})</p>
                {stats.userIds.map((uid) => (
                  <p key={uid} className="font-mono text-[var(--text-secondary)]">{uid}</p>
                ))}
              </div>
            </div>
          )}

          {tab === 'terminals' && (
            <div className="space-y-4 animate-fade-up">
              <ApiPendingBanner
                title={t.admin.terminals}
                detail={t.admin.terminalsNote}
                endpoint="Operator provisioned"
              />
              <div className="tapora-surface rounded-3xl p-6 space-y-2 text-xs">
                <p className="text-sm font-bold">{t.admin.observedTerminals} ({stats.terminalIds.length})</p>
                {stats.terminalIds.length === 0 ? (
                  <p className="text-[var(--text-muted)]">{t.admin.noTerminalEvents}</p>
                ) : (
                  stats.terminalIds.map((tid) => (
                    <p key={tid} className="font-mono text-[var(--text-secondary)]">{tid}</p>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'telegram' && telegramAvailable && <TelegramCampaigns token={token} />}

          {tab === 'settings' && (
            <div className="tapora-surface rounded-3xl p-6 space-y-2.5 text-sm text-[var(--text-secondary)] animate-fade-up">
              <p><strong>Handoff TTL:</strong> 5 min (PostgreSQL clock enforced)</p>
              <p><strong>Rate limits:</strong> 180 req/IP/min · 90 ingests · 45 handoffs · 12 claims · 60 writes · 12 exports</p>
              <p><strong>Health endpoints:</strong> <code>/livez</code> · <code>/healthz</code></p>
              <p><strong>{t.nonFiscal}:</strong> {t.nonFiscalHint}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <AuthWorkspace
    section="Admin"
    wide
    hintEmail="admin@tapora.test"
    title="Super Admin"
    description="Platforma audit jurnali, GTIN mahsulot taqqoslash va pilot nazorati."
  >
    {(session, { client, config }) => new URLSearchParams(location.search).get('mfa') === 'setup'
      ? <TotpSetup key={session.user.id} client={client} session={session} config={config} />
      : <AdminMfaGate client={client} token={session.access_token}>
      <AdminConsole token={session.access_token} telegramEnabled={Boolean(config.telegram)} />
    </AdminMfaGate>}
  </AuthWorkspace>,
);
