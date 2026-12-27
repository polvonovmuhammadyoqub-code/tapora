import { useEffect, useRef, useState, type FormEvent } from 'react';
import { pairingCodePattern, type CustomerPairing, type PairingCompletion, type ReceiptDetail } from '@tapora/shared';
import { retailCopy, useI18n } from '@tapora/shared/i18n';
import { AuthWorkspace, NonFiscal, Notice, RequestError, Shell, errorText, request, useSupabaseAuth } from '@tapora/shared/ui';
import { TelegramSignIn } from './TelegramAccess';

export function ConnectHandoff({ terminalPublicId, qrCode }: { terminalPublicId?: string; qrCode?: string }) {
  const { lang, t } = useI18n();
  const copy = retailCopy[lang];
  const [code, setCode] = useState(qrCode ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(Boolean(qrCode && pairingCodePattern.test(qrCode)));
  const submitting = useRef(false);

  useEffect(() => {
    if (!qrCode || !pairingCodePattern.test(qrCode) || submitting.current) return;
    submitting.current = true;
    void connect(qrCode).catch((failure: unknown) => {
      setError(errorText(failure));
      submitting.current = false;
      setBusy(false);
    });
  }, [qrCode]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting.current || !pairingCodePattern.test(code)) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      await connect(code, terminalPublicId);
    } catch (failure) {
      setError(errorText(failure));
      submitting.current = false;
      setBusy(false);
    }
  }

  return <Shell section="Receipts"><section className="tapora-surface mx-auto max-w-lg space-y-4 rounded-3xl p-6">
    <NonFiscal />
    <h1 className="text-2xl font-bold">{copy.receipt}</h1>
    <p>{copy.enterCode}</p>
    {error && <Notice error>{error}</Notice>}
    <form onSubmit={(event) => void submit(event)} className="space-y-4">
      <label className="block space-y-1">
        <span>{copy.checkoutCode}</span>
        <input className="tapora-input font-mono" value={code} disabled={busy} required
          autoComplete="off" spellCheck={false} autoCapitalize="characters" maxLength={12} pattern="[A-F0-9]{12}"
          onChange={(event) => setCode(event.target.value.replace(/[^a-f0-9]/gi, '').toUpperCase())} />
      </label>
      <button disabled={busy} className="tapora-btn-primary">{busy ? t.connecting : copy.connect}</button>
    </form>
  </section></Shell>;
}

async function connect(code: string, terminalPublicId?: string) {
  const result = await request<CustomerPairing>('/handoffs/connect', undefined, {
    method: 'POST', body: JSON.stringify({ code, ...(terminalPublicId && { terminalPublicId }) }),
  });
  location.replace(`/handoff/${result.id}`);
}

