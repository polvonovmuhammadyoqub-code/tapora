import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { simulatedSale, type ClaimChannel, type Handoff, type IngestionResult, type ReceiptInput, type TerminalInfo } from '@tapora/shared';
import { AuthWorkspace, errorText, formatDate, formatMoney, NonFiscal, Notice, request, useResource } from '@tapora/shared/ui';
import '@tapora/shared/theme.css';

function Counter({ token }: { token: string }) {
  const { data: terminals, error: terminalError } = useResource<TerminalInfo[]>('/terminals', token);
  const [selected, setSelected] = useState('');
  const [pending, setPending] = useState<{ key: string; sale: ReceiptInput }>();
  const [receipt, setReceipt] = useState<{ id: string; sale: ReceiptInput }>();
  const [handoff, setHandoff] = useState<Handoff>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const terminalId = selected || terminals?.[0]?.id;

  async function recordSale() {
    if (!terminalId) return;
    const key = crypto.randomUUID();
    const entry = pending ?? { key, sale: simulatedSale(terminalId, key) };
    setPending(entry);
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const result = await request<IngestionResult>('/receipts/ingest', token, {
        method: 'POST', headers: { 'Idempotency-Key': entry.key }, body: JSON.stringify(entry.sale),
      });
      setReceipt({ id: result.receiptId, sale: entry.sale });
      setPending(undefined);
      setHandoff(undefined);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function issue(channel: ClaimChannel) {
    if (!receipt) return;
    setBusy(true);
    setError('');
    setNotice('');
    setHandoff(undefined);
    try {
      setHandoff(await request<Handoff>(`/staff/receipts/${receipt.id}/handoff`, token, {
        method: 'POST', body: JSON.stringify({ channel }),
      }));
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function copyLink(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      setNotice('Handoff link copied.');
    } catch {
      setNotice('Select the handoff link to copy it.');
    }
  }

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[1fr_0.9fr]">
      <section className="panel stack">
        <div className="flex items-center justify-between gap-2"><h2>Simulated sale</h2><NonFiscal /></div>
        {terminalError && <Notice error>{terminalError}</Notice>}
        {!terminalError && !terminals && <Notice>Loading terminals…</Notice>}
        {terminals?.length === 0 && <Notice>No active terminals are assigned to this account.</Notice>}
        {!!terminals?.length && (
          <>
            <label>Terminal
              <select value={terminalId} onChange={(event) => setSelected(event.target.value)} disabled={busy || !!pending}>
                {terminals.map((terminal) => (
                  <option key={terminal.id} value={terminal.id}>{terminal.storeName} · {terminal.name}</option>
                ))}
              </select>
            </label>
            <div className="rounded-xl bg-paper p-4">
              <div className="receipt-row"><span>Non bread × 2</span><span>{formatMoney(1_300_000)}</span></div>
              <div className="receipt-row"><span>Green tea × 1</span><span>{formatMoney(2_500_000)}</span></div>
              <div className="receipt-row"><strong>Total</strong><strong>{formatMoney(3_800_000)}</strong></div>
            </div>
            <button className="primary w-fit" onClick={() => void recordSale()} disabled={busy}>
              {pending ? 'Retry recording sale' : 'Record simulated sale'}
            </button>
          </>
        )}
        {error && <Notice error>{error}</Notice>}
      </section>
      <section className="panel stack">
        <h2>Customer handoff</h2>
        {receipt ? (
          <>
            <p className="muted break-all">Sale {receipt.sale.externalSaleId}</p>
            <div className="flex flex-wrap gap-2">
              <button className="primary" onClick={() => void issue('QR')} disabled={busy || !!pending}>Generate QR</button>
              <button className="secondary" onClick={() => void issue('NFC')} disabled={busy || !!pending}>Create NFC pairing</button>
            </div>
            {handoff && (
              <div className="stack border-t border-line pt-4">
                {handoff.qrImage && <img className="w-52 self-center" width={288} height={288} alt="Scan to claim this receipt" src={handoff.qrImage} />}
                <p className="muted">Expires {formatDate(handoff.expiresAt)} UZT. A new handoff replaces the previous one for this sale.</p>
                <label>{handoff.channel === 'QR' ? 'Claim link' : 'Pairing link'}
                  <input value={handoff.url} readOnly onFocus={(event) => event.currentTarget.select()} />
                </label>
                {handoff.channel === 'NFC' && <p className="muted">Give this transaction link to the customer for the pairing screen.</p>}
                <button className="secondary w-fit" onClick={() => void copyLink(handoff.url)}>Copy link</button>
                {notice && <Notice>{notice}</Notice>}
              </div>
            )}
          </>
        ) : <p className="muted">Record a simulated sale to create a QR code or NFC pairing link for the customer.</p>}
      </section>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <AuthWorkspace section="Cashier" title="Cashier counter" description="Record a test sale and hand its digital receipt to the customer.">
    {(session) => <Counter token={session.access_token} />}
  </AuthWorkspace>,
);
