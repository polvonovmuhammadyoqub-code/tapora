import type { ReactNode } from 'react';
import { useI18n, type Lang } from '@tapora/shared/i18n';
import { Shell } from '@tapora/shared/ui';

const phone = '+998 92 198 50 99';

const copy = {
  uz: {
    home: 'Bosh sahifaga qaytish',
    missingTitle: 'Bunday sahifa topilmadi',
    missingBody: 'Havola eskirgan yoki manzil noto‘g‘ri yozilgan bo‘lishi mumkin. Chek olmoqchi bo‘lsangiz, kassirdan yangi QR kod so‘rang.',
    privacyTitle: 'Maxfiylik',
    intro: 'Tapora hozir pilot bosqichida. Bu sahifada qaysi ma’lumotlar saqlanishi va ularni kim ko‘rishi yozilgan.',
    sections: [
      ['Nimalar saqlanadi', 'Do‘kon nomi, xarid vaqti, mahsulotlar, narxlar, to‘lov turi va jami summa. Hisob ochsangiz, elektron pochtangiz yoki Telegram hisobingiz identifikatori ham saqlanadi. Bank kartasi raqami Tapora’ga kelmaydi.'],
      ['Kim ko‘radi', 'Hamyoningizdagi chekni siz, uni chiqargan do‘kon va siz chekni ulashgan odam ko‘radi.'],
      ['Telegram', 'Telegram’ni ulasangiz, bot sizga kirish kodi va cheklaringizni yuboradi. Xabarnomalarni profilingizda o‘chirishingiz mumkin.'],
      ['Fiskal chek', 'Tapora cheki nofiskal nusxa. Asl fiskal chekni do‘kon kassasi beradi.'],
    ],
    contact: 'Ma’lumotlaringiz haqida savol yoki ularni o‘chirish so‘rovi uchun qo‘ng‘iroq qiling:',
  },
  ru: {
    home: 'Вернуться на главную',
    missingTitle: 'Страница не найдена',
    missingBody: 'Возможно, ссылка устарела или адрес введён с ошибкой. Чтобы получить чек, попросите у кассира новый QR-код.',
    privacyTitle: 'Конфиденциальность',
    intro: 'Tapora работает в пилотном режиме. Здесь описано, какие данные хранятся и кто их видит.',
    sections: [
      ['Что хранится', 'Название магазина, время покупки, товары, цены, способ оплаты и итоговая сумма. Если вы создаёте аккаунт, хранится ваша электронная почта или идентификатор Telegram. Номер банковской карты в Tapora не поступает.'],
      ['Кто видит', 'Чек из вашего кошелька видите вы, магазин, который его выдал, и человек, с которым вы им поделились.'],
      ['Telegram', 'Если вы подключите Telegram, бот будет присылать код для входа и ваши чеки. Уведомления можно отключить в профиле.'],
      ['Фискальный чек', 'Чек Tapora является нефискальной копией. Оригинальный фискальный чек выдаёт касса магазина.'],
    ],
    contact: 'Вопросы о ваших данных и запросы на удаление принимаем по телефону:',
  },
  en: {
    home: 'Back to home',
    missingTitle: 'Page not found',
    missingBody: 'The link may have expired or the address may be mistyped. To get a receipt, ask the cashier for a new QR code.',
    privacyTitle: 'Privacy',
    intro: 'Tapora is in its pilot stage. This page explains what data is stored and who can see it.',
    sections: [
      ['What is stored', 'The store name, purchase time, products, prices, payment method and total. If you create an account, your email address or Telegram account identifier is stored too. Bank card numbers never reach Tapora.'],
      ['Who can see it', 'A receipt in your wallet is visible to you, the store that issued it and anyone you share it with.'],
      ['Telegram', 'If you connect Telegram, the bot sends you sign-in codes and your receipts. You can turn notifications off in your profile.'],
      ['Fiscal receipt', 'A Tapora receipt is a non-fiscal copy. The store’s till issues the original fiscal receipt.'],
    ],
    contact: 'For questions about your data or to request deletion, call:',
  },
} satisfies Record<Lang, unknown>;

function Page({ title, children }: { title: string; children: ReactNode }) {
  const { lang } = useI18n();
  return <Shell section="Receipts">
    <section className="mx-auto max-w-2xl space-y-6 py-6 sm:py-12">
      <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">{title}</h1>
      {children}
      <a className="tapora-btn-primary" href="/">{copy[lang].home}</a>
    </section>
  </Shell>;
}

export function NotFoundPage() {
  const { lang } = useI18n();
  return <Page title={copy[lang].missingTitle}>
    <p className="leading-relaxed text-[var(--text-secondary)]">{copy[lang].missingBody}</p>
  </Page>;
}

export function PrivacyPage() {
  const { lang } = useI18n();
  const text = copy[lang];
  return <Page title={text.privacyTitle}>
    <p className="leading-relaxed text-[var(--text-secondary)]">{text.intro}</p>
    {text.sections.map(([heading, body]) => <div key={heading} className="space-y-1.5">
      <h2 className="text-lg font-bold">{heading}</h2>
      <p className="leading-relaxed text-[var(--text-secondary)]">{body}</p>
    </div>)}
    <p className="leading-relaxed text-[var(--text-secondary)]">
      {text.contact} <a className="font-semibold whitespace-nowrap text-[var(--emerald)] underline underline-offset-4" href="tel:+998921985099">{phone}</a>
    </p>
  </Page>;
}
