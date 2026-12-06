import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  telegramLocales, telegramPreferenceKeys, telegramProvider, type TelegramConnection,
  type TelegramLocale, type TelegramPreferences,
} from '@tapora/shared';
import { useI18n } from '@tapora/shared/i18n';
import { Notice, Shell, TaporaMark, errorText, mutate, request, useResource, useSupabaseAuth } from '@tapora/shared/ui';

const copies = {
  uz: {
    title: 'Telegram orqali kirish', join: 'Kirish yoki ro‘yxatdan o‘tish',
    intro: 'Tasdiqlash kodi Tapora botidan Telegram’ga keladi.',
    existing: 'Mavjud hisobga e-pochta bilan kirish', telegram: 'Telegram orqali davom etish',
    starting: 'Tasdiqlash tayyorlanmoqda…',
    steps: 'Botni oching va Start tugmasini bosing. Shu sahifaga qaytib, bot yuborgan olti xonali kodni kiriting.',
    code: 'Olti xonali Telegram kodi', open: 'Telegram botini ochish', submit: 'Kodni tasdiqlash',
    resend: 'Kodni qayta yuborish', sent: 'Yangi kod Telegram’ga yuborildi.',
    unavailable: 'Telegram tasdiqlashni yakunlab bo‘lmadi. Qaytadan boshlang.',
    return: 'Tapora’ga qaytish', connection: 'Telegram hisobi', connected: 'Telegram ulangan',
    disconnected: 'Telegram ulanmagan', link: 'Telegram’ni ulash', unlink: 'Telegram’ni uzish',
    protect: 'Hisobni ulash yoki uzish uchun tasdiqlangan e-pochtangiz va parolingiz bilan qayta kiring.',
    recovery: 'Telegram orqali ochilgan hisobni tiklash uchun o‘sha Telegram hisobingizga kirishni tiklang.',
    preferences: 'Bildirishnomalar', language: 'Bot tili', save: 'Saqlash', saved: 'Sozlamalar saqlandi.',
    receipt: 'Telegram chek havolasi', invalidReceipt: 'Chek havolasi eskirgan yoki bu hisobga tegishli emas. Botdan yangi havola oling.',
    recover: 'Parolni tiklash', newPassword: 'Yangi parol',
    labels: ['Yangi cheklar', 'Pul qaytarilishi', 'Kafolat muddati', 'To‘langan cashback', 'Yangiliklar', 'Aksiyalar', 'Sinov xabarlari'],
  },
  ru: {
    title: 'Войти через Telegram', join: 'Вход или регистрация',
    intro: 'Бот Tapora отправит код подтверждения в Telegram.',
    existing: 'Войти в существующий аккаунт по почте', telegram: 'Продолжить через Telegram',
    starting: 'Подготавливаем подтверждение…',
    steps: 'Откройте бота и нажмите Start. Вернитесь на эту страницу и введите полученный шестизначный код.',
    code: 'Шестизначный код Telegram', open: 'Открыть бота Telegram', submit: 'Подтвердить код',
    resend: 'Отправить новый код', sent: 'Новый код отправлен в Telegram.',
    unavailable: 'Не удалось завершить проверку Telegram. Начните заново.',
    return: 'Вернуться в Tapora', connection: 'Аккаунт Telegram', connected: 'Telegram подключён',
    disconnected: 'Telegram не подключён', link: 'Подключить Telegram', unlink: 'Отключить Telegram',
    protect: 'Для подключения или отключения войдите заново с подтверждённой почтой и паролем.',
    recovery: 'Для восстановления аккаунта Tapora верните доступ к тому же аккаунту Telegram.',
    preferences: 'Уведомления', language: 'Язык бота', save: 'Сохранить', saved: 'Настройки сохранены.',
    receipt: 'Ссылка на чек из Telegram', invalidReceipt: 'Ссылка истекла или принадлежит другому аккаунту. Получите новую ссылку у бота.',
    recover: 'Восстановление пароля', newPassword: 'Новый пароль',
    labels: ['Новые чеки', 'Возвраты', 'Окончание гарантии', 'Выплаченный кешбэк', 'Новости', 'Акции', 'Тестовые сообщения'],
  },
  en: {
    title: 'Sign in with Telegram', join: 'Sign in or register', intro: 'The Tapora bot will send your verification code in Telegram.',
    existing: 'Sign in to an existing email account', telegram: 'Continue with Telegram',
    starting: 'Preparing verification…',
    steps: 'Open the bot and tap Start. Return to this page and enter the six-digit code sent by the bot.',
    code: 'Six-digit Telegram code', open: 'Open Telegram bot', submit: 'Verify code',
    resend: 'Send a new code', sent: 'A new code was sent to Telegram.',
    unavailable: 'Telegram verification could not finish. Start again.',
    return: 'Back to Tapora', connection: 'Telegram account', connected: 'Telegram connected',
    disconnected: 'Telegram disconnected', link: 'Link Telegram', unlink: 'Disconnect Telegram',
    protect: 'Sign in again with your verified email and password to link or disconnect Telegram.',
    recovery: 'Restore access to the same Telegram account to recover a Telegram-only Tapora account.',
    preferences: 'Notifications', language: 'Bot language', save: 'Save', saved: 'Settings saved.',
    receipt: 'Telegram receipt link', invalidReceipt: 'The link expired or belongs to another account. Ask the bot for a fresh link.',
    recover: 'Reset password', newPassword: 'New password',
    labels: ['New receipts', 'Refunds', 'Warranty reminders', 'Settled cashback', 'Updates', 'Promotions', 'Test messages'],
  },
};
const useCopy = () => copies[useI18n().lang];
const continuationKey = 'tapora-telegram-continuation';
const destination = /^(?:\/|\/claim|\/pair|\/telegram\/receipt|\/receipt\/[a-f0-9-]{36}|\/handoff\/[a-f0-9-]{36}\/save)$/i;
const validSecret = /^[A-Za-z0-9_-]{43,350}$/;
type Continuation = { path: string; fragment: string; expiresAt: number; profile: boolean };

