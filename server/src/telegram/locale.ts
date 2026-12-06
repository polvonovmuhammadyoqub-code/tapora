import type { TelegramLocale } from '@tapora/shared';

type Copy = {
  menu: [string, string, string, string, string, string, string, string];
  welcome: string; connect: string; empty: string; missing: string; searchHint: string; searchPage: (page: number, query: string) => string;
  previous: string; next: string; moreItems: (count: number) => string; tapora: string; pdf: string; receipt: string;
  store: string; date: string; total: string; refund: string; nonFiscal: string; net: string; gross: string; noCategory: string;
  otp: (value: string) => string; noCode: string; warranty: string;
  receiptEvent: string; refundEvent: string; warrantyEvent: string; securityEvent: string; cashbackEvent: string;
  cashbackHint: string; spendingIntro: string; settings: string; help: string; unsubscribed: string; preferenceSaved: string;
};

export const botCopy: Record<TelegramLocale, Copy> = {
  uz: {
    menu: ['🧾 Mening cheklarim', '💰 Cashback', '📊 Xarajatlarim', '🛡 Kafolatlarim', '🌐 Tapora ilovasi',
      '🔔 Yangiliklar', '⚙️ Sozlamalar', '💬 Yordam'],
    welcome: 'Tapora’ga xush kelibsiz. Kerakli bo‘limni tanlang.',
    connect: 'Cheklaringizni ko‘rish uchun Tapora ilovasida Telegram orqali kiring yoki Profil bo‘limida hisobingizni ulang.',
    empty: 'Bu bo‘limda hozircha ma’lumot yo‘q.', missing: 'Chek topilmadi yoki sizga tegishli emas.',
    searchHint: 'Qidirish uchun /search do‘kon yoki mahsulot nomi ni yuboring.',
    searchPage: (page, query) => `Keyingi sahifa: /search ${page} ${query}`,
    previous: 'Oldingi', next: 'Keyingi', moreItems: (count) => `Yana ${count} ta mahsulot PDF’da.`,
    tapora: 'Tapora’da ochish', pdf: 'PDF yuklab olish', receipt: 'Chek',
    store: 'Do‘kon', date: 'Sana', total: 'Jami', refund: 'Qaytarilgan', nonFiscal: 'Nofiskal nusxa',
    net: 'Sof xarajat', gross: 'Xarajat', noCategory: 'Toifasiz',
    otp: (value) => `Tapora tasdiqlash kodi: ${value}\nKod 5 daqiqa amal qiladi. Uni faqat Tapora sahifasiga kiriting va hech kimga yubormang.`,
    noCode: 'Bu havola ishlatilgan, eskirgan yoki kod yuborish chegarasiga yetgan. Tapora sahifasida qayta urinib ko‘ring.',
    warranty: 'Kafolat', receiptEvent: 'Yangi chek Tapora hamyoningizga qo‘shildi.',
    refundEvent: 'Chekingiz bo‘yicha pul qaytarilishi qayd etildi.',
    warrantyEvent: 'Mahsulot kafolati muddati yaqinlashmoqda.',
    securityEvent: 'Tapora hisobingiz uchun Telegram orqali kirish tasdiqlandi.',
    cashbackEvent: 'To‘langan cashback qayd etildi.',
    cashbackHint: 'Bu yerda faqat haqiqatan to‘langan cashback ko‘rsatiladi.',
    spendingIntro: 'Bu oydagi xarajatlar · Toshkent vaqti', settings: 'Til va bildirishnomalarni boshqaring.',
    help: 'Cheklar uchun /receipts, qidirish uchun /search. Yangilik va aksiya xabarlarini to‘xtatish uchun /unsubscribe. Hisobni ulash va bildirishnomalar Tapora profilida.',
    unsubscribed: 'Yangiliklar, aksiyalar va sinov xabarlari o‘chirildi.', preferenceSaved: 'Sozlama saqlandi.',
  },
  ru: {
    menu: ['🧾 Мои чеки', '💰 Кешбэк', '📊 Мои расходы', '🛡 Гарантии', '🌐 Приложение Tapora',
      '🔔 Новости', '⚙️ Настройки', '💬 Помощь'],
    welcome: 'Добро пожаловать в Tapora. Выберите раздел.',
    connect: 'Войдите через Telegram в Tapora или подключите аккаунт в профиле, чтобы открыть свои чеки.',
    empty: 'В этом разделе пока ничего нет.', missing: 'Чек не найден или принадлежит другому аккаунту.',
    searchHint: 'Для поиска отправьте /search название магазина или товара.',
    searchPage: (page, query) => `Следующая страница: /search ${page} ${query}`,
    previous: 'Назад', next: 'Далее', moreItems: (count) => `Ещё ${count} позиций в PDF.`,
    tapora: 'Открыть в Tapora', pdf: 'Скачать PDF', receipt: 'Чек',
    store: 'Магазин', date: 'Дата', total: 'Итого', refund: 'Возврат', nonFiscal: 'Нефискальная копия',
    net: 'Расходы с учётом возвратов', gross: 'Расходы', noCategory: 'Без категории',
    otp: (value) => `Код Tapora: ${value}\nОн действует 5 минут. Введите его только на сайте Tapora и никому не передавайте.`,
    noCode: 'Эта ссылка использована, устарела или достигнут лимит. Повторите попытку на сайте Tapora.',
    warranty: 'Гарантия', receiptEvent: 'Новый чек добавлен в ваш кошелёк Tapora.',
    refundEvent: 'По вашему чеку зарегистрирован возврат.',
    warrantyEvent: 'Скоро закончится гарантия на товар.',
    securityEvent: 'Подтверждён вход в Tapora через Telegram.',
    cashbackEvent: 'Зачислен выплаченный кешбэк.',
    cashbackHint: 'Здесь отображается только фактически выплаченный кешбэк.',
    spendingIntro: 'Расходы за текущий месяц · время Ташкента', settings: 'Настройте язык и уведомления.',
    help: 'Чеки: /receipts, поиск: /search. Отключить новости и акции: /unsubscribe. Подключение аккаунта и уведомления доступны в профиле Tapora.',
    unsubscribed: 'Новости, акции и тестовые сообщения отключены.', preferenceSaved: 'Настройка сохранена.',
  },
  en: {
    menu: ['🧾 My receipts', '💰 Cashback', '📊 My spending', '🛡 Warranties', '🌐 Tapora app',
      '🔔 News', '⚙️ Settings', '💬 Help'],
    welcome: 'Welcome to Tapora. Choose a section.',
    connect: 'Sign in with Telegram in Tapora or link your account in your profile to see your receipts.',
    empty: 'There is nothing here yet.', missing: 'This receipt is unavailable for your account.',
    searchHint: 'Send /search followed by a store or product name.',
    searchPage: (page, query) => `Next page: /search ${page} ${query}`,
    previous: 'Previous', next: 'Next', moreItems: (count) => `${count} more items in the PDF.`,
    tapora: 'Open in Tapora', pdf: 'Download PDF', receipt: 'Receipt',
    store: 'Store', date: 'Date', total: 'Total', refund: 'Refunded', nonFiscal: 'Non-fiscal copy',
    net: 'Net spending', gross: 'Spending', noCategory: 'Uncategorized',
    otp: (value) => `Tapora verification code: ${value}\nIt expires in 5 minutes. Enter it only on Tapora and never share it.`,
    noCode: 'The link has expired, was used, or reached the code limit. Try again on the Tapora page.',
    warranty: 'Warranty', receiptEvent: 'A new receipt was added to your Tapora wallet.',
    refundEvent: 'A refund was recorded for your receipt.',
    warrantyEvent: 'A product warranty is expiring soon.',
    securityEvent: 'Telegram sign-in to your Tapora account was approved.',
    cashbackEvent: 'A settled cashback payment was recorded.',
    cashbackHint: 'Only settled cashback payments appear here.',
    spendingIntro: 'Spending this month · Tashkent time', settings: 'Manage your language and notifications.',
    help: 'View receipts with /receipts or search with /search. Turn off news and promotions with /unsubscribe. Link accounts and manage notifications in your Tapora profile.',
    unsubscribed: 'News, promotions and test messages turned off.', preferenceSaved: 'Preference saved.',
  },
};

export function cash(value: bigint | number | string, locale: TelegramLocale) {
  const amount = BigInt(value);
  const absolute = amount < 0n ? -amount : amount;
  const integer = new Intl.NumberFormat(locale).format(absolute / 100n);
  const fraction = absolute % 100n;
  const separator = new Intl.NumberFormat(locale).formatToParts(1.1).find((part) => part.type === 'decimal')?.value ?? '.';
  return `${amount < 0n ? '−' : ''}${integer}${fraction ? separator + String(fraction).padStart(2, '0') : ''} UZS`;
}

export function saleDate(value: string | Date, locale: TelegramLocale) {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Tashkent' })
    .format(new Date(value));
}

export const tashkentDay = (date = new Date()) => new Intl.DateTimeFormat('en-CA', {
  year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Tashkent',
}).format(date);
