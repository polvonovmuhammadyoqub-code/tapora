import type { Session, SupabaseClient } from '@supabase/supabase-js';
import {
  createContext, useContext, useEffect, useId, useRef, useState, type FormEvent, type ReactNode,
} from 'react';
import type { PublicConfig } from './index.js';
import {
  LANG_LABELS, LanguageProvider, type Lang, formatDateLocale, formatMoneyLocale, useI18n,
} from './i18n.js';
import {
  ArrowLeftIcon, CheckCircleIcon, CheckIcon, CopyIcon, EyeIcon, EyeOffIcon, KeyIcon,
  LogOutIcon, MailIcon, MoonIcon, ShieldIcon, SparklesIcon, SunIcon, UserIcon, WifiOffIcon,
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
  if (response.status === 204) return undefined as T;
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

export function LanguageSwitch({ dark = false }: { dark?: boolean }) {
  const { lang, setLang } = useI18n();
  return (
    <div
      className={`inline-flex items-center rounded-full border p-0.5 ${
        dark
          ? 'border-white/15 bg-white/10 backdrop-blur-md'
          : 'border-[var(--border-color)] bg-[var(--bg-subtle)]'
      }`}
      role="group"
      aria-label="Language"
    >
      {(['uz', 'ru', 'en'] as Lang[]).map((code) => (
        <button
          key={code}
          type="button"
          onClick={() => setLang(code)}
          className={`inline-flex min-h-[38px] items-center justify-center rounded-full px-2.5 text-[11px] font-bold tracking-wide transition-all ${
            lang === code
              ? dark
                ? 'bg-[#10B981] text-[#071B16] shadow-xs'
                : 'bg-[var(--bg-surface)] text-[var(--emerald)] shadow-xs'
              : dark
                ? 'text-[#F7F5EF]/75 hover:text-[#F7F5EF]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
          }`}
        >
          {LANG_LABELS[code]}
        </button>
      ))}
    </div>
  );
}

export function ThemeToggle({ dark = false }: { dark?: boolean }) {
  const { resolved, setMode } = useTheme();
  const { t } = useI18n();
  const next: ThemeMode = resolved === 'dark' ? 'light' : 'dark';
  return (
    <button
      type="button"
      onClick={() => setMode(next)}
      title={resolved === 'dark' ? t.themeLight : t.themeDark}
      aria-label={resolved === 'dark' ? t.themeLight : t.themeDark}
      className={`inline-flex h-11 w-11 items-center justify-center rounded-full border transition ${
        dark
          ? 'border-white/15 bg-white/10 text-[#F7F5EF] backdrop-blur-md hover:border-[#34D399] hover:text-[#34D399]'
          : 'border-[var(--border-color)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:border-[var(--emerald-bright)] hover:text-[var(--emerald)]'
      }`}
    >
      {resolved === 'dark' ? <SunIcon size={16} /> : <MoonIcon size={16} />}
    </button>
  );
}

export function TaporaMark({ size = 34 }: { size?: number }) {
  return (
    <span
      className="inline-grid shrink-0 place-items-center"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 36 36" className="h-full w-full" fill="none">
        <defs>
          <linearGradient id="tapora-t-top" x1="4" y1="6" x2="32" y2="14" gradientUnits="userSpaceOnUse">
            <stop stopColor="#34D399" />
            <stop offset="1" stopColor="#10B981" />
          </linearGradient>
          <linearGradient id="tapora-t-stem" x1="18" y1="12" x2="12" y2="32" gradientUnits="userSpaceOnUse">
            <stop stopColor="#10B981" />
            <stop offset="1" stopColor="#065F46" />
          </linearGradient>
        </defs>
        <path
          d="M7 7.5C7 6.12 8.12 5 9.5 5H29.5C30.88 5 31.8 6.45 31.1 7.65L28.7 11.75C28.25 12.52 27.42 13 26.53 13H6.5C5.12 13 4.2 11.55 4.9 10.35L7 7.5Z"
          fill="url(#tapora-t-top)"
        />
        <path
          d="M15.8 14.5H23.2L18.4 29.8C18.08 30.82 17.13 31.5 16.06 31.5H11.6C10.12 31.5 9.08 30.04 9.56 28.64L14.2 15.6C14.45 14.94 15.09 14.5 15.8 14.5Z"
          fill="url(#tapora-t-stem)"
        />
      </svg>
    </span>
  );
}

const STAFF_WORKSPACE_LINKS = [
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
  hideFooter = false,
  bottomClearance = false,
}: {
  section: string;
  children: ReactNode;
  signOut?: () => void;
  headerExtra?: ReactNode;
  wide?: boolean;
  hideFooter?: boolean;
  bottomClearance?: boolean;
}) {
  const { t } = useI18n();
  const online = useOnlineStatus();
  const containerClass = wide ? 'max-w-7xl' : 'max-w-6xl';
  const isCustomer = section === 'Receipts';

  return (
    <div className="tapora-shell">
      <header className="tapora-topbar no-print">
        <div className={`mx-auto flex ${containerClass} items-center justify-between gap-2 px-4 py-2.5 sm:px-8`}>
          <div className="flex min-w-0 items-center gap-4">
            <a className="inline-flex min-h-[44px] items-center gap-2 text-sm font-extrabold tracking-[0.2em] text-[var(--text-primary)]" href="/">
              <TaporaMark size={28} />
              <span>TAPORA</span>
            </a>
            {!isCustomer && (
              <nav className="hidden items-center gap-1 lg:flex" aria-label="Workspaces">
                {STAFF_WORKSPACE_LINKS.map((item) => {
                  const active = item.id === section;
                  return (
                    <a
                      key={item.href}
                      href={item.href}
                      aria-current={active ? 'page' : undefined}
                      className={`inline-flex min-h-[38px] items-center rounded-full px-3.5 text-xs font-semibold transition ${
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
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <span
              className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[11px] font-semibold sm:inline-flex ${
                online
                  ? 'border-[var(--border-color)] bg-[var(--bg-subtle)] text-[var(--emerald)]'
                  : 'border-amber-500/40 bg-[var(--bg-warn-soft)] text-amber-700 dark:text-amber-300'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${online ? 'bg-[var(--emerald-bright)]' : 'bg-amber-500'}`} />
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
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-secondary)] transition hover:border-[var(--emerald-bright)] hover:text-[var(--text-primary)]"
              >
                <LogOutIcon size={15} />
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

      <main className={`mx-auto w-full ${containerClass} flex-1 px-4 pt-5 sm:px-8 sm:pt-7 ${bottomClearance ? 'bottom-nav-clearance lg:pb-16' : 'pb-16'}`}>
        {children}
      </main>

      {!hideFooter && (
        <footer className="no-print border-t border-[var(--border-color)] bg-[var(--bg-surface)]/50">
          <div className={`mx-auto flex ${containerClass} flex-wrap items-center justify-between gap-4 px-4 py-5 text-xs text-[var(--text-muted)] sm:px-8`}>
            <div className="flex flex-wrap items-center gap-2">
              <TaporaMark size={18} />
              <span className="font-bold tracking-wider text-[var(--text-secondary)]">TAPORA</span>
              <span>·</span>
              <span>{t.brandTagline}</span>
            </div>
            {!isCustomer && (
              <nav className="flex flex-wrap gap-x-4 gap-y-2" aria-label="Staff workspaces">
                {STAFF_WORKSPACE_LINKS.map((item) => (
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
            )}
          </div>
        </footer>
      )}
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
          : 'border-[var(--emerald-bright)]/25 bg-[var(--bg-emerald-soft)] text-[var(--emerald)] dark:text-[var(--mint)]'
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
      className={`rounded-3xl border p-4 sm:p-5 transition hover:-translate-y-0.5 ${
        accent ? 'tapora-hero-card' : 'tapora-surface'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className={`text-xs font-semibold ${accent ? 'text-[#DCC18A]' : 'text-[var(--text-muted)]'}`}>
          {label}
        </span>
        {icon && (
          <span
            className={`inline-flex h-9 w-9 items-center justify-center rounded-2xl ${
              accent ? 'bg-white/10 text-[#34D399]' : 'bg-[var(--bg-emerald-soft)] text-[var(--emerald)] dark:text-[var(--mint)]'
            }`}
          >
            {icon}
          </span>
        )}
      </div>
      <div className="tabular-nums mt-3 text-xl font-extrabold tracking-tight sm:text-2xl">{value}</div>
      {hint && (
        <p className={`mt-1 text-xs ${accent ? 'text-[#F7F5EF]/75' : 'text-[var(--text-muted)]'}`}>{hint}</p>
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
      <div className="mb-4 inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--bg-emerald-soft)] text-[var(--emerald)] dark:text-[var(--mint)]">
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

const recoveryWorkspaces = {
  Receipts: '/', Merchant: '/merchant/', Cashier: '/cashier/', Admin: '/admin/', Agent: '/agent/',
} as const;
type RecoveryWorkspace = keyof typeof recoveryWorkspaces;

function recoveryWorkspace(value: unknown): RecoveryWorkspace {
  return typeof value === 'string' && Object.hasOwn(recoveryWorkspaces, value)
    ? value as RecoveryWorkspace : 'Receipts';
}

const recoveryStorageKey = 'tapora-password-recovery';
const verifierKey = `${recoveryStorageKey}-code-verifier`;

function readRecoveryVerifier() {
  const stored = localStorage.getItem(verifierKey);
  if (!stored) return null;
  try {
    const record = JSON.parse(stored) as { verifier?: unknown; workspace?: unknown } | null;
    return typeof record?.verifier === 'string'
      ? { verifier: record.verifier, workspace: recoveryWorkspace(record.workspace) } : null;
  } catch {
    return null;
  }
}

async function createRecoveryClient(config: PublicConfig, workspace: RecoveryWorkspace) {
  const { createClient } = await import('@supabase/supabase-js');
  const memory = new Map<string, string>();
  return createClient(config.supabaseUrl, config.supabasePublishableKey, {
    auth: {
      flowType: 'pkce', detectSessionInUrl: false, autoRefreshToken: false, storageKey: recoveryStorageKey,
      // Only the PKCE verifier and workspace survive opening the link in a new tab.
      storage: {
        getItem: (key) => key === verifierKey ? readRecoveryVerifier()?.verifier ?? null : memory.get(key) ?? null,
        setItem: (key, value) => {
          if (key === verifierKey) localStorage.setItem(key, JSON.stringify({ verifier: value, workspace }));
          else memory.set(key, value);
        },
        removeItem: (key) => {
          if (key === verifierKey) localStorage.removeItem(key);
          else memory.delete(key);
        },
      },
    },
  });
}

function PasswordRecovery({ code }: { code: string | null }) {
  const { t } = useI18n();
  const started = useRef(false);
  const [workspace, setWorkspace] = useState<RecoveryWorkspace>('Receipts');
  const [state, setState] = useState<'checking' | 'mfa' | 'ready' | 'invalid'>(code ? 'checking' : 'invalid');
  const [client, setClient] = useState<SupabaseClient>();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [feedback, setFeedback] = useState<'mismatch' | 'weak' | 'saveFailed'>();
  const [factorId, setFactorId] = useState<string>();
  const [mfaCode, setMfaCode] = useState('');
  const [mfaError, setMfaError] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      const verifier = readRecoveryVerifier();
      if (verifier) setWorkspace(verifier.workspace);
      if (!code || !/^[A-Za-z0-9_-]{16,512}$/.test(code) || !verifier) {
        setState('invalid');
        return;
      }
      const config = await request<PublicConfig>('/config');
      const instance = await createRecoveryClient(config, verifier.workspace);
      const { data, error } = await instance.auth.exchangeCodeForSession(code);
      if (error || !data.session || !('redirectType' in data) || data.redirectType !== 'recovery') {
        setState('invalid');
        return;
      }
      const assurance = await instance.auth.mfa.getAuthenticatorAssuranceLevel(data.session.access_token);
      if (assurance.error) throw assurance.error;
      setClient(instance);
      // GoTrue requires AAL2 to change the password of an MFA-enrolled account.
      if (assurance.data.nextLevel === 'aal2' && assurance.data.currentLevel !== 'aal2') {
        const factors = await instance.auth.mfa.listFactors();
        if (factors.error) throw factors.error;
        setFactorId(factors.data.totp.find((factor) => factor.status === 'verified')?.id);
        setState('mfa');
      } else {
        setState('ready');
      }
    })().catch(() => setState('invalid'));
  }, [code]);

  async function verifyMfa(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || !factorId || busy || !/^\d{6}$/.test(mfaCode)) return;
    setBusy(true);
    setMfaError(false);
    try {
      const { error } = await client.auth.mfa.challengeAndVerify({ factorId, code: mfaCode });
      if (error) throw error;
      setMfaCode('');
      setState('ready');
    } catch {
      setMfaError(true);
    } finally {
      setBusy(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || busy || state !== 'ready') return;
    setFeedback(undefined);
    if (password !== confirmation) return setFeedback('mismatch');
    if (password.length < 8 || password.length > 128) return setFeedback('weak');
    setBusy(true);
    try {
      const { error } = await client.auth.updateUser({ password });
      if (error) {
        if (error.status === 401 || error.code === 'session_not_found' || error.code === 'session_expired') {
          setState('invalid');
        } else {
          setFeedback(error.code === 'weak_password' || error.code === 'same_password' ? 'weak' : 'saveFailed');
        }
        return;
      }
      // A recovery session is never used for workspace login, including administrator MFA.
      await client.auth.signOut({ scope: 'local' }).catch(() => undefined);
      window.location.replace(recoveryWorkspaces[workspace]);
    } catch {
      setFeedback('saveFailed');
    } finally {
      setBusy(false);
    }
  }

  return <Shell section={workspace}>
    <section className="tapora-surface mx-auto max-w-md space-y-4 rounded-3xl p-6 sm:p-8">
      <h1 className="text-xl font-bold">{t.auth.forgotTitle}</h1>
      {state === 'checking' && <Notice>{t.connecting}</Notice>}
      {state === 'invalid' && <Notice error>{t.auth.recoveryInvalid}</Notice>}
      {state === 'mfa' && (factorId ? <form className="space-y-4" onSubmit={(event) => void verifyMfa(event)}>
        <label className="block space-y-1 text-sm font-medium">
          <span>{t.auth.recoveryMfa}</span>
          <input className="tapora-input" value={mfaCode} onChange={(event) => setMfaCode(event.target.value)}
            autoComplete="one-time-code" inputMode="numeric" maxLength={6} pattern="[0-9]{6}" required />
        </label>
        {mfaError && <Notice error>{t.auth.recoveryMfaInvalid}</Notice>}
        <button className="tapora-btn-primary w-full" type="submit" disabled={busy}>{t.auth.recoveryMfaVerify}</button>
      </form> : <Notice error>{t.auth.recoveryMfaUnavailable}</Notice>)}
      {state === 'ready' && <form className="space-y-4" onSubmit={(event) => void save(event)}>
        <label className="block space-y-1 text-sm font-medium">
          <span>{t.auth.recoveryPassword}</span>
          <input className="tapora-input" type="password" autoComplete="new-password" minLength={8} maxLength={128}
            value={password} onChange={(event) => setPassword(event.target.value)} required />
        </label>
        <label className="block space-y-1 text-sm font-medium">
          <span>{t.auth.recoveryConfirm}</span>
          <input className="tapora-input" type="password" autoComplete="new-password" minLength={8} maxLength={128}
            value={confirmation} onChange={(event) => setConfirmation(event.target.value)} required />
        </label>
        {feedback && <Notice error>{{
          mismatch: t.auth.recoveryMismatch, weak: t.auth.recoveryWeak, saveFailed: t.auth.recoverySaveFailed,
        }[feedback]}</Notice>}
        <button className="tapora-btn-primary w-full" type="submit" disabled={busy}>{busy ? t.loading : t.save}</button>
      </form>}
      <a className="tapora-btn-secondary w-full" href={recoveryWorkspaces[workspace]}>{t.auth.backToLogin}</a>
    </section>
  </Shell>;
}

export function PasswordRecoveryPage({ code }: { code: string | null }) {
  return <AppProviders><PasswordRecovery code={code} /></AppProviders>;
}

type AuthMode = 'login' | 'register' | 'forgot';

export function SignInCard({
  client,
  subtitle,
  hintEmail,
  section = 'Receipts',
  allowRegistration = section === 'Receipts',
  recoveryConfig,
  registrationPath = '/',
}: {
  client: SupabaseClient;
  subtitle?: string;
  hintEmail?: string;
  section?: string;
  allowRegistration?: boolean;
  recoveryConfig: PublicConfig;
  registrationPath?: string;
}) {
  const { t } = useI18n();
  const emailInputId = useId();
  const passwordInputId = useId();

  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [pendingVerifyEmail, setPendingVerifyEmail] = useState('');
  const [busy, setBusy] = useState(false);

  const roleNotice =
    section === 'Cashier'
      ? t.auth.roleNoticeCashier
      : section === 'Merchant'
        ? t.auth.roleNoticeMerchant
        : section === 'Admin'
          ? t.auth.roleNoticeAdmin
          : section === 'Agent'
            ? t.auth.roleNoticeAgent
            : t.auth.roleNoticeCustomer;

  function switchMode(next: AuthMode) {
    setMode(next);
    setError('');
    setSuccess('');
    setPendingVerifyEmail('');
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setSuccess('');
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError(t.auth.invalidEmail);
      return;
    }

    if (mode === 'forgot') {
      setBusy(true);
      try {
        const recovery = await createRecoveryClient(recoveryConfig, recoveryWorkspace(section));
        const reply = await recovery.auth.resetPasswordForEmail(trimmedEmail, {
          redirectTo: new URL('/account/recovery', window.location.origin).href,
        });
        if (reply.error) {
          setError(t.signInUnavailable);
        } else {
          setSuccess(`${t.auth.forgotSent} ${t.auth.recoveryBrowser}`);
        }
      } catch {
        setError(t.signInUnavailable);
      } finally {
        setBusy(false);
      }
      return;
    }

    if (password.length < (mode === 'register' ? 6 : 1)) {
      setError(t.auth.shortPassword);
      return;
    }

    setBusy(true);
    try {
      if (mode === 'register') {
        const reply = await client.auth.signUp({
          email: trimmedEmail,
          password,
          options: { emailRedirectTo: new URL(registrationPath, window.location.origin).href },
        });
        if (reply.error) {
          const msg = reply.error.message.toLowerCase();
          if (msg.includes('disabled') || msg.includes('not allowed') || msg.includes('signup')) {
            setError(t.auth.registerDisabled);
          } else {
            setError(reply.error.message);
          }
        } else if (!reply.data.session) {
          setPendingVerifyEmail(trimmedEmail);
          setSuccess(t.auth.registerSuccessVerify);
        }
      } else {
        const reply = await client.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });
        if (reply.error) setError(t.signInError);
      }
    } catch {
      setError(t.signInUnavailable);
    } finally {
      setBusy(false);
    }
  }

  async function resendVerification() {
    if (!pendingVerifyEmail) return;
    setBusy(true);
    setError('');
    try {
      const reply = await client.auth.resend({
        type: 'signup',
        email: pendingVerifyEmail,
      });
      if (reply.error) setError(reply.error.message);
      else setSuccess(t.auth.verificationSent);
    } catch {
      setError(t.signInUnavailable);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="tapora-surface w-full max-w-md overflow-hidden rounded-[2rem] shadow-2xl">
      {/* Premium emerald-obsidian card header */}
      <div className="bg-gradient-to-br from-[#065F46] to-[#071B16] px-6 py-5 text-[#F7F5EF]">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <TaporaMark size={28} />
            <span className="text-xs font-extrabold tracking-[0.2em]">TAPORA</span>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full border border-[#DCC18A]/30 bg-white/10 px-2.5 py-1 text-[10px] font-bold text-[#DCC18A]">
            <ShieldIcon size={11} />
            {t.workspaces[section === 'Cashier' ? 'cashier' : section === 'Merchant' ? 'merchant' : section === 'Admin' ? 'admin' : section === 'Agent' ? 'agent' : 'receipts']}
          </span>
        </div>
        <h2 className="mt-3 text-xl font-bold tracking-tight">
          {mode === 'register' ? t.auth.registerTitle : mode === 'forgot' ? t.auth.forgotTitle : t.signIn}
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-[#F7F5EF]/75">
          {mode === 'register'
            ? t.auth.registerSubtitle
            : mode === 'forgot'
              ? t.auth.forgotSubtitle
              : (subtitle ?? t.auth.loginSubtitle)}
        </p>
      </div>

      <div className="space-y-4 p-6 sm:p-7">
        {/* Role access boundary pill */}
        <div className="flex items-center gap-2 rounded-2xl bg-[var(--bg-subtle)] px-3.5 py-2.5 text-xs font-medium text-[var(--text-secondary)]">
          <UserIcon size={14} className="shrink-0 text-[var(--emerald)] dark:text-[var(--mint)]" />
          <span>{roleNotice}</span>
        </div>

        {/* Mode switch tabs */}
        <div className={`grid gap-1 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-subtle)] p-1 ${allowRegistration ? 'grid-cols-3' : 'grid-cols-2'}`}>
          <button
            type="button"
            onClick={() => switchMode('login')}
            className={`min-h-[40px] rounded-xl px-2 text-xs font-bold transition ${
              mode === 'login'
                ? 'bg-[var(--bg-surface)] text-[var(--emerald)] shadow-xs dark:text-[var(--mint)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            {t.auth.loginTab}
          </button>
          {allowRegistration && (
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`min-h-[40px] rounded-xl px-2 text-xs font-bold transition ${
                mode === 'register'
                  ? 'bg-[var(--bg-surface)] text-[var(--emerald)] shadow-xs dark:text-[var(--mint)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t.auth.registerTab}
            </button>
          )}
          <button
            type="button"
            onClick={() => switchMode('forgot')}
            className={`min-h-[40px] rounded-xl px-2 text-xs font-bold transition ${
              mode === 'forgot'
                ? 'bg-[var(--bg-surface)] text-[var(--emerald)] shadow-xs dark:text-[var(--mint)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            {t.auth.forgotTab}
          </button>
        </div>

        <form className="space-y-4" onSubmit={(event) => void handleSubmit(event)} noValidate>
          <div className="space-y-1.5">
            <label htmlFor={emailInputId} className="block text-xs font-semibold text-[var(--text-secondary)]">
              {t.email}
            </label>
            <div className="relative">
              <MailIcon size={15} className="pointer-events-none absolute top-3.5 left-3.5 text-[var(--text-muted)]" />
              <input
                id={emailInputId}
                className="tapora-input pl-10"
                name="email"
                type="email"
                autoComplete="username"
                placeholder={hintEmail ?? 'name@example.com'}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
          </div>

          {mode !== 'forgot' && (
            <div className="space-y-1.5">
              <label htmlFor={passwordInputId} className="block text-xs font-semibold text-[var(--text-secondary)]">
                {t.password}
              </label>
              <div className="relative">
                <KeyIcon size={15} className="pointer-events-none absolute top-3.5 left-3.5 text-[var(--text-muted)]" />
                <input
                  id={passwordInputId}
                  className="tapora-input pr-12 pl-10"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? t.hidePassword : t.showPassword}
                  className="absolute top-0 right-0 flex h-11 w-11 items-center justify-center rounded-r-xl text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  {showPassword ? <EyeOffIcon size={16} /> : <EyeIcon size={16} />}
                </button>
              </div>
            </div>
          )}

          {error && <Notice error>{error}</Notice>}
          {success && (
            <Notice
              action={
                pendingVerifyEmail ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void resendVerification()}
                    className="tapora-btn-secondary text-xs"
                  >
                    {t.auth.resendVerification}
                  </button>
                ) : undefined
              }
            >
              <span className="inline-flex items-center gap-1.5">
                <CheckCircleIcon size={15} />
                {success}
              </span>
            </Notice>
          )}

          <button type="submit" className="tapora-btn-primary w-full" disabled={busy}>
            {busy
              ? mode === 'register'
                ? t.auth.registering
                : mode === 'forgot'
                  ? t.auth.sendingReset
                  : t.signingIn
              : mode === 'register'
                ? t.auth.registerBtn
                : mode === 'forgot'
                  ? t.auth.forgotBtn
                  : t.signIn}
          </button>

          {mode !== 'login' && (
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--emerald)]"
            >
              <ArrowLeftIcon size={13} />
              <span>{t.auth.backToLogin}</span>
            </button>
          )}
        </form>
      </div>
    </div>
  );
}

export function useSupabaseAuth(section: string) {
  const [config, setConfig] = useState<PublicConfig>();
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
        auth: {
          storageKey: `tapora-${section.toLowerCase()}`, detectSessionInUrl: false,
          flowType: section === 'Receipts' && config.telegram ? 'pkce' : 'implicit',
        },
      });
      setConfig(config);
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

  return { client, session, config, error, signOut };
}

type WorkspaceContext = { client: SupabaseClient; config: PublicConfig };
type AuthWorkspaceProps = {
  section: string;
  title: string;
  description: string;
  wide?: boolean;
  hintEmail?: string;
  allowEmailRegistration?: boolean;
  registrationPath?: string;
  renderSignIn?: (props: WorkspaceContext & { emailCard: ReactNode }) => ReactNode;
  unauthenticatedRender?: (props: { client: SupabaseClient; signInCard: ReactNode }) => ReactNode;
  children: (session: Session, context: WorkspaceContext) => ReactNode;
};

function AuthWorkspaceInner({
  section,
  title,
  description,
  wide = false,
  hintEmail,
  allowEmailRegistration,
  registrationPath,
  renderSignIn,
  unauthenticatedRender,
  children,
}: AuthWorkspaceProps) {
  const { t } = useI18n();
  const { client, session, config, error, signOut } = useSupabaseAuth(section);
  const isCustomer = section === 'Receipts';
  const context = client && config ? { client, config } : undefined;
  const emailCard = client && config ? (
    <SignInCard
      client={client} subtitle={description} hintEmail={hintEmail} section={section}
      allowRegistration={allowEmailRegistration ?? (isCustomer && !config?.telegram)}
      registrationPath={registrationPath}
      recoveryConfig={config}
    />
  ) : null;
  const signInCard = context && renderSignIn ? renderSignIn({ ...context, emailCard }) : emailCard;

  if (session === null && client && unauthenticatedRender) {
    return (
      <>
        {unauthenticatedRender({
          client,
          signInCard,
        })}
      </>
    );
  }

  return (
    <Shell
      section={section}
      wide={wide}
      signOut={session ? () => void signOut() : undefined}
      hideFooter={isCustomer && Boolean(session)}
      bottomClearance={isCustomer && Boolean(session)}
    >
      {error && <div className="mb-4"><Notice error>{error}</Notice></div>}
      {session && context && <div key={session.user.id} className="animate-fade-in">{children(session, context)}</div>}
      {session === null && client && (
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-center py-4 sm:py-10">
          {!isCustomer && (
            <div className="mb-6 text-center">
              <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
              <p className="mt-1.5 max-w-lg text-sm text-[var(--text-secondary)]">{description}</p>
            </div>
          )}
          {signInCard}
          <a
            href="/"
            className="mt-5 inline-flex min-h-[44px] items-center gap-1.5 text-xs font-semibold text-[var(--text-muted)] transition hover:text-[var(--emerald)]"
          >
            <ArrowLeftIcon size={14} />
            <span>{t.auth.backToLanding}</span>
          </a>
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

export function AuthWorkspace(props: AuthWorkspaceProps) {
  return (
    <AppProviders>
      <AuthWorkspaceInner {...props} />
    </AppProviders>
  );
}