function continuationPath() {
  const raw = sessionStorage.getItem(continuationKey);
  sessionStorage.removeItem(continuationKey);
  if (!raw) return '/';
  try {
    const item = JSON.parse(raw) as Continuation;
    if (item.expiresAt <= Date.now() || !destination.test(item.path)) return '/';
    if (item.path === '/' && item.profile) return '/#profile';
    return item.path + (validSecret.test(item.fragment) ? `#t=${item.fragment}` : '');
  } catch {
    return '/';
  }
}

async function startTelegram(client: SupabaseClient, fragment = '', linking = false) {
  const flow = {
    provider: telegramProvider,
    options: {
      redirectTo: `${window.location.origin}/telegram/callback`,
      skipBrowserRedirect: true,
      ...(linking && { queryParams: { tapora_link: '1' } }),
    },
  };
  const result = linking ? await client.auth.linkIdentity(flow) : await client.auth.signInWithOAuth(flow);
  if (result.error || !result.data.url) throw result.error ?? new Error('Telegram sign-in is unavailable.');
  const continuation: Continuation = {
    path: window.location.pathname, fragment, expiresAt: Date.now() + 20 * 60_000, profile: linking,
  };
  sessionStorage.setItem(continuationKey, JSON.stringify(continuation));
  window.location.assign(result.data.url);
}

function TelegramCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="tapora-surface w-full max-w-md overflow-hidden rounded-[2rem] shadow-2xl">
      <div className="bg-gradient-to-br from-[#065F46] to-[#071B16] px-6 py-5 text-[#F7F5EF]">
        <div className="flex items-center gap-2.5">
          <TaporaMark size={28} />
          <span className="text-xs font-extrabold tracking-[0.2em]">TAPORA</span>
        </div>
        <h1 className="mt-3 text-xl font-bold tracking-tight">{title}</h1>
      </div>
      <div className="space-y-4 p-6 sm:p-7">{children}</div>
    </div>
  );
}

