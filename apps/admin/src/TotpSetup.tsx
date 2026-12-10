import { useState, type FormEvent } from 'react';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import type { PublicConfig } from '@tapora/shared';
import { useI18n } from '@tapora/shared/i18n';
import { Notice } from '@tapora/shared/ui';

const copy = {
  en: {
    title: 'Set up an authenticator', start: 'Start authenticator setup',
    scan: 'Scan this private QR code with iPhone Passwords or Google Authenticator.',
    qr: 'Authenticator setup QR code', manual: 'Enter the setup key manually',
    code: 'Authenticator code', verify: 'Verify code', back: 'Back to admin sign-in',
    confirmed: 'Authenticator verified. This session has reached AAL2.',
    owner: 'If you need Super Admin access, give this user UUID to the authorized database owner for review.',
    email: 'Sign in with a verified email address to set up an authenticator.',
    startError: 'Could not start authenticator setup. Try again.',
    verifyError: 'Could not confirm the authenticator. Enter a fresh six-digit code and try again.',
    restart: 'Restart incomplete setup',
    restartSignIn: 'Sign out and sign in again to restart incomplete setup.',
    pending: 'Starting setup replaces any unfinished authenticator setup with a new QR code.',
  },
  uz: {
    title: 'Autentifikatorni sozlash', start: 'Sozlashni boshlash',
    scan: 'Bu maxfiy QR kodni iPhone Passwords yoki Google Authenticator orqali skanerlang.',
    qr: 'Autentifikatorni sozlash QR kodi', manual: 'Sozlash kalitini qo‘lda kiriting',
    code: 'Autentifikator kodi', verify: 'Kodni tasdiqlash', back: 'Admin kirish sahifasiga qaytish',
    confirmed: 'Autentifikator tasdiqlandi. Joriy seans AAL2 darajasida.',
    owner: 'Super Admin ruxsati kerak bo‘lsa, ushbu UUID’ni vakolatli ma’lumotlar bazasi egasiga bering.',
    email: 'Autentifikatorni sozlash uchun tasdiqlangan email bilan kiring.',
    startError: 'Sozlashni boshlab bo‘lmadi. Qayta urinib ko‘ring.',
    verifyError: 'Autentifikator tasdiqlanmadi. Yangi olti xonali kodni kiriting va qayta urinib ko‘ring.',
    restart: 'Tugallanmagan sozlashni qayta boshlash',
    restartSignIn: 'Sozlashni qayta boshlash uchun hisobdan chiqib, qayta kiring.',
    pending: 'Sozlashni boshlaganda tugallanmagan sozlash o‘rniga yangi QR kod yaratiladi.',
  },
  ru: {
    title: 'Настройка аутентификатора', start: 'Начать настройку',
    scan: 'Отсканируйте этот приватный QR-код через «Пароли» на iPhone или Google Authenticator.',
    qr: 'QR-код настройки аутентификатора', manual: 'Ввести ключ настройки вручную',
    code: 'Код аутентификатора', verify: 'Подтвердить код', back: 'Вернуться ко входу в админ-панель',
    confirmed: 'Аутентификатор подтверждён. Текущий сеанс достиг уровня AAL2.',
    owner: 'Для получения доступа суперадминистратора передайте этот UUID уполномоченному владельцу базы данных.',
    email: 'Для настройки аутентификатора войдите с подтверждённым адресом электронной почты.',
    startError: 'Не удалось начать настройку. Попробуйте ещё раз.',
    verifyError: 'Не удалось подтвердить аутентификатор. Введите новый шестизначный код.',
    restart: 'Начать незавершённую настройку заново',
    restartSignIn: 'Выйдите из аккаунта и войдите снова, чтобы начать настройку заново.',
    pending: 'При запуске настройки незавершённая настройка будет заменена новым QR-кодом.',
  },
} as const;

