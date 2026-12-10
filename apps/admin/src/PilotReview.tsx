import { useState, type FormEvent, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { BusinessApplication, Paged, PilotStats, Profile } from '@tapora/shared';
import { useI18n } from '@tapora/shared/i18n';
import { Notice, SkeletonList, errorText, request, useResource } from '@tapora/shared/ui';

const copy = {
  uz: {
    title: 'Biznes arizalari', approve: 'Tasdiqlash', reject: 'Rad etish', suspend: 'To‘xtatish',
    reactivate: 'Qayta faollashtirish', mfa: 'Autentifikator kodi', verify: 'Tekshirish',
    enroll: 'Administrator autentifikatorini tashkilot egasi sozlashi kerak.',
    setup: 'Autentifikatorni sozlash',
    denied: 'Administrator ruxsati talab qilinadi.', stats: ['Bizneslar', 'Filiallar', 'Terminallar', 'Hisoblar', 'Cheklar', 'Kutilayotgan arizalar'],
  },
  ru: {
    title: 'Заявки для бизнеса', approve: 'Одобрить', reject: 'Отклонить', suspend: 'Приостановить',
    reactivate: 'Возобновить', mfa: 'Код аутентификатора', verify: 'Проверить',
    enroll: 'Владелец организации должен настроить аутентификатор администратора.',
    setup: 'Настроить аутентификатор',
    denied: 'Нужен доступ администратора.', stats: ['Компании', 'Филиалы', 'Терминалы', 'Аккаунты', 'Чеки', 'Заявки на рассмотрении'],
  },
  en: {
    title: 'Business applications', approve: 'Approve', reject: 'Reject', suspend: 'Suspend',
    reactivate: 'Reactivate', mfa: 'Authenticator code', verify: 'Verify',
    enroll: 'The organization owner must finish administrator authenticator setup.',
    setup: 'Set up an authenticator',
    denied: 'Administrator access is required.', stats: ['Businesses', 'Branches', 'Terminals', 'Accounts', 'Receipts', 'Pending applications'],
  },
} as const;

export function AdminMfaGate({ client, token, children }: { client: SupabaseClient; token: string; children: ReactNode }) {
  const { lang } = useI18n();
  const text = copy[lang];
  const { data: profile, error: profileError } = useResource<Profile>('/me', token);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (profileError) return <Notice error>{profileError}</Notice>;
  if (!profile) return <SkeletonList rows={2} />;
  if (!profile.isAdmin) return (
    <div className="mx-auto max-w-md space-y-3">
      <Notice error>{text.denied}</Notice>
      <a className="inline-flex min-h-11 items-center underline" href="/admin/?mfa=setup">{text.setup}</a>
    </div>
  );
  if (profile.adminMfa) return children;

  async function verify(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const factors = await client.auth.mfa.listFactors();
      if (factors.error) throw factors.error;
      const factor = factors.data.totp.find((entry) => entry.status === 'verified');
      if (!factor) { setError(text.enroll); return; }
      const reply = await client.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
      if (reply.error) throw reply.error;
      setCode('');
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return <form className="tapora-surface mx-auto max-w-md space-y-4 rounded-3xl p-6" onSubmit={(event) => void verify(event)}>
    <label className="block space-y-1">
      <span>{text.mfa}</span>
      <input className="tapora-input font-mono" value={code} onChange={(event) => setCode(event.target.value)}
        required autoComplete="one-time-code" inputMode="numeric" maxLength={6} pattern="[0-9]{6}" />
    </label>
    {error && <Notice error>{error}</Notice>}
    <button disabled={busy} className="tapora-btn-primary">{text.verify}</button>
    {error === text.enroll && <a className="block text-sm underline" href="/admin/?mfa=setup">{text.setup}</a>}
  </form>;
}

export function PilotReview({ token }: { token: string }) {
  const { lang, t } = useI18n();
  const text = copy[lang];
  const [revision, setRevision] = useState(0);
  const { data, error } = useResource<Paged<BusinessApplication>>('/admin/pilot/applications', token, revision);
  const { data: stats } = useResource<PilotStats>('/admin/pilot/stats', token, revision);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');

  async function update(path: string, method: 'POST' | 'PATCH', body: object) {
    setBusy(true);
    setFailure('');
    try {
      await request(path, token, { method, body: JSON.stringify(body) });
      setRevision(revision + 1);
    } catch (err) {
      setFailure(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const totals = stats && [stats.merchants, stats.branches, stats.terminals, stats.users, stats.receipts, stats.pendingApplications];
  return <section className="space-y-4">
    {totals && <dl className="grid grid-cols-2 gap-2 md:grid-cols-3">{totals.map((total, index) =>
      <div key={index} className="tapora-subtle rounded-xl p-3"><dt>{text.stats[index]}</dt><dd>{total}</dd></div>)}</dl>}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-xl font-bold">{text.title}</h2>
      <button type="button" className="tapora-btn-secondary" onClick={() => setRevision(revision + 1)}>{t.refresh}</button>
    </div>
    {(error || failure) && <Notice error>{failure || error}</Notice>}
    {data?.items.map((row) => <article key={row.id} className="tapora-surface space-y-2 rounded-xl p-4">
      <h3 className="font-bold">{row.businessName} · {row.stir}</h3>
      <p>{row.fullName} · {row.phone} · {row.branchName}</p>
      <p>{row.details}</p>
      <p role="status">{row.state}</p>
      <div className="flex gap-2">
        {row.state === 'PENDING' && (['APPROVED', 'REJECTED'] as const).map((decision) =>
          <button key={decision} type="button" disabled={busy} className="tapora-btn-secondary"
            onClick={() => void update(`/admin/pilot/applications/${row.id}/review`, 'POST', { decision })}>
            {decision === 'APPROVED' ? text.approve : text.reject}
          </button>)}
        {row.merchantId && <button type="button" disabled={busy} className="tapora-btn-secondary"
          onClick={() => void update(`/admin/pilot/merchants/${row.merchantId}`, 'PATCH', { suspended: row.state === 'APPROVED' })}>
          {row.state === 'APPROVED' ? text.suspend : text.reactivate}
        </button>}
      </div>
    </article>)}
  </section>;
}
