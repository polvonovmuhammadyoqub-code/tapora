import { useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { simulatedSale, type IngestionResult, type TerminalInfo } from '@tapora/shared';
import { useI18n } from '@tapora/shared/i18n';
import { CheckIcon, PlusIcon, RefreshIcon, TerminalIcon, WifiOffIcon } from '@tapora/shared/icons';
import {
  AppProviders, NonFiscal, Notice, PageTitle, RequestError, Shell,
  errorText, request, useOnlineStatus,
} from '@tapora/shared/ui';
import { list, remove, save, type Entry } from './outbox';
import '@tapora/shared/theme.css';

function Outbox({ terminal, credential }: { terminal: TerminalInfo; credential: string }) {
  const { t, money, dateTime } = useI18n();
  const online = useOnlineStatus();
  const [entries, setEntries] = useState<Entry[]>();
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    list(terminal.id).then(
      (saved) => { if (active) setEntries(saved); },
      (failure) => { if (active) setError(errorText(failure)); },
    );
    return () => { active = false; };
  }, [terminal.id]);

  async function enqueue() {
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const key = crypto.randomUUID();
      await save({ key, sale: simulatedSale(terminal.id, key), createdAt: Date.now() });
      setEntries(await list(terminal.id));
      setStatus(`${t.agent.queued}: ${key.slice(0, 8)}`);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function synchronize() {
    setBusy(true);
    setError('');
    setStatus('');
    let synchronized = 0;
    try {
      for (const entry of await list(terminal.id)) {
        if (entry.blockedReason) continue;
        try {
          await request<IngestionResult>('/receipts/ingest', credential, {
            method: 'POST',
            headers: { 'Idempotency-Key': entry.key },
            body: JSON.stringify(entry.sale),
          });
        } catch (failure) {
          if (failure instanceof RequestError && [400, 409, 413, 422].includes(failure.status)) {
            await save({ ...entry, blockedReason: failure.message });
            continue;
          }
          throw failure;
        }
        await remove(entry.key);
        synchronized++;
      }
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      try {
        setEntries(await list(terminal.id));
      } catch (failure) {
        setError(errorText(failure));
      }
      if (synchronized > 0) setStatus(`Synced ${synchronized} ${synchronized === 1 ? 'sale' : 'sales'}.`);
      setBusy(false);
    }
  }

  return (
    <section className="tapora-surface max-w-3xl space-y-5 rounded-3xl p-6 sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--bg-emerald-soft)] text-[var(--emerald)]">
            <TerminalIcon size={22} />
          </span>
          <div>
            <h2 className="text-xl font-bold">{terminal.name}</h2>
            <p className="text-xs text-[var(--text-muted)]">{terminal.merchantName} · {terminal.storeName}</p>
          </div>
        </div>
        <NonFiscal />
      </div>

      <div className="flex flex-wrap gap-2.5">
        <button type="button" className="tapora-btn-primary text-xs" disabled={busy || !entries} onClick={() => void enqueue()}>
          <PlusIcon size={15} />
          <span>{t.agent.queueBtn}</span>
        </button>
        <button
          type="button"
          className="tapora-btn-secondary text-xs"
          disabled={busy || !online || !entries?.some((entry) => !entry.blockedReason)}
          onClick={() => void synchronize()}
        >
          {online ? <RefreshIcon size={15} /> : <WifiOffIcon size={15} />}
          <span>{busy ? t.loading : t.agent.syncBtn}</span>
        </button>
      </div>

      {status && <Notice>{status}</Notice>}
      {error && <Notice error>{error}</Notice>}

      {entries?.length === 0 && <p className="text-sm text-[var(--text-muted)]">{t.agent.emptyOutbox}</p>}
      {!!entries?.length && (
        <ul className="divide-y divide-[var(--border-color)]" aria-label="Queued sales">
          {entries.map((entry) => (
            <li key={entry.key} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
              <div className="min-w-0 break-all">
                <strong className="font-mono text-sm">{entry.sale.externalSaleId}</strong>
                <p className="text-xs text-[var(--text-muted)]">
                  {dateTime(entry.sale.occurredAt)} UZT · <span className="tabular-nums font-semibold">{money(entry.sale.totalTiyin)}</span>
                </p>
                {entry.blockedReason && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{entry.blockedReason}</p>}
              </div>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ${
                  entry.blockedReason
                    ? 'bg-[var(--bg-error-soft)] text-red-700 dark:text-red-300'
                    : 'bg-[var(--bg-emerald-soft)] text-[var(--emerald)]'
                }`}
              >
                {!entry.blockedReason && <CheckIcon size={12} />}
                {entry.blockedReason ? t.agent.needsReview : t.agent.queued}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function AgentApp() {
  const { t } = useI18n();
  const [binding, setBinding] = useState<{ credential: string; terminal: TerminalInfo }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const credential = String(new FormData(event.currentTarget).get('credential')).trim();
    if (!/^tpr_[A-Za-z0-9_-]{43}$/.test(credential)) {
      setError('Enter a valid terminal credential.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      const [terminal] = await request<TerminalInfo[]>('/terminals', credential);
      if (!terminal) throw new Error('The assigned terminal is not available.');
      setBinding({ credential, terminal });
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Shell section="Agent">
      <PageTitle
        title={t.agent.title}
        description="Queue simulated non-fiscal sales in IndexedDB and sync them idempotently when connectivity returns."
      />
      {binding ? (
        <div className="space-y-4">
          <Outbox terminal={binding.terminal} credential={binding.credential} />
          <button type="button" className="tapora-btn-secondary text-xs" onClick={() => setBinding(undefined)}>
            {t.agent.disconnectBtn}
          </button>
        </div>
      ) : (
        <form className="tapora-surface max-w-md space-y-4 rounded-3xl p-6 sm:p-8" onSubmit={(event) => void connect(event)}>
          <div className="flex items-center gap-2.5">
            <TerminalIcon size={20} className="text-[var(--emerald)]" />
            <h2 className="text-xl font-bold">{t.agent.connectTitle}</h2>
          </div>
          <label className="block space-y-1.5 text-xs font-semibold text-[var(--text-secondary)]">
            <span>{t.agent.credentialLabel}</span>
            <input
              className="tapora-input font-mono text-xs"
              name="credential"
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder="tpr_..."
              required
            />
          </label>
          {error && <Notice error>{error}</Notice>}
          <button className="tapora-btn-primary w-full" disabled={busy}>
            {busy ? t.connecting : t.agent.connectBtn}
          </button>
        </form>
      )}
    </Shell>
  );
}

createRoot(document.getElementById('root')!).render(
  <AppProviders>
    <AgentApp />
  </AppProviders>,
);