export function TotpSetup({ client, session, config }: {
  client: SupabaseClient;
  session: Session;
  config: PublicConfig;
}) {
  const { lang } = useI18n();
  const text = copy[lang];
  const [factorId, setFactorId] = useState('');
  const [enrollment, setEnrollment] = useState<{ qr: string; secret: string }>();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState('');

  async function start() {
    if (busy) return;
    setBusy(true);
    setError('');
    setCode('');
    setFactorId('');
    setEnrollment(undefined);
    try {
      const token = session.access_token;
      const user = await client.auth.getUser(token);
      if (user.error) throw user.error;
      if (user.data.user?.id !== session.user.id || !user.data.user.email_confirmed_at) {
        setError(text.email);
        return;
      }
      const factors = user.data.user.factors ?? [];
      const existing = factors.find((factor) => factor.factor_type === 'totp' && factor.status === 'verified');
      if (existing) {
        setFactorId(existing.id);
        const assurance = await client.auth.mfa.getAuthenticatorAssuranceLevel(token);
        if (!assurance.error && assurance.data.currentLevel === 'aal2') setConfirmed(true);
        return;
      }
      const incomplete = factors.filter((factor) => factor.factor_type === 'totp' && factor.status === 'unverified');
      if (incomplete.length) {
        const assurance = await client.auth.mfa.getAuthenticatorAssuranceLevel(token);
        if (assurance.error) throw assurance.error;
        if (assurance.data.currentLevel !== 'aal1') {
          setError(text.restartSignIn);
          return;
        }
        // Pin deletion to this AAL1 token. Supabase rejects deletion if a factor became verified in another tab.
        for (const factor of incomplete) {
          const url = new URL('/auth/v1/factors/' + encodeURIComponent(factor.id), config.supabaseUrl);
          const reply = await fetch(url, {
            method: 'DELETE',
            headers: { apikey: config.supabasePublishableKey, Authorization: 'Bearer ' + token },
            cache: 'no-store',
            redirect: 'error',
          });
          if (!reply.ok && reply.status !== 404) throw new Error('Could not discard incomplete TOTP factor');
        }
      }
      const created = await client.auth.mfa.enroll({ factorType: 'totp', issuer: 'Tapora' });
      if (created.error) throw created.error;
      const prefix = 'data:image/svg+xml;utf-8,';
      const { qr_code: qr, secret } = created.data.totp;
      if (!qr.startsWith(prefix)) throw new Error('Unexpected authenticator QR format');
      setEnrollment({ qr: 'data:image/svg+xml,' + encodeURIComponent(qr.slice(prefix.length)), secret });
      setFactorId(created.data.id);
    } catch {
      setError(text.startError);
    } finally {
      setBusy(false);
    }
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !factorId || !/^\d{6}$/.test(code)) return;
    setBusy(true);
    setError('');
    try {
      const result = await client.auth.mfa.challengeAndVerify({ factorId, code });
      if (result.error) throw result.error;
      setEnrollment(undefined);
      const [factors, assurance] = await Promise.all([
        client.auth.mfa.listFactors(),
        client.auth.mfa.getAuthenticatorAssuranceLevel(result.data.access_token),
      ]);
      if (factors.error || assurance.error || assurance.data.currentLevel !== 'aal2' ||
        !factors.data.totp.some((factor) => factor.id === factorId && factor.status === 'verified')) {
        throw new Error('Authenticator verification could not be confirmed');
      }
      setConfirmed(true);
    } catch {
      setError(text.verifyError);
    } finally {
      setCode('');
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="totp-title" className="tapora-surface mx-auto max-w-md space-y-4 rounded-3xl p-6">
      <h2 id="totp-title" className="text-xl font-bold">{text.title}</h2>
      {confirmed ? (
        <div role="status" className="space-y-2">
          <p className="font-semibold">{text.confirmed}</p>
          <p className="text-sm text-[var(--text-secondary)]">{text.owner}</p>
          <code className="block break-all text-sm">{session.user.id}</code>
        </div>
      ) : factorId ? (
        <form className="space-y-4" onSubmit={(event) => void verify(event)}>
          {enrollment && (
            <div className="space-y-3">
              <p className="text-sm text-[var(--text-secondary)]">{text.scan}</p>
              <img src={enrollment.qr} alt={text.qr} width={224} height={224}
                className="h-56 w-56 max-w-full bg-white p-3" />
              <details className="text-sm">
                <summary className="cursor-pointer">{text.manual}</summary>
                <code className="block break-all pt-2">{enrollment.secret}</code>
              </details>
            </div>
          )}
          <label className="block space-y-1">
            <span>{text.code}</span>
            <input className="tapora-input font-mono" value={code} disabled={busy}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" />
          </label>
          <button className="tapora-btn-primary" disabled={busy || code.length !== 6}>{text.verify}</button>
          {enrollment && <button type="button" className="ml-3 min-h-11 text-sm underline"
            disabled={busy} onClick={() => void start()}>{text.restart}</button>}
        </form>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-[var(--text-secondary)]">{text.pending}</p>
          <button type="button" className="tapora-btn-primary" disabled={busy} onClick={() => void start()}>
            {text.start}
          </button>
        </div>
      )}
      {error && <Notice error>{error}</Notice>}
      <a className="block text-sm underline" href="/admin/">{text.back}</a>
    </section>
  );
}
