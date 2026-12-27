import type { Lang } from '@tapora/shared/i18n';

type ExperienceCopy = {
  navigation: string;
  how: string;
  pricing: string;
  business: string;
  storyTitle: string;
  storyIntro: string;
  steps: readonly (readonly [string, string])[];
  preview: string;
  confirmation: string;
  checkCode: string;
  receipt: string;
  exampleStore: string;
  bread: string;
  tea: string;
  points: string;
  simulation: string;
  botReceipt: string;
  problemAlt: string;
  productDescription: string;
  productConcept: string;
  productBenefits: readonly string[];
  productColor: string;
  colors: { white: string; black: string };
  gallery: string;
  views: { angle: string; front: string; top: string; detail: string; counter: string };
  priceRequest: string;
  devicePrice: string;
  monthlyPrice: string;
  businessTitle: string;
  businessBody: string;
  connectStore: string;
  contactTitle: string;
  contactBody: string;
  call: string;
  copyNumber: string;
  copied: string;
  copyError: string;
  pilot: string;
  openWallet: string;
  facts: readonly string[];
  liveTitle: string;
  liveBody: string;
  liveTill: string;
  livePhone: string;
  staff: string;
  privacy: string;
  cafe: string;
};

export const landingExperienceCopy = {
  uz: {
    pilot: 'O‘zbekistonda pilot bosqichida',
    openWallet: 'Hamyonni ochish',
    facts: ['Ilova o‘rnatish shart emas', 'NFC yoki QR kod', 'Chek PDF shaklida ham'],
    liveTitle: 'Demo do‘konda o‘zingiz sinang',
    liveBody: 'Kompyuterda demo kassani oching, mahsulot tanlang va chekni yuboring. So‘ng telefoningizda chek sahifasini oching.',
    liveTill: '1. Demo kassani ochish',
    livePhone: '2. Telefonda chekni olish',
    staff: 'Xodimlar uchun kirish',
    privacy: 'Maxfiylik',
    cafe: 'Namuna kafesi',
    navigation: 'Tapora haqida',
    how: 'Qanday ishlaydi',
    pricing: 'Qurilma',
    business: 'Biznes uchun',
    storyTitle: 'Tapora qanday ishlaydi?',
    storyIntro: 'Bir tegish. Raqamli chek. Barcha xaridlaringiz bir joyda.',
    steps: [
      ['Bitta tegish. Qog‘ozsiz chek.', 'Tapora yordamida xarid chekingizning raqamli nusxasini oling.'],
      ['Telefoningizni yaqinlashtiring.', 'NFC qurilmasiga telefoningizni yaqinlashtiring yoki QR kodni skanerlang. Telefoningizdagi tasdiqlash kodini kassirga ko‘rsating.'],
      ['Chekingiz telefoningizda.', 'Xarid tafsilotlarini ko‘ring, chekni hamyonga saqlang yoki PDF shaklida yuklab oling.'],
      ['Xarid qiling. Bonus oling.', 'Sodiqlik dasturi mavjud do‘konlarda ballaringizni kuzating. Ekrandagi ballar namuna uchun.'],
      ['Barcha cheklaringiz bir joyda.', 'Telegram hisobingizni ulab, saqlangan cheklarni Tapora botida ko‘ring.'],
    ],
    preview: 'Namuna',
    confirmation: 'Kassir tasdiqlashi',
    checkCode: 'Kassirga ko‘rsating',
    receipt: 'Raqamli chek',
    exampleStore: 'Namuna do‘koni',
    bread: 'Non',
    tea: 'Ko‘k choy',
    points: 'Sodiqlik ballari',
    simulation: 'Namuna · haqiqiy pul emas',
    botReceipt: 'Oxirgi saqlangan chek',
    problemAlt: 'Savdo peshtaxtasidagi g‘ijimlangan termal cheklar va qog‘oz rulonlari',
    productDescription: 'Do‘koningiz uchun zamonaviy raqamli chek yechimi.',
    productConcept: 'NFC qurilmasining dizayn konsepti',
    productBenefits: ['NFC va QR orqali raqamli chek nusxasi', 'Tapora hamyoni va PDF yuklab olish', 'Hisob ulanganda Telegram orqali saqlangan cheklar'],
    productColor: 'Qurilma rangi',
    colors: { white: 'Oq', black: 'Qora' },
    gallery: 'Qurilma ko‘rinishlari',
    views: { angle: 'Qiya ko‘rinish', front: 'Old tomondan', top: 'Yuqoridan', detail: 'Yaqindan', counter: 'Peshtaxtada' },
    priceRequest: 'Narxni bilish',
    devicePrice: 'Qurilma narxi',
    monthlyPrice: 'Oylik tarif',
    businessTitle: 'Siz ham do‘koningizni Tapora’ga ulamoqchimisiz?',
    businessBody: 'Mijozlaringizga raqamli chek olish imkonini bering. Do‘koningizdagi kassa jarayoniga Tapora qanday mos kelishini birga ko‘rib chiqamiz.',
    connectStore: 'Do‘konimni ulash',
    contactTitle: 'Tapora bilan bog‘laning',
    contactBody: 'Qurilma narxi va do‘koningizni ulash haqida telefon orqali gaplashamiz.',
    call: 'Qo‘ng‘iroq qilish',
    copyNumber: 'Raqamni nusxalash',
    copied: 'Telefon raqami nusxalandi.',
    copyError: 'Nusxalab bo‘lmadi. Raqamni belgilab, qo‘lda nusxalang.',
  },
  ru: {
    pilot: 'Пилотный запуск в Узбекистане',
    openWallet: 'Открыть кошелёк',
    facts: ['Без установки приложения', 'NFC или QR-код', 'Чек можно скачать в PDF'],
    liveTitle: 'Попробуйте сами в демо-магазине',
    liveBody: 'Откройте демо-кассу на компьютере, выберите товары и отправьте чек. Затем откройте страницу чека на телефоне.',
    liveTill: '1. Открыть демо-кассу',
    livePhone: '2. Получить чек на телефоне',
    staff: 'Вход для сотрудников',
    privacy: 'Конфиденциальность',
    cafe: 'Демо-кафе',
    navigation: 'О Tapora',
    how: 'Как это работает',
    pricing: 'Устройство',
    business: 'Для бизнеса',
    storyTitle: 'Как работает Tapora?',
    storyIntro: 'Одно касание. Цифровой чек. Все покупки в одном месте.',
    steps: [
      ['Одно касание. Чек без бумаги.', 'Получите цифровую копию чека за покупку с Tapora.'],
      ['Поднесите телефон.', 'Поднесите телефон к NFC-устройству или отсканируйте QR-код. Покажите кассиру код подтверждения на экране.'],
      ['Чек уже в телефоне.', 'Просмотрите покупки, сохраните чек в кошельке или скачайте PDF.'],
      ['Покупайте и получайте бонусы.', 'Следите за баллами магазинов, где действует программа лояльности. На экране показан пример.'],
      ['Все чеки в одном месте.', 'Подключите аккаунт Telegram, чтобы просматривать сохранённые чеки в боте Tapora.'],
    ],
    preview: 'Пример',
    confirmation: 'Подтверждение кассиром',
    checkCode: 'Покажите кассиру',
    receipt: 'Цифровой чек',
    exampleStore: 'Демо-магазин',
    bread: 'Хлеб',
    tea: 'Зелёный чай',
    points: 'Баллы лояльности',
    simulation: 'Пример · без выплаты денег',
    botReceipt: 'Последний сохранённый чек',
    problemAlt: 'Смятые термочеки и бумажные рулоны на кассовой стойке',
    productDescription: 'Цифровые копии чеков для вашего магазина.',
    productConcept: 'Концепт NFC-устройства',
    productBenefits: ['Цифровые копии чеков через NFC и QR', 'Кошелёк Tapora и скачивание PDF', 'Сохранённые чеки в Telegram после подключения'],
    productColor: 'Цвет устройства',
    colors: { white: 'Белый', black: 'Чёрный' },
    gallery: 'Виды устройства',
    views: { angle: 'Три четверти', front: 'Спереди', top: 'Сверху', detail: 'Крупный план', counter: 'На кассе' },
    priceRequest: 'Узнать цену',
    devicePrice: 'Цена устройства',
    monthlyPrice: 'Тариф в месяц',
    businessTitle: 'Хотите подключить свой магазин к Tapora?',
    businessBody: 'Предложите покупателям цифровые чеки. Обсудим, как подключить Tapora к кассовому процессу вашего магазина.',
    connectStore: 'Подключить магазин',
    contactTitle: 'Связаться с Tapora',
    contactBody: 'Позвоните, чтобы узнать цену устройства и обсудить подключение магазина.',
    call: 'Позвонить',
    copyNumber: 'Скопировать номер',
    copied: 'Номер телефона скопирован.',
    copyError: 'Не удалось скопировать. Выделите номер и скопируйте его вручную.',
  },
  en: {
    pilot: 'Pilot stage in Uzbekistan',
    openWallet: 'Open wallet',
    facts: ['No app to install', 'NFC or QR code', 'Download the receipt as a PDF'],
    liveTitle: 'Try it yourself in the demo store',
    liveBody: 'Open the demo till on a computer, pick products and send the receipt. Then open the receipt page on your phone.',
    liveTill: '1. Open the demo till',
    livePhone: '2. Get the receipt on a phone',
    staff: 'Staff sign-in',
    privacy: 'Privacy',
    cafe: 'Sample café',
    navigation: 'Explore Tapora',
    how: 'How it works',
    pricing: 'Device',
    business: 'For business',
    storyTitle: 'How Tapora works',
    storyIntro: 'One tap. A digital receipt. All your purchases in one place.',
    steps: [
      ['One tap. A paperless copy.', 'Get a digital copy of your purchase receipt with Tapora.'],
      ['Bring your phone closer.', 'Tap the NFC device or scan the QR code. Show the cashier the confirmation code on your phone.'],
      ['Your receipt is on your phone.', 'Review your purchases, save the receipt to your wallet, or download it as a PDF.'],
      ['Shop and collect points.', 'Track points at stores that offer a loyalty programme. The balance on screen is an example.'],
      ['All your receipts in one place.', 'Link your Telegram account to view saved receipts in the Tapora bot.'],
    ],
    preview: 'Example',
    confirmation: 'Cashier confirmation',
    checkCode: 'Show the cashier',
    receipt: 'Digital receipt',
    exampleStore: 'Demo Store',
    bread: 'Bread',
    tea: 'Green tea',
    points: 'Loyalty points',
    simulation: 'Example · no cash payout',
    botReceipt: 'Last saved receipt',
    problemAlt: 'Crumpled thermal receipts and paper rolls on a checkout counter',
    productDescription: 'Digital receipt copies for your store.',
    productConcept: 'NFC device concept',
    productBenefits: ['Digital receipt copies with NFC and QR', 'Tapora Wallet and PDF downloads', 'Saved receipts in Telegram after linking'],
    productColor: 'Device colour',
    colors: { white: 'White', black: 'Black' },
    gallery: 'Device views',
    views: { angle: 'Three-quarter view', front: 'Front view', top: 'Top view', detail: 'Close-up', counter: 'At the checkout' },
    priceRequest: 'Ask about pricing',
    devicePrice: 'Device price',
    monthlyPrice: 'Monthly plan',
    businessTitle: 'Want to connect your store to Tapora?',
    businessBody: 'Offer your customers digital receipts. Talk with us about how Tapora could fit your checkout process.',
    connectStore: 'Connect my store',
    contactTitle: 'Contact Tapora',
    contactBody: 'Call to discuss device pricing and connecting your store.',
    call: 'Call',
    copyNumber: 'Copy number',
    copied: 'Phone number copied.',
    copyError: 'Could not copy the number. Select it and copy it manually.',
  },
} as const satisfies Record<Lang, ExperienceCopy>;
