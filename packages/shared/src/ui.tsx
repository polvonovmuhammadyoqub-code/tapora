import type { Session, SupabaseClient } from '@supabase/supabase-js';
import {
  createContext, useContext, useEffect, useState, type FormEvent, type ReactNode,
} from 'react';
import type { PublicConfig } from './index.js';
import {
  LANG_LABELS, LanguageProvider, type Lang, formatDateLocale, formatMoneyLocale, useI18n,
} from './i18n.js';
import {
  CheckIcon, CopyIcon, LogOutIcon, MoonIcon, ShieldIcon, SparklesIcon, SunIcon, WifiOffIcon,
} from './icons.js';

export class RequestError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string) {
    super(message);
  }
}

export async function request<T>(path: string, token?: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (options.body) headers.set('Content-Type', 'application/json');
  const timeout = AbortSignal.timeout(15_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  const response = await fetch(`/api/v1${path}`, { ...options, headers, signal, cache: 'no-store' });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new RequestError(
      response.status,
      body?.error?.message ?? 'TAPORA could not complete the request.',
      body?.error?.code,
    );
  }
  return response.json() as Promise<T>;
}

export async function mutate<T>(
  path: string,
  token: string,
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  body?: unknown,
  idempotencyKey = crypto.randomUUID(),
): Promise<T> {
  return request<T>(path, token, {
    method,
    headers: { 'Idempotency-Key': idempotencyKey },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
}

export async function downloadAuthenticatedFile(path: string, token: string, filename: string) {
  const response = await fetch(`/api/v1${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new RequestError(
      response.status,
      body?.error?.message ?? 'File download failed.',
      body?.error?.code,
    );
  }
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
}

export function todayTashkentDate(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tashkent',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const find = (type: string) => parts.find((p) => p.type === type)?.value ?? '01';
  return `${find('year')}-${find('month')}-${find('day')}`;
}

export function addDaysYmd(ymd: string, deltaDays: number): string {
  const dt = new Date(`${ymd}T00:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

export const errorText = (error: unknown) =>
  error instanceof Error && !(error instanceof TypeError) && error.name !== 'TimeoutError'
    ? error.message
    : 'Connection unavailable. Please try again.';

export const formatMoney = (tiyin: number) => formatMoneyLocale(tiyin, 'uz');
export const formatDate = (text: string) => formatDateLocale(text, 'uz');

/* Theme Context */
export type ThemeMode = 'light' | 'dark' | 'system';

interface ThemeContextValue {
  mode: ThemeMode;
  resolved: 'light' | 'dark';
  setMode: (mode: ThemeMode) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  mode: 'light',
  resolved: 'light',
  setMode: () => {},
});

function readInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem('tapora-theme');
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
  } catch {
    // ignore storage errors
  }
  return 'light';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<ThemeMode>(readInitialTheme);
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches,
  );

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const resolved: 'light' | 'dark' = mode === 'system' ? (systemDark ? 'dark' : 'light') : mode;

  useEffect(() => {
    document.documentElement.dataset.theme = resolved;
    try {
      localStorage.setItem('tapora-theme', mode);
    } catch {
      // ignore storage errors
    }
  }, [mode, resolved]);

  return <ThemeContext.Provider value={{ mode, resolved, setMode }}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}

export function useOnlineStatus() {
  const [online, setOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

export function LanguageSwitch() {
  const { lang, setLang } = useI18n();
  return (
    <div
      className="inline-flex items-center rounded-full border border-[var(--border-color)] bg-[var(--bg-subtle)] p-0.5"
      role="group"
      aria-label="Language"
    >
      {(['uz', 'ru', 'en'] as Lang[]).map((code) => (
        <button
          key={code}
          type="button"
          onClick={() => setLang(code)}
          className={`rounded-full px-2.5 py-1 text-[11px] font-bold tracking-wide transition-all ${
            lang === code
              ? 'bg-[var(--bg-surface)] text-[var(--emerald)] shadow-xs'
              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
          }`}
        >
          {LANG_LABELS[code]}
        </button>
      ))}
    </div>
  );
}

export function ThemeToggle() {
  const { resolved, setMode } = useTheme();
  const { t } = useI18n();
  const next: ThemeMode = resolved === 'dark' ? 'light' : 'dark';
  return (
    <button
      type="button"
      onClick={() => setMode(next)}
      title={resolved === 'dark' ? t.themeLight : t.themeDark}
      aria-label={resolved === 'dark' ? t.themeLight : t.themeDark}
      className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-color)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] transition hover:border-[var(--emerald)] hover:text-[var(--emerald)]"
    >
      {resolved === 'dark' ? <SunIcon size={15} /> : <MoonIcon size={15} />}
    </button>
  );
}