export function TelegramSignIn({ client, emailCard, fragment }: {
  client: SupabaseClient; emailCard: ReactNode; fragment: string;
}) {
  const copy = useCopy();
  const [email, setEmail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');

  async function begin() {
    setBusy(true);
    setFailure('');
    try {
      await startTelegram(client, fragment);
    } catch {
      setFailure(copy.unavailable);
      setBusy(false);
    }
  }
  if (email) {
    return <div className="w-full max-w-md space-y-3">{emailCard}
      <button type="button" className="tapora-btn-secondary w-full" onClick={() => setEmail(false)}>{copy.telegram}</button>
    </div>;
  }
  return <TelegramCard title={copy.title}>
    <p className="text-sm text-[var(--text-secondary)]">{copy.intro}</p>
    {failure && <Notice error>{failure}</Notice>}
    <button className="tapora-btn-primary w-full" disabled={busy} type="button" onClick={() => void begin()}>{copy.join}</button>
    <button className="tapora-btn-secondary w-full text-xs" type="button" onClick={() => setEmail(true)}>{copy.existing}</button>
  </TelegramCard>;
}

type Challenge = { browserToken: string; botUrl: string };
const post = <T,>(path: string, body: unknown, token?: string) => request<T>(path, token, { method: 'POST', body: JSON.stringify(body) });

function readChallenge(key: string) {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    if (typeof value === 'object' && value && 'browserToken' in value && 'botUrl' in value &&
        typeof value.browserToken === 'string' && typeof value.botUrl === 'string' &&
        /^[\w-]{43}$/.test(value.browserToken) && /^https:\/\/t\.me\/[A-Za-z0-9_]+\?start=auth_[A-Za-z0-9_-]{43}$/.test(value.botUrl)) {
      return { browserToken: value.browserToken, botUrl: value.botUrl };
    }
  } catch { /* The next request starts a fresh challenge. */ }
  return null;
}

export function TelegramAuthorizePage() {
  const copy = useCopy();
  const { session, error: authError } = useSupabaseAuth('Receipts');
  const query = new URLSearchParams(window.location.search);
  const state = query.get('state');
  const key = `tapora-telegram-challenge:${state ?? ''}`;
  const link = query.get('tapora_link') === '1';
  const [challenge, setChallenge] = useState(() => readChallenge(key));
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [status, setStatus] = useState('');
  const started = useRef(false);

  useEffect(() => {
    if (started.current || challenge || (link && session === undefined)) return;
    started.current = true;
    const params = new URLSearchParams(window.location.search);
    void post<Challenge>('/telegram/auth/challenges', {
      state, pkce: params.get('code_challenge'), method: params.get('code_challenge_method'),
      clientId: params.get('client_id'), responseType: params.get('response_type'),
      redirectUri: params.get('redirect_uri'), link,
    }, link ? session?.access_token : undefined).then((value) => {
      sessionStorage.setItem(key, JSON.stringify(value));
      setChallenge(value);
    }).catch((error: unknown) => setFailure(errorText(error)));
  }, [challenge, key, link, session, state]);

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!challenge || busy || !/^\d{6}$/.test(otp)) return;
    setStatus('');
    setFailure('');
    setBusy(true);
    try {
      const reply = await post<{ redirectUrl: string }>('/telegram/auth/verify', { otp, browserToken: challenge.browserToken });
      sessionStorage.removeItem(key);
      window.location.replace(reply.redirectUrl);
    } catch (error) {
      setFailure(errorText(error));
      setBusy(false);
    }
  }

  async function resend() {
    if (!challenge || busy) return;
    setBusy(true);
    setFailure('');
    setStatus('');
    try {
      await post<void>('/telegram/auth/resend', { browserToken: challenge.browserToken });
      setOtp('');
      setStatus(copy.sent);
    } catch (error) {
      setFailure(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return <Shell section="Receipts">
    <div className="mx-auto flex w-full max-w-md justify-center">
      <TelegramCard title={copy.title}>
        {challenge ? <>
          <p className="text-sm text-[var(--text-secondary)]">{copy.steps}</p>
          <a href={challenge.botUrl} target="_blank" rel="noopener noreferrer" className="tapora-btn-secondary w-full">{copy.open}</a>
          <form className="space-y-3" onSubmit={(event) => void verify(event)}>
            <label className="block space-y-1 text-sm font-medium">
              <span>{copy.code}</span>
              <input
                className="tapora-input text-center font-mono tracking-[0.3em]" inputMode="numeric" autoComplete="one-time-code"
                maxLength={6} value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, ''))} required
              />
            </label>
            <button className="tapora-btn-primary w-full" type="submit" disabled={busy || otp.length !== 6}>{copy.submit}</button>
          </form>
          <button className="tapora-btn-secondary w-full" type="button" disabled={busy} onClick={() => void resend()}>{copy.resend}</button>
        </> : !failure && !authError && <Notice>{copy.starting}</Notice>}
        {(failure || authError) && <Notice error>{failure || authError}</Notice>}
        {status && <Notice>{status}</Notice>}
        <a className="tapora-btn-secondary w-full" href="/">{copy.return}</a>
      </TelegramCard>
    </div>
  </Shell>;
}

