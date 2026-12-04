import { useRef, useState, type FormEvent } from 'react';
import { telegramLocales, telegramNoticeStates, type MutationResult, type TelegramCampaignDetail,
  type TelegramCampaignInput, type TelegramCampaignSummary, type TelegramLocale } from '@tapora/shared';
import { useI18n } from '@tapora/shared/i18n';
import { Notice, errorText, mutate, request, useResource } from '@tapora/shared/ui';

const messages = {
  uz: {
    title: 'Telegram xabarlari', update: 'Yangilik', promo: 'Aksiya', test: 'Sinov xabari', kind: 'Xabar turi',
    audience: 'Auditoriya', all: 'Barcha rozilik berganlar', target: 'Rozilik bergan foydalanuvchi UUID',
    primary: 'O‘zbekcha matn', russian: 'Ruscha matn', english: 'Inglizcha matn',
    preview: 'Oldindan ko‘rish', queue: 'Navbatga qo‘shish', eligible: 'Mos qabul qiluvchilar',
    history: 'Xabarlar tarixi', audit: 'Audit jurnali', retry: 'Muvaffaqiyatsiz yuborishlarni takrorlash',
    accepted: 'Xabar navbatga qo‘shildi.', details: 'Tafsilotlar',
    states: ['Navbatda', 'Yuborilmoqda', 'Yuborildi', 'Yuborilmadi', 'Noma’lum', 'Bekor qilindi'],
  },
  ru: {
    title: 'Уведомления Telegram', update: 'Новость', promo: 'Акция', test: 'Тест', kind: 'Тип сообщения',
    audience: 'Аудитория', all: 'Все подписчики', target: 'UUID согласившегося получателя',
    primary: 'Текст на узбекском', russian: 'Текст на русском', english: 'Текст на английском',
    preview: 'Предпросмотр', queue: 'Поставить в очередь', eligible: 'Подходящие получатели',
    history: 'История рассылок', audit: 'Журнал действий', retry: 'Повторить подтверждённые ошибки',
    accepted: 'Сообщение поставлено в очередь.', details: 'Подробнее',
    states: ['В очереди', 'Отправляется', 'Отправлено', 'Ошибка', 'Неизвестно', 'Отменено'],
  },
  en: {
    title: 'Telegram notifications', update: 'Update', promo: 'Promotion', test: 'Test message', kind: 'Message type',
    audience: 'Audience', all: 'All opted-in recipients', target: 'Opted-in recipient UUID',
    primary: 'Uzbek message', russian: 'Russian message', english: 'English message',
    preview: 'Preview', queue: 'Queue delivery', eligible: 'Eligible recipients',
    history: 'Campaign history', audit: 'Audit log', retry: 'Retry confirmed failures',
    accepted: 'Delivery queued.', details: 'Details',
    states: ['Queued', 'Sending', 'Sent', 'Failed', 'Unknown', 'Cancelled'],
  },
};

type Preview = { eligible: number; textUz: string; textRu: string; textEn: string };
const languages = { uz: 'Oʻzbekcha', ru: 'Русский', en: 'English' } as const;

