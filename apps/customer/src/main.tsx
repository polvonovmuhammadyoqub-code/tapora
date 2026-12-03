import { useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { io } from 'socket.io-client';
import { claimTokenPattern, receiptUpdatedEvent, type ClaimChannel, type ReceiptDetail, type ReceiptSummary } from '@tapora/shared';
import { AuthWorkspace, errorText, formatDate, formatMoney, NonFiscal, Notice, request, useResource } from '@tapora/shared/ui';
import '@tapora/shared/theme.css';

const path = location.pathname;
const channel: ClaimChannel | null = path === '/claim' ? 'QR' : path === '/pair' ? 'NFC' : null;
const detailId = /^\/receipt\/([a-f0-9-]+)$/i.exec(path)?.[1];
const fragment = new URLSearchParams(location.hash.slice(1));
const suppliedToken = channel ? fragment.get('t') ?? '' : '';
if (suppliedToken) history.replaceState(null, '', path);

function Claim({ channel, accessToken }: { channel: ClaimChannel; accessToken: string }) {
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
        setError('Enter the pairing code or link supplied by the cashier.');
        return;
      }
    }
    if (!claimTokenPattern.test(secret)) {
      setError('Ask the cashier for a fresh handoff for this sale.');
      return;
    }
    setBusy(true);
    try {
      const result = await request<{ receiptId: string }>('/claims', accessToken, {
        method: 'POST', body: JSON.stringify({ token: secret, channel }),
      });
      location.replace(`/receipt/${result.receiptId}`);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  if (channel === 'QR' && !suppliedToken) {
    return <div className="panel stack"><Notice>Scan the QR code displayed by the cashier for your sale.</Notice><a className="quiet w-fit" href="/">My receipts</a></div>;
  }
  return (
    <form className="panel stack max-w-xl" onSubmit={(event) => void save(event)}>
      <h2>{channel === 'NFC' ? 'Pair this transaction' : 'Save this receipt'}</h2>
      <p className="muted">The receipt will be saved to the account you signed in with.</p>
      {channel === 'NFC' && !suppliedToken && (
        <label>Pairing code or link
          <input value={code} onChange={(event) => setCode(event.target.value)} autoComplete="off" spellCheck={false} required />
        </label>
      )}
      {error && <Notice error>{error}</Notice>}
      <button className="primary w-fit" disabled={busy}>{busy ? 'Saving…' : 'Save receipt'}</button>
    </form>
  );
}

function ReceiptList({ accessToken }: { accessToken: string }) {
  const [revision, setRevision] = useState(0);
  const { data, error } = useResource<ReceiptSummary[]>('/receipts', accessToken, revision);

  useEffect(() => {
    const socket = io({ auth: { accessToken }, transports: ['websocket'] });
    const refresh = () => setRevision((value) => value + 1);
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

  if (error) return <Notice error>{error}</Notice>;
  if (!data) return <Notice>Loading your receipts…</Notice>;
  return (
    <section className="panel max-w-3xl" aria-label="Saved receipts">
      {data.length === 0 ? (
        <div className="stack">
          <h2>No saved receipts yet</h2>
          <p className="muted">Scan a cashier’s QR code or use a pairing code after checkout.</p>
          <a className="secondary w-fit" href="/pair">Enter a pairing code</a>
        </div>
      ) : (
        <ul>
          {data.map((receipt) => (
            <li key={receipt.id} className="receipt-row">
              <div className="min-w-0">
                <a className="font-semibold text-forest hover:underline" href={`/receipt/${receipt.id}`}>{receipt.merchantName}</a>
                <p className="muted">{receipt.storeName} · {formatDate(receipt.occurredAt)}</p>
              </div>
              <div className="flex flex-wrap items-center gap-3"><NonFiscal /><strong>{formatMoney(receipt.totalTiyin)}</strong></div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Detail({ accessToken, id }: { accessToken: string; id: string }) {
  const { data, error } = useResource<ReceiptDetail>(`/receipts/${id}`, accessToken);

  return (
    <div className="stack max-w-xl">
      <a className="quiet w-fit" href="/">← All receipts</a>
      {error ? <Notice error>{error}</Notice> : !data ? <Notice>Loading your receipt…</Notice> : (
        <article className="panel">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2>{data.merchantName}</h2>
              <p className="muted mt-1">{data.storeName}</p>
              <p className="muted">{formatDate(data.occurredAt)} · UZT</p>
            </div>
            <NonFiscal />
          </div>
          <ul className="mt-6 border-y border-dashed border-line py-4">
            {data.items.map((item) => (
              <li key={item.position} className="receipt-row">
                <div><strong>{item.name}</strong><p className="muted">{item.quantity} × {formatMoney(item.unitPriceTiyin)}</p></div>
                <span>{formatMoney(item.lineTotalTiyin)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-5 flex items-baseline justify-between gap-3">
            <span className="muted">Total</span>
            <strong className="text-2xl tracking-tight">{formatMoney(data.totalTiyin)}</strong>
          </div>
          <p className="muted mt-5">Keep the original fiscal receipt from the merchant.</p>
        </article>
      )}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <AuthWorkspace
    section="Receipts"
    title={channel ? 'Claim a receipt' : detailId ? 'Receipt details' : 'Your receipts'}
    description={channel ? 'Sign in with your pilot account to save your checkout receipt.' : 'View digital copies from participating stores.'}
  >
    {(session) => channel
      ? <Claim accessToken={session.access_token} channel={channel} />
      : detailId
        ? <Detail accessToken={session.access_token} id={detailId} />
        : <ReceiptList accessToken={session.access_token} />}
  </AuthWorkspace>,
);
