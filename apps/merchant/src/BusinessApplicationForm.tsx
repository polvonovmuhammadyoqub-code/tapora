import { useState, type FormEvent } from 'react';
import type { BusinessApplication, BusinessApplicationInput } from '@tapora/shared';
import { useI18n } from '@tapora/shared/i18n';
import { Notice, errorText, request, useResource } from '@tapora/shared/ui';

const copy = {
  uz: {
    title: 'Biznes arizasi', unverified: 'Aloqa telefoni tasdiqlanmagan.',
    fields: ['To‘liq ism', 'Aloqa telefoni', 'Biznes nomi', 'STIR', 'Filial nomi', 'Biznes haqida'],
    states: { PENDING: 'Ko‘rib chiqilmoqda', APPROVED: 'Tasdiqlandi', REJECTED: 'Rad etildi', SUSPENDED: 'To‘xtatildi' },
    send: 'Ariza yuborish',
  },
  ru: {
    title: 'Заявка для бизнеса', unverified: 'Контактный телефон не подтверждён.',
    fields: ['ФИО', 'Контактный телефон', 'Название бизнеса', 'ИНН', 'Название филиала', 'О бизнесе'],
    states: { PENDING: 'На рассмотрении', APPROVED: 'Одобрена', REJECTED: 'Отклонена', SUSPENDED: 'Приостановлена' },
    send: 'Подать заявку',
  },
  en: {
    title: 'Business application', unverified: 'The contact phone is unverified.',
    fields: ['Full name', 'Contact phone', 'Business name', 'STIR', 'Branch name', 'About your business'],
    states: { PENDING: 'Pending review', APPROVED: 'Approved', REJECTED: 'Rejected', SUSPENDED: 'Suspended' },
    send: 'Submit application',
  },
};

const fields: (keyof BusinessApplicationInput)[] = ['fullName', 'phone', 'businessName', 'stir', 'branchName', 'details'];

export function BusinessApplicationForm({ token }: { token: string }) {
  const { lang, t } = useI18n();
  const text = copy[lang];
  const [revision, setRevision] = useState(0);
  const { data, error } = useResource<BusinessApplication | null>('/onboarding/application', token, revision);
  const [submitted, setSubmitted] = useState<BusinessApplication>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const application = submitted ?? data;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setFailure('');
    try {
      setSubmitted(await request<BusinessApplication>('/onboarding/application', token, {
        method: 'POST', body: JSON.stringify(Object.fromEntries(form)),
      }));
    } catch (err) {
      setFailure(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return <section className="tapora-surface mx-auto max-w-xl space-y-4 rounded-3xl p-6">
    <h1 className="text-2xl font-bold">{text.title}</h1>
    {error && <Notice error>{error}</Notice>}
    {application && <p role="status">{text.states[application.state]}</p>}
    {application?.state === 'PENDING' && <button type="button" className="tapora-btn-secondary" onClick={() => {
      setSubmitted(undefined);
      setRevision(revision + 1);
    }}>{t.refresh}</button>}
    {application?.state === 'APPROVED' && <button type="button" className="tapora-btn-primary"
      onClick={() => location.reload()}>{t.workspaces.merchant}</button>}
    {failure && <Notice error>{failure}</Notice>}
    {(application === null || application?.state === 'REJECTED') && <form className="space-y-3"
      onSubmit={(event) => void submit(event)}>
      {fields.map((field, index) => <label key={field} className="block space-y-1">
        <span>{text.fields[index]}</span>
        {field === 'details' ? <textarea className="tapora-input" name={field} maxLength={1200}
          minLength={5} required defaultValue={application?.[field]} />
          : <input className="tapora-input" name={field} defaultValue={application?.[field]} required
            type={field === 'phone' ? 'tel' : 'text'} maxLength={field === 'stir' ? 9 : field === 'phone' ? 24 : 120}
            inputMode={field === 'stir' ? 'numeric' : undefined} pattern={field === 'stir' ? '[0-9]{9}' : undefined} />}
      </label>)}
      <p className="text-sm text-[var(--text-secondary)]">{text.unverified}</p>
      <button disabled={busy} className="tapora-btn-primary">{text.send}</button>
    </form>}
  </section>;
}