export function GuestHandoff({ id }: { id: string }) {
  const { lang, t, dateTime, money } = useI18n();
  const copy = retailCopy[lang];
  const { session, error: authError } = useSupabaseAuth('Receipts');
  const [pairing, setPairing] = useState<CustomerPairing>();
  const [receipt, setReceipt] = useState<ReceiptDetail>();
  const [failure, setFailure] = useState('');
  const [attempt, setAttempt] = useState(0);
  const endpoint = `/handoffs/${id}`;
  const accessToken = session?.access_token;
  const mayComplete = session !== undefined || Boolean(authError);

  useEffect(() => {
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const status = await request<CustomerPairing>(`${endpoint}/status`, undefined, { signal: ctrl.signal });
        if (ctrl.signal.aborted) return;
        setPairing(status);
        if (status.state === 'EXPIRED' || status.state === 'CANCELLED') return;
        if ((status.state === 'CONFIRMED' || status.state === 'COMPLETED') && mayComplete) {
          const complete = (token?: string) => request<PairingCompletion>(`${endpoint}/complete`, token, {
            method: 'POST', signal: ctrl.signal,
          });
          let outcome: PairingCompletion;
          try {
            outcome = await complete(accessToken);
          } catch (failure) {
            // An expired session or Auth outage cannot take away a valid in-person guest handoff.
            if (!accessToken || !(failure instanceof RequestError) ||
                !['UNAUTHENTICATED', 'AUTH_UNAVAILABLE'].includes(failure.code ?? '')) throw failure;
            outcome = await complete();
          }
          if (ctrl.signal.aborted) return;
          if (outcome.saved) {
            location.replace(`/receipt/${outcome.receiptId}`);
          } else {
            const detail = await request<ReceiptDetail>(`${endpoint}/receipt`, undefined, { signal: ctrl.signal });
            if (!ctrl.signal.aborted) setReceipt(detail);
          }
          return;
        }
        timer = setTimeout(() => void poll(), 1200);
      } catch (error) {
        if (!ctrl.signal.aborted) setFailure(errorText(error));
      }
    }
    void poll();
    return () => { ctrl.abort(); clearTimeout(timer); };
  }, [endpoint, accessToken, mayComplete, attempt]);

  const closed = pairing?.state === 'CANCELLED' || pairing?.state === 'EXPIRED';
  return <Shell section="Receipts"><section className="tapora-surface mx-auto max-w-md overflow-hidden rounded-3xl">
    <header className="flex flex-wrap items-center justify-between gap-2 bg-[#071B16] px-5 py-4 text-[#F7F5EF] sm:px-6">
      <h1 className="text-base font-bold">{copy.receipt}</h1>
      <span className="tapora-on-dark"><NonFiscal /></span>
    </header>
    <div className="space-y-5 p-5 sm:p-6">
      {failure && <><Notice error>{failure}</Notice>
        <button type="button" className="tapora-btn-secondary" onClick={() => { setFailure(''); setAttempt(attempt + 1); }}>
          {t.retry}
        </button></>}
      {pairing && !receipt && <div role="status" className="space-y-4 py-4 text-center">
        <p className="text-sm font-semibold text-[var(--text-secondary)]">{copy.states[pairing.state]}</p>
        {pairing.state === 'CONNECTED' && <>
          <p className="text-lg font-bold">{copy.showCode}</p>
          <strong className="tapora-check-code">{pairing.checkCode}</strong>
        </>}
        {closed && <p className="leading-relaxed">{copy.expired}</p>}
      </div>}
      {receipt && <>
        <div>
          <h2 className="text-2xl font-extrabold tracking-tight">{receipt.merchantName}</h2>
          <p className="mt-1 text-sm text-[var(--text-muted)]">{receipt.storeName} · {dateTime(receipt.occurredAt)}</p>
        </div>
        <ul className="divide-y divide-dashed divide-[var(--border-strong)] border-y border-dashed border-[var(--border-strong)]">
          {receipt.items.map((item) => <li key={item.position} className="flex justify-between gap-3 py-3">
            <div className="min-w-0"><span className="font-semibold">{item.name}</span>
              <small className="tabular-nums block text-[var(--text-muted)]">{item.quantity} × {money(item.unitPriceTiyin)}</small></div>
            <strong className="tabular-nums whitespace-nowrap">{money(item.lineTotalTiyin)}</strong>
          </li>)}
        </ul>
        <p className="flex items-baseline justify-between gap-3">
          <span className="font-semibold text-[var(--text-secondary)]">{t.customer.total}</span>
          <strong className="tabular-nums text-2xl font-extrabold text-[var(--emerald)] dark:text-[var(--mint)]">{money(receipt.totalTiyin)}</strong>
        </p>
        <div className="grid gap-2.5">
          <a className="tapora-btn-primary" href={`/handoff/${id}/save`}>{copy.wallet}</a>
          <a className="tapora-btn-secondary" href={`/api/v1${endpoint}/pdf?lang=${lang}`} download>{t.downloadPdf}</a>
        </div>
      </>}
    </div>
  </section></Shell>;
}

function SaveReceipt({ id, accessToken }: { id: string; accessToken: string }) {
  const { lang, t } = useI18n();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void request<PairingCompletion>(`/handoffs/${id}/complete`, accessToken, {
      method: 'POST', signal: controller.signal,
    }).then((result) => {
      if (!controller.signal.aborted) location.replace(`/receipt/${result.receiptId}`);
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(errorText(failure));
    });
    return () => controller.abort();
  }, [id, accessToken, attempt]);
  return <div className="space-y-4">
    {error ? <><Notice error>{error}</Notice><button className="tapora-btn-secondary" type="button"
      onClick={() => { setError(''); setAttempt(attempt + 1); }}>{t.retry}</button></> : <Notice>{t.connecting}</Notice>}
    <a className="tapora-btn-secondary" href={`/handoff/${id}`}>{retailCopy[lang].keepViewing}</a>
  </div>;
}

function SaveSignIn({ children, id }: { children: React.ReactNode; id: string }) {
  const { lang } = useI18n();
  return <Shell section="Receipts"><div className="mx-auto grid max-w-md justify-items-center gap-4">
    {children}
    <a className="tapora-btn-secondary" href={`/handoff/${id}`}>{retailCopy[lang].keepViewing}</a>
  </div></Shell>;
}

export function WalletHandoff({ id }: { id: string }) {
  return <AuthWorkspace section="Receipts" registrationPath={`/handoff/${id}/save`}
    renderSignIn={({ client, config, emailCard }) => config.telegram
      ? <TelegramSignIn client={client} emailCard={emailCard} fragment="" /> : emailCard}
    unauthenticatedRender={({ signInCard }) => <SaveSignIn id={id}>{signInCard}</SaveSignIn>}>
    {(session) => <SaveReceipt id={id} accessToken={session.access_token} />}
  </AuthWorkspace>;
}