export function TaporaMark({ size = 32 }: { size?: number }) {
  return (
    <span
      className="inline-grid shrink-0 place-items-center rounded-xl bg-[var(--emerald)] p-1.5 shadow-sm"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" className="h-full w-full" fill="none">
        <rect x="4" y="4" width="16" height="3" rx="1.5" fill="#C9F27B" />
        <rect x="4" y="10.5" width="16" height="3" rx="1.5" fill="#FFFFFF" />
        <rect x="4" y="17" width="10" height="3" rx="1.5" fill="#C9F27B" />
      </svg>
    </span>
  );
}

const WORKSPACE_LINKS = [
  { id: 'Receipts', key: 'receipts' as const, href: '/' },
  { id: 'Cashier', key: 'cashier' as const, href: '/cashier/' },
  { id: 'Merchant', key: 'merchant' as const, href: '/merchant/' },
  { id: 'Admin', key: 'admin' as const, href: '/admin/' },
  { id: 'Agent', key: 'agent' as const, href: '/agent/' },
];

export function Shell({
  section,
  children,
  signOut,
  headerExtra,
  wide = false,
}: {
  section: string;
  children: ReactNode;
  signOut?: () => void;
  headerExtra?: ReactNode;
  wide?: boolean;
}) {
  const { t } = useI18n();
  const online = useOnlineStatus();
  const containerClass = wide ? 'max-w-7xl' : 'max-w-6xl';

  return (
    <div className="tapora-shell">
      <header className="tapora-topbar no-print">
        <div className={`mx-auto flex ${containerClass} items-center justify-between gap-3 px-4 py-3 sm:px-8`}>
          <div className="flex items-center gap-4">
            <a className="inline-flex items-center gap-2.5 text-sm font-extrabold tracking-[0.2em] text-[var(--text-primary)]" href="/">
              <TaporaMark size={32} />
              <span>TAPORA</span>
            </a>
            <nav className="hidden items-center gap-1 lg:flex" aria-label="Workspaces">
              {WORKSPACE_LINKS.map((item) => {
                const active = item.id === section;
                return (
                  <a
                    key={item.href}
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                      active
                        ? 'bg-[var(--bg-emerald-soft)] text-[var(--emerald)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {t.workspaces[item.key]}
                  </a>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold sm:inline-flex ${
                online
                  ? 'border-[var(--border-color)] bg-[var(--bg-subtle)] text-[var(--emerald)]'
                  : 'border-amber-500/40 bg-[var(--bg-warn-soft)] text-amber-700 dark:text-amber-300'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${online ? 'bg-[var(--emerald)]' : 'bg-amber-500'}`} />
              {online ? t.onlineBadge : t.offlineBadge}
            </span>
            {headerExtra}
            <LanguageSwitch />
            <ThemeToggle />
            {signOut && (
              <button
                type="button"
                onClick={signOut}
                aria-label={t.signOut}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-secondary)] transition hover:border-[var(--emerald)] hover:text-[var(--text-primary)]"
              >
                <LogOutIcon size={14} />
                <span className="hidden sm:inline">{t.signOut}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {!online && (
        <div className="no-print border-b border-amber-500/30 bg-[var(--bg-warn-soft)] px-4 py-2 text-center text-xs font-medium text-amber-800 dark:text-amber-200">
          <span className="inline-flex items-center gap-2">
            <WifiOffIcon size={14} />
            {t.offlineBanner}
          </span>
        </div>
      )}

      <main className={`mx-auto w-full ${containerClass} flex-1 px-4 pt-6 pb-20 sm:px-8 sm:pt-8`}>
        {children}
      </main>

      <footer className="no-print border-t border-[var(--border-color)] bg-[var(--bg-surface)]/60">
        <div className={`mx-auto flex ${containerClass} flex-wrap items-center justify-between gap-4 px-4 py-5 text-xs text-[var(--text-muted)] sm:px-8`}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-[var(--text-secondary)]">TAPORA</span>
            <span>·</span>
            <span>{t.brandTagline}</span>
            <span>·</span>
            <NonFiscal />
          </div>
          <nav className="flex flex-wrap gap-x-4 gap-y-2" aria-label="Footer workspaces">
            {WORKSPACE_LINKS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                aria-current={item.id === section ? 'page' : undefined}
                className={`font-medium transition hover:text-[var(--emerald)] ${
                  item.id === section ? 'text-[var(--emerald)] underline underline-offset-4' : ''
                }`}
              >
                {t.workspaces[item.key]}
              </a>
            ))}
          </nav>
        </div>
      </footer>
    </div>
  );
}

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      <LanguageProvider>{children}</LanguageProvider>
    </ThemeProvider>
  );
}

export function PageTitle({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 sm:mb-8">
      <div className="max-w-2xl">
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-3xl">{title}</h1>
        <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">{description}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Notice({
  children,
  error = false,
  action,
}: {
  children: ReactNode;
  error?: boolean;
  action?: ReactNode;
}) {
  return (
    <div
      role={error ? 'alert' : 'status'}
      className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm ${
        error
          ? 'border-red-500/25 bg-[var(--bg-error-soft)] text-red-700 dark:text-red-300'
          : 'border-[var(--emerald)]/20 bg-[var(--bg-emerald-soft)] text-[var(--emerald)]'
      }`}
    >
      <span className="font-medium">{children}</span>
      {action}
    </div>
  );
}

export function NonFiscal({ compact = false }: { compact?: boolean }) {
  const { t } = useI18n();
  return (
    <span className="receipt-tag" title={t.nonFiscalHint}>
      <ShieldIcon size={12} />
      {compact ? t.nonFiscal.split(' ')[0] : t.nonFiscal}
    </span>
  );
}

export function SimulatedBadge({ label }: { label?: string }) {
  const { t } = useI18n();
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-warn-soft)] px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:text-amber-300">
      <SparklesIcon size={11} />
      {label ?? t.simulatedBadge}
    </span>
  );
}

export function ApiPendingBanner({
  title,
  detail,
  endpoint,
  local = false,
}: {
  title: string;
  detail: string;
  endpoint?: string;
  local?: boolean;
}) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)]/70 p-4 text-sm">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-warn-soft)] px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:text-amber-300">
            <SparklesIcon size={11} />
            {local ? t.localPreview : t.apiPending}
          </span>
          <strong className="text-[var(--text-primary)]">{title}</strong>
        </div>
        <p className="text-xs leading-relaxed text-[var(--text-secondary)]">{detail}</p>
      </div>
      {endpoint && (
        <code className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-1 font-mono text-[11px] text-[var(--text-secondary)]">
          {endpoint}
        </code>
      )}
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon,
  accent = false,
}: {
  label: string;
  value: string;
  hint?: string;
  icon?: ReactNode;
  accent?: boolean;
}) {
  return (
    <div
      className={`rounded-2xl border p-4 sm:p-5 transition hover:-translate-y-0.5 ${
        accent
          ? 'border-[var(--emerald)]/30 bg-gradient-to-br from-[#0e6b4b] to-[#083828] text-white shadow-md'
          : 'tapora-surface'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className={`text-xs font-semibold ${accent ? 'text-emerald-100/85' : 'text-[var(--text-muted)]'}`}>
          {label}
        </span>
        {icon && (
          <span
            className={`inline-flex h-8 w-8 items-center justify-center rounded-xl ${
              accent ? 'bg-white/15 text-[#c9f27b]' : 'bg-[var(--bg-emerald-soft)] text-[var(--emerald)]'
            }`}
          >
            {icon}
          </span>
        )}
      </div>
      <div className="tabular-nums mt-3 text-xl font-bold tracking-tight sm:text-2xl">{value}</div>
      {hint && (
        <p className={`mt-1 text-xs ${accent ? 'text-emerald-100/80' : 'text-[var(--text-muted)]'}`}>{hint}</p>
      )}
    </div>
  );
}

export function SkeletonList({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="tapora-surface flex items-center justify-between gap-4 rounded-2xl p-4">
          <div className="flex-1 space-y-2">
            <div className="tapora-skeleton h-4 w-44" />
            <div className="tapora-skeleton h-3 w-32" />
          </div>
          <div className="tapora-skeleton h-6 w-24" />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="tapora-surface flex flex-col items-center justify-center rounded-3xl px-6 py-12 text-center">
      <div className="mb-4 inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--bg-emerald-soft)] text-[var(--emerald)]">
        {icon}
      </div>
      <h3 className="text-lg font-bold text-[var(--text-primary)]">{title}</h3>
      <p className="mt-1.5 max-w-sm text-sm text-[var(--text-secondary)]">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function CopyButton({ value, label }: { value: string; label?: string }) {
  const { t } = useI18n();
  const [done, setDone] = useState(false);

  async function onCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setDone(true);
      setTimeout(() => setDone(false), 1800);
    } catch {
      // clipboard blocked
    }
  }

  return (
    <button type="button" onClick={() => void onCopy()} className="tapora-btn-secondary text-xs">
      {done ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
      <span>{done ? t.copied : (label ?? t.copy)}</span>
    </button>
  );
}

export function useResource<T>(path: string | null, token: string, revision = 0): { data?: T; error?: string } {
  const [state, setState] = useState<{ key: string; data?: T; error?: string }>();
  const key = path ? JSON.stringify([path, token, revision]) : '';
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    request<T>(path, token, { signal: controller.signal }).then(
      (data) => { if (!controller.signal.aborted) setState({ key, data }); },
      (error) => { if (!controller.signal.aborted) setState({ key, error: errorText(error) }); },
    );
    return () => controller.abort();
  }, [key, path, token]);
  return state?.key === key ? state : {};
}

export function SignInCard({
  client,
  subtitle,
  hintEmail,
}: {
  client: SupabaseClient;
  subtitle?: string;
  hintEmail?: string;
}) {
  const { t } = useI18n();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const reply = await client.auth.signInWithPassword({
        email: String(fields.get('email')).trim(),
        password: String(fields.get('password')),
      });
      if (reply.error) setError(t.signInError);
    } catch {
      setError(t.signInUnavailable);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="tapora-surface w-full max-w-md space-y-4 rounded-3xl p-6 sm:p-8" onSubmit={(event) => void signIn(event)}>
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <TaporaMark size={26} />
          <h2 className="text-xl font-bold tracking-tight">{t.signIn}</h2>
        </div>
        {subtitle && <p className="text-sm text-[var(--text-secondary)]">{subtitle}</p>}
      </div>

      <label className="block space-y-1.5 text-xs font-semibold text-[var(--text-secondary)]">
        <span>{t.email}</span>
        <input
          className="tapora-input"
          name="email"
          type="email"
          autoComplete="username"
          placeholder={hintEmail ?? 'account@tapora.test'}
          required
        />
      </label>

      <label className="block space-y-1.5 text-xs font-semibold text-[var(--text-secondary)]">
        <span>{t.password}</span>
        <input
          className="tapora-input"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </label>

      {error && <Notice error>{error}</Notice>}

      <button className="tapora-btn-primary w-full" disabled={busy}>
        {busy ? t.signingIn : t.signIn}
      </button>
    </form>
  );
}

export function useSupabaseAuth(section: string) {
  const [client, setClient] = useState<SupabaseClient>();
  const [session, setSession] = useState<Session | null>();
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    let unsubscribe: (() => void) | undefined;
    Promise.all([
      request<PublicConfig>('/config', undefined, { signal: controller.signal }),
      import('@supabase/supabase-js'),
    ]).then(([config, { createClient }]) => {
      if (controller.signal.aborted) return;
      const instance = createClient(config.supabaseUrl, config.supabasePublishableKey, {
        auth: { storageKey: `tapora-${section.toLowerCase()}`, detectSessionInUrl: false },
      });
      setClient(instance);
      const listener = instance.auth.onAuthStateChange((_event, next) => setSession(next));
      unsubscribe = () => {
        listener.data.subscription.unsubscribe();
        void instance.auth.stopAutoRefresh();
      };
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(errorText(failure));
    });
    return () => { controller.abort(); unsubscribe?.(); };
  }, [section]);

  async function signOut() {
    const reply = await client?.auth.signOut({ scope: 'local' });
    if (reply?.error) setError('Sign-out failed. Try again.');
    else setError('');
  }

  return { client, session, error, signOut };
}

function AuthWorkspaceInner({
  section,
  title,
  description,
  wide = false,
  hintEmail,
  unauthenticatedRender,
  children,
}: {
  section: string;
  title: string;
  description: string;
  wide?: boolean;
  hintEmail?: string;
  unauthenticatedRender?: (props: { client: SupabaseClient; signInCard: ReactNode }) => ReactNode;
  children: (session: Session) => ReactNode;
}) {
  const { t } = useI18n();
  const { client, session, error, signOut } = useSupabaseAuth(section);

  if (session === null && client && unauthenticatedRender) {
    return (
      <Shell section={section} wide={wide}>
        {unauthenticatedRender({
          client,
          signInCard: <SignInCard client={client} subtitle={description} hintEmail={hintEmail} />,
        })}
      </Shell>
    );
  }

  return (
    <Shell section={section} wide={wide} signOut={session ? () => void signOut() : undefined}>
      {!session && <PageTitle title={title} description={description} />}
      {error && <Notice error>{error}</Notice>}
      {session && <div key={session.user.id} className="animate-fade-up">{children(session)}</div>}
      {session === null && client && (
        <div className="flex justify-start">
          <SignInCard client={client} subtitle={description} hintEmail={hintEmail} />
        </div>
      )}
      {session === undefined && !error && (
        <div className="space-y-4">
          <Notice>{t.connecting}</Notice>
          <SkeletonList rows={3} />
        </div>
      )}
    </Shell>
  );
}

export function AuthWorkspace(props: {
  section: string;
  title: string;
  description: string;
  wide?: boolean;
  hintEmail?: string;
  unauthenticatedRender?: (props: { client: SupabaseClient; signInCard: ReactNode }) => ReactNode;
  children: (session: Session) => ReactNode;
}) {
  return (
    <AppProviders>
      <AuthWorkspaceInner {...props} />
    </AppProviders>
  );
}
