import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { PublicConfig } from './index.js';

export class RequestError extends Error {
  constructor(readonly status: number, message: string) {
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
    throw new RequestError(response.status, body?.error?.message ?? 'TAPORA could not complete the request.');
  }
  return response.json() as Promise<T>;
}

export const errorText = (error: unknown) =>
  error instanceof Error && !(error instanceof TypeError) && error.name !== 'TimeoutError' ? error.message : 'Connection unavailable. Please try again.';

const formatter = new Intl.NumberFormat('uz-Latn-UZ', { maximumFractionDigits: 2, minimumFractionDigits: 0 });
export const formatMoney = (tiyin: number) => `${formatter.format(tiyin / 100)} soʻm`;
const dateFormatter = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Tashkent',
});
export const formatDate = (text: string) => dateFormatter.format(new Date(text));

const links = [
  ['Receipts', '/'], ['Cashier', '/cashier/'], ['Merchant', '/merchant/'], ['Admin', '/admin/'], ['Agent', '/agent/'],
];

export function Shell({ section, children, signOut }: { section: string; children: ReactNode; signOut?: () => void }) {
  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-inner">
          <a className="brand" href="/" aria-label="TAPORA receipts">
            <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
            TAPORA
          </a>
          {signOut && <button className="quiet top-action" onClick={signOut}>Sign out</button>}
        </div>
      </header>
      <main className="page">{children}</main>
      <footer className="footer">
        <span>TAPORA · Uzbekistan</span>
        <nav aria-label="Workspaces">
          {links.map(([label, href]) =>
            <a key={href} href={href} aria-current={label === section ? 'page' : undefined}>{label}</a>,
          )}
        </nav>
      </footer>
    </div>
  );
}

export function PageTitle({ title, description }: { title: string; description: string }) {
  return (
    <div className="page-title">
      <h1>{title}</h1>
      <p>{description}</p>
    </div>
  );
}

export function Notice({ children, error = false }: { children: ReactNode; error?: boolean }) {
  return <p className={error ? 'notice notice-error' : 'notice'} role={error ? 'alert' : 'status'}>{children}</p>;
}

export function NonFiscal() {
  return <span className="receipt-tag">Non-fiscal</span>;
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

function SignIn({ client }: { client: SupabaseClient }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const reply = await client.auth.signInWithPassword({
        email: String(fields.get('email')).trim(), password: String(fields.get('password')),
      });
      if (reply.error) setError('Sign-in failed. Check your pilot account details and try again.');
    } catch {
      setError('Sign-in is temporarily unavailable.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel stack sign-in" onSubmit={(event) => void signIn(event)}>
      <h2>Sign in</h2>
      <label>Email address<input name="email" type="email" autoComplete="username" required /></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      {error && <Notice error>{error}</Notice>}
      <button className="primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
  );
}

export function AuthWorkspace({ section, title, description, children }: {
  section: string;
  title: string;
  description: string;
  children: (session: Session) => ReactNode;
}) {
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

  return (
    <Shell section={section} signOut={session ? () => void signOut() : undefined}>
      <PageTitle title={title} description={description} />
      {error && <Notice error>{error}</Notice>}
      {session && <div key={session.user.id}>{children(session)}</div>}
      {session === null && client && <SignIn client={client} />}
      {session === undefined && !error && <Notice>Connecting to TAPORA…</Notice>}
    </Shell>
  );
}
