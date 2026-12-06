import { useState } from 'react';
import { useI18n } from '@tapora/shared/i18n';
import { Notice, errorText, request } from '@tapora/shared/ui';

const copy = {
  uz: ['Kassir taklifnomasi', 'Taklifnomani qabul qilish'],
  ru: ['Приглашение кассира', 'Принять приглашение'],
  en: ['Cashier invitation', 'Accept invitation'],
} as const;

export function CashierInvitation({ invitation, accessToken }: { invitation: string; accessToken: string }) {
  const { lang } = useI18n();
  const [title, accept] = copy[lang];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function join() {
    setBusy(true);
    setError('');
    try {
      await request('/onboarding/staff-invitations/accept', accessToken, {
        method: 'POST', body: JSON.stringify({ token: invitation }),
      });
      location.replace('/cashier/');
    } catch (failure) {
      setError(errorText(failure));
      setBusy(false);
    }
  }
  return <section className="tapora-surface mx-auto max-w-md space-y-4 rounded-3xl p-6">
    <h1 className="text-2xl font-bold">{title}</h1>
    {error && <Notice error>{error}</Notice>}
    <button type="button" disabled={busy} className="tapora-btn-primary" onClick={() => void join()}>{accept}</button>
  </section>;
}
