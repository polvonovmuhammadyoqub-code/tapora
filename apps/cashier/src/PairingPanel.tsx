import { useEffect, useState, type FormEvent } from 'react';
import type { StaffPairingStatus, StartedPairing } from '@tapora/shared';
import { retailCopy, useI18n } from '@tapora/shared/i18n';
import { CopyButton, Notice, errorText, request } from '@tapora/shared/ui';

export function PairingPanel({ pairing, token, nfc }: { pairing: StartedPairing; token: string; nfc: boolean }) {
  const { lang, t, dateTime } = useI18n();
  const copy = retailCopy[lang];
  const [status, setStatus] = useState<StaffPairingStatus>(pairing);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [pollError, setPollError] = useState('');
  const [busy, setBusy] = useState(false);
  const endpoint = `/staff/pairings/${pairing.id}`;
  const active = ['WAITING', 'CONNECTED', 'CONFIRMED'].includes(status.state);
  const monitoring = active || status.telegramDelivery === 'PENDING' || status.telegramDelivery === 'SENDING';

  useEffect(() => {
    if (!monitoring || busy) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const result = await request<StaffPairingStatus>(endpoint, token, { signal: controller.signal });
        if (!controller.signal.aborted) {
          setStatus(result);
          setPollError('');
        }
      } catch (failure) {
        if (!controller.signal.aborted) setPollError(errorText(failure));
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(() => void poll(), active ? 1700 : 5000);
      }
    }
    timer = setTimeout(() => void poll(), 600);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [active, busy, endpoint, monitoring, token]);

  async function update(action: 'confirm' | 'cancel', event?: FormEvent) {
    event?.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      setStatus(await request<StaffPairingStatus>(`${endpoint}/${action}`, token, {
        method: 'POST', ...(action === 'confirm' && { body: JSON.stringify({ checkCode: code }) }),
      }));
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return <div className="space-y-4 border-t border-[var(--border-color)] pt-4">
    <p role="status" className="text-sm font-semibold">{copy.states[status.state]}</p>
    {status.telegramDelivery && <p className="text-xs">Telegram · {copy.delivery[status.telegramDelivery]}</p>}
    {(error || pollError) && <Notice error>{error || pollError}</Notice>}
    {active && <>
      {nfc && <p className="tapora-subtle rounded-xl p-3 text-sm">
        {copy.checkoutCode} <strong className="block font-mono tracking-wider">{pairing.code}</strong>
      </p>}
      {!nfc && <img
        className="mx-auto w-48 rounded-xl bg-white p-2"
        width={288} height={288} alt="Scan to claim this receipt" src={pairing.qrImage}
      />}
      <p className="text-xs">{t.cashier.expiresAtLabel} {dateTime(pairing.expiresAt)} UZT</p>
      <label className="block space-y-1 text-xs font-semibold">
        <span>{nfc ? copy.nfcUrl : t.cashier.claimLinkLabel}</span>
        <input className="tapora-input font-mono" value={nfc ? pairing.nfcUrl : pairing.qrUrl}
          readOnly onFocus={(event) => event.currentTarget.select()} />
      </label>
      <CopyButton value={nfc ? pairing.nfcUrl : pairing.qrUrl} />
      {nfc && <details className="text-sm">
        <summary>{t.cashier.generateQr}</summary>
        <img className="mx-auto w-48 rounded-xl bg-white p-2"
          width={288} height={288} alt="Scan to claim this receipt" src={pairing.qrImage} />
        <CopyButton value={pairing.qrUrl} />
      </details>}
      {status.state === 'CONNECTED' && <form onSubmit={(event) => void update('confirm', event)} className="space-y-2">
        <p className="text-xs">{copy.verifyPhone}</p>
        <label className="block space-y-1 text-xs font-semibold">
          <span>{copy.phoneCode}</span>
          <input required className="tapora-input font-mono" autoComplete="off" inputMode="numeric" pattern="[0-9]{8}"
            maxLength={8} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))} />
        </label>
        <button className="tapora-btn-primary text-xs" disabled={busy || !/^\d{8}$/.test(code)}>{copy.confirm}</button>
      </form>}
      <button className="tapora-btn-secondary text-xs" type="button" disabled={busy} onClick={() => void update('cancel')}>
        {copy.cancel}
      </button>
    </>}
  </div>;
}