export function TelegramCallbackPage({ code, recovery }: { code: string | null; recovery: boolean }) {
  const copy = useCopy();
  const { client, error } = useSupabaseAuth('Receipts');
  const exchanged = useRef(false);
  const [failure, setFailure] = useState(false);
  const [canReset, setCanReset] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!client || !code || exchanged.current) return;
    exchanged.current = true;
    void client.auth.exchangeCodeForSession(code).then(async (result) => {
      if (result.error || !result.data.session) throw new Error();
      if (recovery) {
        if (!('redirectType' in result.data) || result.data.redirectType !== 'recovery') throw new Error();
        setCanReset(true);
      } else {
        await request('/me', result.data.session.access_token);
        window.location.replace(continuationPath());
      }
    }).catch(() => setFailure(true));
  }, [client, code, recovery]);

  async function reset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || busy || !canReset) return;
    setBusy(true);
    setFailure(false);
    try {
      const outcome = await client.auth.updateUser({ password });
      if (outcome.error) throw outcome.error;
      await client.auth.signOut({ scope: 'local' });
      window.location.replace('/');
    } catch {
      setFailure(true);
      setBusy(false);
    }
  }

  return <Shell section="Receipts">
    <div className="mx-auto flex w-full max-w-md justify-center">
      <TelegramCard title={recovery ? copy.recover : copy.title}>
        {canReset && <form className="space-y-3" onSubmit={(event) => void reset(event)}>
          <label className="block space-y-1 text-sm font-medium">
            <span>{copy.newPassword}</span>
            <input className="tapora-input" type="password" autoComplete="new-password" minLength={8} maxLength={128}
              value={password} onChange={(event) => setPassword(event.target.value)} required />
          </label>
          <button className="tapora-btn-primary w-full" type="submit" disabled={busy}>{copy.save}</button>
        </form>}
        {error || failure || !code ? <Notice error>{copy.unavailable}</Notice> : !canReset && <Notice>{copy.starting}</Notice>}
        <a className="tapora-btn-secondary w-full" href="/">{copy.return}</a>
      </TelegramCard>
    </div>
  </Shell>;
}