export function TelegramCampaigns({ token }: { token: string }) {
  const { lang, dateTime, t } = useI18n();
  const copy = messages[lang];
  const [kind, setKind] = useState<TelegramCampaignInput['kind']>('UPDATE');
  const [audience, setAudience] = useState<TelegramLocale | ''>('');
  const [target, setTarget] = useState('');
  const [textUz, setTextUz] = useState('');
  const [textRu, setTextRu] = useState('');
  const [textEn, setTextEn] = useState('');
  const [preview, setPreview] = useState<Preview>();
  const [previewOf, setPreviewOf] = useState('');
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');
  const pendingKey = useRef<{ action: string; key: ReturnType<typeof crypto.randomUUID> }>(undefined);
  const { data: campaigns, error } = useResource<TelegramCampaignSummary[]>('/admin/telegram/campaigns', token, revision);
  const { data: details, error: detailError } = useResource<TelegramCampaignDetail>(
    selected ? `/admin/telegram/campaigns/${selected}` : null, token, revision,
  );

  const input: TelegramCampaignInput = {
    kind, audience: kind === 'TEST' ? null : audience || null, targetId: kind === 'TEST' ? target.trim() : null,
    textUz: textUz.trim(), textRu: textRu.trim() || null, textEn: textEn.trim() || null,
  };
  const serialized = JSON.stringify(input);

  async function perform(run: () => Promise<void>) {
    setBusy(true);
    setFailure('');
    setNotice('');
    try {
      await run();
    } catch (error) {
      setFailure(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void perform(async () => {
      const result = await request<Preview>('/admin/telegram/campaigns/preview', token, { method: 'POST', body: serialized });
      setPreview(result);
      setPreviewOf(serialized);
    });
  }

  function send(path: string, action: string, body?: unknown) {
    if (busy) return;
    void perform(async () => {
      if (pendingKey.current?.action !== action) pendingKey.current = { action, key: crypto.randomUUID() };
      const result = await mutate<MutationResult>(path, token, 'POST', body, pendingKey.current.key);
      pendingKey.current = undefined;
      setPreview(undefined);
      setSelected(result.id);
      setNotice(copy.accepted);
      setRevision((value) => value + 1);
    });
  }

  return <section className="space-y-5" aria-label={copy.title}>
    <form className="tapora-surface grid gap-3 rounded-3xl p-5" onSubmit={review}>
      <h2 className="text-lg font-bold">{copy.title}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm">
          <span>{copy.kind}</span>
          <select className="tapora-input" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
            <option value="UPDATE">{copy.update}</option><option value="PROMOTION">{copy.promo}</option><option value="TEST">{copy.test}</option>
          </select>
        </label>
        {kind === 'TEST' ? <label className="space-y-1 text-sm">
          <span>{copy.target}</span>
          <input className="tapora-input" required maxLength={36} value={target} onChange={(e) => setTarget(e.target.value)} />
        </label> : <label className="space-y-1 text-sm">
          <span>{copy.audience}</span>
          <select className="tapora-input" value={audience} onChange={(e) => setAudience(e.target.value as typeof audience)}>
            <option value="">{copy.all}</option>
            {telegramLocales.map((locale) => <option key={locale} value={locale}>{languages[locale]}</option>)}
          </select>
        </label>}
      </div>
      {[
        { label: copy.primary, value: textUz, update: setTextUz, required: true },
        { label: copy.russian, value: textRu, update: setTextRu, required: false },
        { label: copy.english, value: textEn, update: setTextEn, required: false },
      ].map((field) => <label key={field.label} className="space-y-1 text-sm">
        <span>{field.label}</span>
        <textarea className="tapora-input block w-full min-w-0 py-2.5" rows={3} maxLength={1500}
          value={field.value} onChange={(e) => field.update(e.target.value)} required={field.required} />
      </label>)}
      <button type="submit" className="tapora-btn-secondary justify-self-start" disabled={busy}>{copy.preview}</button>
      {preview && previewOf === serialized && <section className="space-y-3 rounded-2xl bg-[var(--bg-subtle)] p-4" aria-label={copy.preview}>
        <p className="text-sm font-semibold">{copy.eligible} · {preview.eligible}</p>
        {telegramLocales.map((locale) => <div key={locale} className="space-y-1">
          <h3 className="text-xs font-bold">{languages[locale]}</h3>
          <p className="whitespace-pre-wrap break-words text-sm">{{ uz: preview.textUz, ru: preview.textRu, en: preview.textEn }[locale]}</p>
        </div>)}
        <button type="button" className="tapora-btn-primary" disabled={busy || !preview.eligible}
          onClick={() => send('/admin/telegram/campaigns', serialized, input)}>{copy.queue}</button>
      </section>}
    </form>

    {(failure || error || detailError) && <Notice error>{failure || error || detailError}</Notice>}
    {notice && <Notice>{notice}</Notice>}

    <div className="tapora-surface space-y-3 rounded-3xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold">{copy.history}</h2>
        <button type="button" className="tapora-btn-secondary" onClick={() => setRevision((value) => value + 1)}>{t.refresh}</button>
      </div>
      <ul className="space-y-3">
        {campaigns?.map((campaign) => <li className="space-y-2 rounded-xl border border-[var(--border-color)] p-3" key={campaign.id}>
          <p className="line-clamp-2 break-words text-sm font-semibold">{campaign.textUz}</p>
          <p className="text-xs text-[var(--text-muted)]">{dateTime(campaign.createdAt)}</p>
          <div className="flex flex-wrap gap-2">
            {telegramNoticeStates.map((state, index) => <span className="receipt-tag" key={state}>
              {copy.states[index]} · {campaign.counts[state]}
            </span>)}
          </div>
          <button className="tapora-btn-secondary" type="button" onClick={() => setSelected(campaign.id)}>{copy.details}</button>
        </li>)}
      </ul>
    </div>
    {details?.id === selected && <div className="tapora-surface space-y-3 rounded-3xl p-5">
      <h2 className="font-bold">{copy.audit}</h2>
      <ul className="space-y-2">
        {details?.audit.map((entry) => <li key={entry.id} className="break-all text-xs">
          {dateTime(entry.createdAt)} · {entry.action} · {entry.actorId}
        </li>)}
      </ul>
      {!!details?.counts.FAILED && <button className="tapora-btn-secondary" type="button" disabled={busy}
        onClick={() => send(`/admin/telegram/campaigns/${details.id}/retry`, `retry:${details.id}`)}>{copy.retry}</button>}
    </div>}
  </section>;
}
