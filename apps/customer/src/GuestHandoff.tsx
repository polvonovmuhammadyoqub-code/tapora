import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { pairingCodePattern, type CustomerPairing, type PairingCompletion, type ReceiptDetail } from '@tapora/shared';
import { retailCopy, useI18n } from '@tapora/shared/i18n';
import { AuthWorkspace, NonFiscal, Notice, RequestError, Shell, errorText, request, useSupabaseAuth } from '@tapora/shared/ui';
import { TelegramSignIn } from './TelegramAccess';

export function ConnectHandoff({ terminalPublicId, qrCode }: { terminalPublicId?: string; qrCode?: string }) {
  const { lang, t } = useI18n();
  const copy = retailCopy[lang];
  const [code, setCode] = useState(qrCode ?? '');
  const [error, setError] = useState('');
  const automatic = qrCode ? pairingCodePattern.test(qrCode) : Boolean(terminalPublicId);
  const [busy, setBusy] = useState(automatic);
  const [notReady, setNotReady] = useState(false);
  const submitting = useRef(false);

  const connectAutomatically = useCallback(async () => {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    setNotReady(false);
    try {
      await connect(qrCode ? { code: qrCode } : { terminalPublicId });
    } catch (failure) {
      const reason = failure instanceof RequestError ? failure.code : undefined;
      if (reason === 'NO_OPEN_SALE') setNotReady(true);
      else if (reason !== 'SALE_CODE_REQUIRED') setError(errorText(failure));
      submitting.current = false;
      setBusy(false);
    }
  }, [qrCode, terminalPublicId]);

  useEffect(() => { if (automatic) void connectAutomatically(); }, [automatic, connectAutomatically]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting.current || !pairingCodePattern.test(code)) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      await connect({ code, ...(terminalPublicId && { terminalPublicId }) });
    } catch (failure) {
      setError(errorText(failure));
      submitting.current = false;
      setBusy(false);
    }
  }

  return <Shell section="Receipts"><section className="tapora-surface mx-auto max-w-lg space-y-4 rounded-3xl p-6">
    <NonFiscal />
    <h1 className="text-2xl font-bold">{copy.receipt}</h1>
    {error && <Notice error>{error}</Notice>}
    {busy ? <p role="status">{t.connecting}</p> : notReady ? <>
      <p role="status">{copy.noOpenSale}</p>
      <button type="button" className="tapora-btn-primary" onClick={() => void connectAutomatically()}>{t.retry}</button>
      <button type="button" className="tapora-btn-secondary" onClick={() => setNotReady(false)}>{copy.haveCode}</button>
    </> : <><p>{copy.enterCode}</p>
    <form onSubmit={(event) => void submit(event)} className="space-y-4">
      <label className="block space-y-1">
        <span>{copy.checkoutCode}</span>
        <input className="tapora-input font-mono" value={code} required
          autoComplete="off" spellCheck={false} autoCapitalize="characters" maxLength={12} pattern="[A-F0-9]{12}"
          onChange={(event) => setCode(event.target.value.replace(/[^a-f0-9]/gi, '').toUpperCase())} />
      </label>
      <button className="tapora-btn-primary">{copy.connect}</button>
    </form></>}
  </section></Shell>;
}

async function connect(input: { code?: string; terminalPublicId?: string }) {
  const result = await request<CustomerPairing>('/handoffs/connect', undefined, {
    method: 'POST', body: JSON.stringify(input),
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

  return <Shell section="Receipts"><section className="tapora-surface mx-auto max-w-2xl space-y-4 rounded-3xl p-6">
    <NonFiscal />
    <h1 className="text-2xl font-bold">{copy.receipt}</h1>
    {failure && <><Notice error>{failure}</Notice>
      <button type="button" className="tapora-btn-secondary" onClick={() => { setFailure(''); setAttempt(attempt + 1); }}>
        {t.retry}
      </button></>}
    {pairing && !receipt && <div role="status">
      <p>{copy.states[pairing.state]}</p>
      {pairing.state === 'CONNECTED' && <p>{copy.showCode} <strong className="block font-mono text-2xl">{pairing.checkCode}</strong></p>}
      {(pairing.state === 'CANCELLED' || pairing.state === 'EXPIRED') && <p>{copy.expired}</p>}
    </div>}
    {receipt && <>
      <h2 className="text-xl font-bold">{receipt.merchantName}</h2>
      <p>{receipt.storeName} · {dateTime(receipt.occurredAt)}</p>
      <ul className="divide-y divide-[var(--border-color)]">
        {receipt.items.map((item) => <li key={item.position} className="flex justify-between gap-3 py-2">
          <div><span>{item.name}</span><small className="block">{item.quantity} × {money(item.unitPriceTiyin)}</small></div>
          <strong>{money(item.lineTotalTiyin)}</strong>
        </li>)}
      </ul>
      <p className="text-right text-lg font-bold">{t.customer.total} {money(receipt.totalTiyin)}</p>
      <div className="flex flex-wrap gap-3">
        <a className="tapora-btn-secondary" href={`/api/v1${endpoint}/pdf?lang=${lang}`} download>{t.downloadPdf}</a>
        <a className="tapora-btn-primary" href={`/handoff/${id}/save`}>{copy.wallet}</a>
      </div>
    </>}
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
  return <AuthWorkspace section="Receipts" title="Save to Tapora Wallet" description="Sign in to save this receipt."
    registrationPath={`/handoff/${id}/save`}
    renderSignIn={({ client, config, emailCard }) => config.telegram
      ? <TelegramSignIn client={client} emailCard={emailCard} fragment="" /> : emailCard}
    unauthenticatedRender={({ signInCard }) => <SaveSignIn id={id}>{signInCard}</SaveSignIn>}>
    {(session) => <SaveReceipt id={id} accessToken={session.access_token} />}
  </AuthWorkspace>;
}