export function TelegramReceiptLanding({ accessToken, fragment }: { accessToken: string; fragment: string }) {
  const copy = useCopy();
  const [failed, setFailed] = useState(!fragment);
  useEffect(() => {
    if (!fragment) return;
    let active = true;
    void post<{ receiptId: string }>('/customer/telegram/receipt-links', { token: fragment }, accessToken)
      .then(({ receiptId }) => { if (active) window.location.replace(`/receipt/${receiptId}`); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [accessToken, fragment]);

  return <div className="mx-auto max-w-md">
    <TelegramCard title={copy.receipt}>
      <Notice error={failed}>{failed ? copy.invalidReceipt : copy.starting}</Notice>
      <a className="tapora-btn-secondary w-full" href="/">{copy.return}</a>
    </TelegramCard>
  </div>;
}

export function TelegramSettings({ client, accessToken, email }: { client: SupabaseClient; accessToken: string; email?: string }) {
  const copy = useCopy();
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [signal, setSignal] = useState('');
  const [failure, setFailure] = useState('');
  const { data, error } = useResource<TelegramConnection>('/customer/telegram', accessToken, revision);

  async function change(action: () => Promise<unknown>, success?: string) {
    setBusy(true);
    setFailure('');
    setSignal('');
    try {
      await action();
      if (success) {
        setSignal(success);
        setRevision((value) => value + 1);
      }
    } catch (error) {
      setFailure(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return <section aria-label={copy.connection} className="space-y-3 rounded-2xl border border-[var(--border-color)] p-4 text-sm">
    <h3 className="text-base font-bold">{copy.connection}</h3>
    {data && <p className="text-[var(--text-secondary)]">{data.connected ? copy.connected : copy.disconnected}</p>}
    {(error || failure) && <Notice error>{error || failure}</Notice>}
    {signal && <Notice>{signal}</Notice>}
    {data?.preferences && <PreferenceForm
      key={revision} original={data.preferences} busy={busy}
      onSave={(prefs) => void change(() => mutate('/customer/telegram/preferences', accessToken, 'PUT', prefs), copy.saved)}
    />}
    <div className="flex flex-wrap items-center gap-2">
      {data?.canLink && <button className="tapora-btn-secondary" disabled={busy} type="button"
        onClick={() => void change(() => startTelegram(client, '', true))}>{copy.link}</button>}
      {data?.canDisconnect && <button className="tapora-btn-secondary" disabled={busy} type="button"
        onClick={() => void change(() => mutate('/customer/telegram', accessToken, 'DELETE'), copy.disconnected)}>{copy.unlink}</button>}
    </div>
    {data && (email ? !data.canLink && !data.canDisconnect : data.connected) &&
      <p className="text-xs text-[var(--text-muted)]">{email ? copy.protect : copy.recovery}</p>}
  </section>;
}

function PreferenceForm({ original, busy, onSave }: {
  original: TelegramPreferences; busy: boolean; onSave: (value: TelegramPreferences) => void;
}) {
  const copy = useCopy();
  const [value, setValue] = useState(original);
  return <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); onSave(value); }}>
    <label className="block space-y-1 text-xs">
      <span>{copy.language}</span>
      <select className="tapora-input" value={value.locale} onChange={(event) =>
        setValue({ ...value, locale: event.target.value as TelegramLocale })}>
        {telegramLocales.map((language) => <option key={language} value={language}>
          {{ uz: 'Oʻzbekcha', ru: 'Русский', en: 'English' }[language]}
        </option>)}
      </select>
    </label>
    <fieldset className="space-y-1">
      <legend className="text-xs font-bold">{copy.preferences}</legend>
      {telegramPreferenceKeys.map((key, index) => <label className="flex min-h-9 items-center gap-2 text-xs" key={key}>
        <input type="checkbox" checked={value[key]} onChange={(event) => setValue({ ...value, [key]: event.target.checked })} />
        {copy.labels[index]}
      </label>)}
    </fieldset>
    <button className="tapora-btn-primary" disabled={busy} type="submit">{copy.save}</button>
  </form>;
}
