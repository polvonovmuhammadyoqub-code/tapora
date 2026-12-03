import { useState, useEffect, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { simulatedSale, type IngestionResult, type TerminalInfo } from '@tapora/shared';
import { errorText, formatDate, NonFiscal, Notice, PageTitle, RequestError, request, Shell } from '@tapora/shared/ui';
import { list, remove, save, type Entry } from './outbox';
import '@tapora/shared/theme.css';

function Outbox({ terminal, credential }: { terminal: TerminalInfo; credential: string }) {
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
      setStatus('Sale saved to this browser’s outbox.');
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
            method: 'POST', headers: { 'Idempotency-Key': entry.key }, body: JSON.stringify(entry.sale),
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
    <section className="panel stack max-w-3xl">
      <div className="flex flex-wrap justify-between gap-2">
        <div><h2>{terminal.name}</h2><p className="muted">{terminal.merchantName} · {terminal.storeName}</p></div>
        <NonFiscal />
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="primary" disabled={busy || !entries} onClick={() => void enqueue()}>Queue simulated sale</button>
        <button className="secondary" disabled={busy || !entries?.some((entry) => !entry.blockedReason)} onClick={() => void synchronize()}>
          {busy ? 'Working…' : 'Sync queued sales'}
        </button>
      </div>
      {status && <Notice>{status}</Notice>}
      {error && <Notice error>{error}</Notice>}
      {entries?.length === 0 && <p className="muted">The outbox is empty.</p>}
      {!!entries?.length && (
        <ul aria-label="Queued sales">
          {entries.map((entry) => (
            <li key={entry.key} className="receipt-row">
              <div className="min-w-0 break-all">
                <strong>{entry.sale.externalSaleId}</strong>
                <p className="muted">{formatDate(entry.sale.occurredAt)} UZT</p>
                {entry.blockedReason && <p className="muted">{entry.blockedReason}</p>}
              </div>
              <span className="muted">{entry.blockedReason ? 'Needs review' : 'Queued'}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Agent() {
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
      <PageTitle title="POS agent outbox" description="Queue simulated sales on this device and sync them when the connection returns." />
      {binding ? (
        <div className="stack">
          <Outbox terminal={binding.terminal} credential={binding.credential} />
          <button className="quiet w-fit" onClick={() => setBinding(undefined)}>Disconnect terminal</button>
        </div>
      ) : (
        <form className="panel stack max-w-md" onSubmit={(event) => void connect(event)}>
          <h2>Connect terminal</h2>
          <label>Terminal credential<input name="credential" type="password" autoComplete="off" spellCheck={false} required /></label>
          {error && <Notice error>{error}</Notice>}
          <button className="primary w-fit" disabled={busy}>{busy ? 'Connecting…' : 'Connect terminal'}</button>
        </form>
      )}
    </Shell>
  );
}

createRoot(document.getElementById('root')!).render(<Agent />);
