import { useState, type ReactNode } from 'react';
import { useI18n } from '@tapora/shared/i18n';
import {
  ArrowRightIcon, ChartIcon, CheckIcon, ChevronDownIcon, LeafIcon, NfcIcon, QrIcon,
  ReceiptIcon, ShieldIcon, SparklesIcon, StoreIcon, TagIcon, TerminalIcon, WalletIcon,
} from '@tapora/shared/icons';
import { NonFiscal } from '@tapora/shared/ui';

type DemoMode = 'qr' | 'nfc' | 'wallet';

export function LandingPage({
  signInCard,
  onContinueToApp,
  isAuthenticated = false,
}: {
  signInCard?: ReactNode;
  onContinueToApp?: () => void;
  isAuthenticated?: boolean;
}) {
  const { lang, t, money } = useI18n();
  const [demoMode, setDemoMode] = useState<DemoMode>('qr');
  const [openFaq, setOpenFaq] = useState<number>(0);
  const [showSignInModal, setShowSignInModal] = useState(false);

  const faqs = lang === 'uz'
    ? [
        { q: 'TAPORA fiskal chek oʻrnini bosadimi?', a: 'Yoʻq. Hozirgi pilot bosqichida har bir TAPORA cheki nofiskal raqamli nusxa hisoblanadi. Savdo nuqtasining fiskal POS apparati asosiy fiskal chekni berishda davom etadi.' },
        { q: 'NFC va QR orqali chek qabul qilish xavfsizmi?', a: 'Ha. Har bir savdo uchun kriptografik 32 baytli bir martalik token yaratiladi (serverda faqat SHA-256 xesh saqlanadi), amal qilish muddati 5 daqiqa va faqat birinchi tizimga kirgan egaga biriktiriladi.' },
        { q: 'Internet uzilib qolsa kassa ishlaydimi?', a: 'Ha. POS Agent (/agent/) brauzerning IndexedDB xotirasida sotuvlarni saqlaydi va tarmoq tiklanganda idempotentlik kaliti bilan xavfsiz sinxronlaydi.' },
        { q: 'Qaysi tillar va valyuta qoʻllab-quvvatlanadi?', a: 'Oʻzbek (asosiy), Rus va Ingliz tillari mavjud. Barcha summalar aniq butun tiyinda hisoblanib, soʻmda koʻrsatiladi.' },
      ]
    : lang === 'ru'
      ? [
          { q: 'Заменяет ли TAPORA фискальный чек?', a: 'Нет. На этапе пилота каждый чек TAPORA является нефискальной цифровой копией. Фискальный POS-терминал магазина остаётся основным источником фискального чека.' },
          { q: 'Безопасна ли передача чека через QR и NFC?', a: 'Да. Для каждой покупки создаётся криптографический одноразовый токен (на сервере хранится только SHA-256 хеш) со сроком жизни 5 минут, привязываемый строго к одному владельцу.' },
          { q: 'Работает ли касса без интернета?', a: 'Да. POS Агент (/agent/) сохраняет продажи локально в IndexedDB и безопасно синхронизирует их с ключом идемпотентности при восстановлении связи.' },
          { q: 'Какие языки и валюты поддерживаются?', a: 'Узбекский (по умолчанию), русский и английский. Все суммы хранятся в целых тийинах и отображаются в сумах (soʻm).' },
        ]
      : [
          { q: 'Does TAPORA replace the merchant fiscal receipt?', a: 'No. Every TAPORA receipt in this release is a verified non-fiscal digital copy. The merchant’s fiscal POS remains authoritative.' },
          { q: 'How are QR and NFC handoffs secured?', a: 'Each handoff generates a 32-byte single-use token (only its SHA-256 digest is stored on the server) with a 5-minute TTL, bound to the first authenticated claimant.' },
          { q: 'What happens if the checkout loses internet?', a: 'The POS Agent (/agent/) queues sales locally in IndexedDB and syncs idempotently when connectivity returns.' },
          { q: 'Which languages and currencies are supported?', a: 'Uzbek (default), Russian, and English. All monetary math runs in integer tiyin and renders in UZS.' },
        ];

  const pricing = lang === 'uz'
    ? [
        { name: 'Pilot Start', price: '0 soʻm', note: 'Pilot doʻkonlar uchun', features: ['1 ta filial va 2 ta terminal', 'QR va NFC handoff', 'Real vaqt chek jurnali', 'CSV va PDF eksport'], highlight: false },
        { name: 'Growth Biznes', price: '390 000 soʻm / oy', note: 'Rejalashtirilgan tarif', features: ['Cheksiz filiallar va kassa', 'Toʻlov turlari va Ombor (API)', 'Telegram kunlik hisobotlar', 'Sodiqlik va keshbek qoidalari'], highlight: true },
        { name: 'Enterprise Tarmoq', price: 'Kelishuv asosida', note: 'Yirik supermarketlar uchun', features: ['POS adapter (iiko / 1C / Poster)', 'Maxsus SLA va audit API', 'AI savdo tahlili', 'Markazlashtirilgan boshqaruv'], highlight: false },
      ]
    : lang === 'ru'
      ? [
          { name: 'Пилот Старт', price: '0 сум', note: 'Для пилотных точек', features: ['1 филиал и 2 терминала', 'QR и NFC передача чеков', 'Лента транзакций в реальном времени', 'Экспорт CSV и PDF'], highlight: false },
          { name: 'Рост Бизнес', price: '390 000 сум / мес', note: 'Планируемый тариф', features: ['Неограниченные филиалы и кассы', 'Разделение наличные/карты и Склад', 'Telegram-отчёты за смену', 'Программа лояльности'], highlight: true },
          { name: 'Enterprise Сеть', price: 'По запросу', note: 'Для крупных сетей', features: ['POS-адаптер (iiko / 1C / Poster)', 'Выделенный SLA и аудит API', 'AI-аналитика спроса', 'Централизованный контроль'], highlight: false },
        ]
      : [
          { name: 'Pilot Starter', price: '0 soʻm', note: 'Active pilot stores', features: ['1 branch & 2 terminals', 'QR & NFC one-time handoffs', 'Real-time receipt ledger', 'CSV & PDF exports'], highlight: false },
          { name: 'Growth Business', price: '390,000 soʻm / mo', note: 'Planned commercial tier', features: ['Unlimited branches & cashiers', 'Payment split & Inventory API', 'Telegram shift digests', 'Loyalty & cashback rules'], highlight: true },
          { name: 'Enterprise Chain', price: 'Custom', note: 'For retail chains', features: ['POS adapters (iiko / 1C / Poster)', 'Dedicated SLA & audit export', 'AI demand insights', 'Centralized multi-tenant control'], highlight: false },
        ];

  return (
    <div className="space-y-20 pb-12">
      {/* Hero Section */}
      <section className="relative overflow-hidden rounded-[2rem] border border-[var(--border-color)] bg-gradient-to-br from-[var(--bg-surface)] via-[var(--bg-surface)] to-[var(--bg-emerald-soft)] p-6 shadow-sm sm:p-10 lg:p-12">
        <div className="grid items-center gap-10 lg:grid-cols-[1.1fr_0.9fr]">
          <div className="space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--emerald)]/20 bg-[var(--bg-emerald-soft)] px-3.5 py-1.5 text-xs font-bold text-[var(--emerald)]">
              <SparklesIcon size={14} />
              <span>{t.landing.badge}</span>
            </div>

            <h1 className="text-3xl leading-[1.08] font-extrabold tracking-tight text-[var(--text-primary)] sm:text-5xl">
              {t.landing.heroTitle}
            </h1>

            <p className="max-w-xl text-base leading-relaxed text-[var(--text-secondary)] sm:text-lg">
              {t.landing.heroSub}
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              {isAuthenticated && onContinueToApp ? (
                <button type="button" onClick={onContinueToApp} className="tapora-btn-primary px-6 py-3 text-sm">
                  <WalletIcon size={17} />
                  <span>{t.landing.ctaWallet}</span>
                  <ArrowRightIcon size={16} />
                </button>
              ) : (
                <button type="button" onClick={() => setShowSignInModal(true)} className="tapora-btn-primary px-6 py-3 text-sm">
                  <WalletIcon size={17} />
                  <span>{t.landing.ctaWallet}</span>
                  <ArrowRightIcon size={16} />
                </button>
              )}
              <a href="#demo" className="tapora-btn-secondary px-5 py-3 text-sm">
                <span>{t.landing.ctaExplore}</span>
              </a>
            </div>

            {/* Direct portal pills */}
            <div className="flex flex-wrap items-center gap-2 pt-2 text-xs">
              <span className="font-semibold text-[var(--text-muted)]">Portals:</span>
              <a href="/cashier/" className="rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-1 font-semibold text-[var(--text-secondary)] transition hover:border-[var(--emerald)] hover:text-[var(--emerald)]">
                {t.workspaces.cashier}
              </a>
              <a href="/merchant/" className="rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-1 font-semibold text-[var(--text-secondary)] transition hover:border-[var(--emerald)] hover:text-[var(--emerald)]">
                {t.workspaces.merchant}
              </a>
              <a href="/admin/" className="rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-1 font-semibold text-[var(--text-secondary)] transition hover:border-[var(--emerald)] hover:text-[var(--emerald)]">
                {t.workspaces.admin}
              </a>
              <a href="/agent/" className="rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-1 font-semibold text-[var(--text-secondary)] transition hover:border-[var(--emerald)] hover:text-[var(--emerald)]">
                {t.workspaces.agent}
              </a>
            </div>
          </div>

          {/* Interactive Animated Product Demonstration */}
          <div id="demo" className="space-y-4">
            <div className="flex justify-center gap-1.5 rounded-full border border-[var(--border-color)] bg-[var(--bg-subtle)] p-1">
              {(
                [
                  { id: 'qr', label: t.landing.demoQr, icon: <QrIcon size={14} /> },
                  { id: 'nfc', label: t.landing.demoNfc, icon: <NfcIcon size={14} /> },
                  { id: 'wallet', label: t.landing.demoWallet, icon: <WalletIcon size={14} /> },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setDemoMode(tab.id)}
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-2 text-xs font-bold transition ${
                    demoMode === tab.id
                      ? 'bg-[var(--bg-surface)] text-[var(--emerald)] shadow-xs'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              ))}
            </div>

            <div className="tapora-surface relative overflow-hidden rounded-3xl p-6 shadow-xl">
              <div className="flex items-center justify-between border-b border-[var(--border-color)] pb-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[var(--emerald)]">Chorsu Market</p>
                  <p className="text-xs text-[var(--text-muted)]">Tashkent · Register 01 · Demo</p>
                </div>
                <NonFiscal compact />
              </div>

              {demoMode === 'qr' && (
                <div className="animate-fade-up flex flex-col items-center gap-4 py-5 text-center">
                  <div className="relative grid h-36 w-36 place-items-center rounded-2xl border-2 border-[var(--emerald)]/30 bg-white p-3 shadow-inner">
                    <svg viewBox="0 0 100 100" className="h-full w-full text-[#111c1a]" fill="currentColor">
                      <rect x="6" y="6" width="26" height="26" rx="4" fill="none" stroke="currentColor" strokeWidth="6" />
                      <rect x="14" y="14" width="10" height="10" rx="2" />
                      <rect x="68" y="6" width="26" height="26" rx="4" fill="none" stroke="currentColor" strokeWidth="6" />
                      <rect x="76" y="14" width="10" height="10" rx="2" />
                      <rect x="6" y="68" width="26" height="26" rx="4" fill="none" stroke="currentColor" strokeWidth="6" />
                      <rect x="14" y="76" width="10" height="10" rx="2" />
                      <rect x="42" y="10" width="8" height="8" />
                      <rect x="52" y="20" width="8" height="8" />
                      <rect x="40" y="40" width="20" height="20" rx="4" fill="#0e6b4b" />
                      <rect x="10" y="44" width="12" height="8" />
                      <rect x="68" y="44" width="12" height="8" />
                      <rect x="84" y="54" width="10" height="10" />
                      <rect x="44" y="72" width="10" height="18" />
                      <rect x="62" y="68" width="16" height="8" />
                      <rect x="74" y="82" width="18" height="10" />
                    </svg>
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-[var(--text-primary)]">/claim#t=••••••••43</p>
                    <p className="text-xs text-[var(--text-muted)]">5:00 TTL · SHA-256 Digest Verified</p>
                  </div>
                </div>
              )}

              {demoMode === 'nfc' && (
                <div className="animate-fade-up flex flex-col items-center gap-4 py-6 text-center">
                  <div className="relative flex h-32 w-32 items-center justify-center">
                    <span className="animate-pulse-ring absolute inset-0 rounded-full border-2 border-[var(--emerald)]" />
                    <span className="animate-pulse-ring absolute inset-3 rounded-full border-2 border-[var(--emerald)]" style={{ animationDelay: '0.6s' }} />
                    <div className="relative flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--emerald)] text-[#c9f27b] shadow-lg">
                      <NfcIcon size={30} />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-[var(--text-primary)]">NFC Pairing · /pair</p>
                    <p className="text-xs text-[var(--text-muted)]">Per-transaction secret + human sign-in required</p>
                  </div>
                </div>
              )}

              {demoMode === 'wallet' && (
                <div className="animate-fade-up space-y-3 py-4">
                  <div className="flex justify-between text-sm">
                    <span className="text-[var(--text-secondary)]">Non bread × 2</span>
                    <span className="tabular-nums font-semibold">{money(1_300_000)}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-[var(--text-secondary)]">Green tea × 1</span>
                    <span className="tabular-nums font-semibold">{money(2_500_000)}</span>
                  </div>
                  <div className="flex items-baseline justify-between border-t border-dashed border-[var(--border-color)] pt-3">
                    <span className="text-xs font-semibold uppercase text-[var(--text-muted)]">{t.customer.total}</span>
                    <span className="tabular-nums text-xl font-extrabold text-[var(--emerald)]">{money(3_800_000)}</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Inline Sign-in Section / Modal */}
      {showSignInModal && signInCard && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="relative w-full max-w-md space-y-3">
            <button
              type="button"
              onClick={() => setShowSignInModal(false)}
              className="tapora-btn-secondary ml-auto block text-xs"
            >
              {t.close}
            </button>
            {signInCard}
          </div>
        </div>
      )}

      {/* Quick Sign-In Banner for Pilot Evaluators */}
      {!isAuthenticated && signInCard && (
        <section className="grid items-center gap-8 rounded-3xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-6 sm:p-10 lg:grid-cols-[1fr_auto]">
          <div className="space-y-3">
            <span className="receipt-tag">{t.signIn}</span>
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">{t.landing.ctaWallet}</h2>
            <p className="max-w-lg text-sm leading-relaxed text-[var(--text-secondary)]">
              {t.customer.noReceiptsHint}
            </p>
            <div className="flex flex-wrap gap-2 text-xs text-[var(--text-muted)]">
              <span className="rounded-lg bg-[var(--bg-subtle)] px-2.5 py-1 font-mono">customer@tapora.test</span>
              <span className="rounded-lg bg-[var(--bg-subtle)] px-2.5 py-1 font-mono">cashier@tapora.test</span>
              <span className="rounded-lg bg-[var(--bg-subtle)] px-2.5 py-1 font-mono">owner@tapora.test</span>
              <span className="rounded-lg bg-[var(--bg-subtle)] px-2.5 py-1 font-mono">admin@tapora.test</span>
            </div>
          </div>
          {signInCard}
        </section>
      )}

      {/* How QR & NFC Works */}
      <section className="space-y-6">
        <div className="max-w-2xl space-y-2">
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">{t.landing.howTitle}</h2>
          <p className="text-sm text-[var(--text-secondary)]">{t.nonFiscalHint}</p>
        </div>
        <div className="grid gap-5 md:grid-cols-3">
          {t.landing.howSteps.map((step, idx) => (
            <div key={idx} className="tapora-surface rounded-3xl p-6 space-y-3">
              <div className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--bg-emerald-soft)] text-[var(--emerald)]">
                {idx === 0 ? <TerminalIcon size={20} /> : idx === 1 ? <QrIcon size={20} /> : <WalletIcon size={20} />}
              </div>
              <h3 className="text-base font-bold text-[var(--text-primary)]">{step.title}</h3>
              <p className="text-sm leading-relaxed text-[var(--text-secondary)]">{step.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* B2C and B2B Bento Showcase */}
      <section className="grid gap-6 lg:grid-cols-2">
        <div className="tapora-surface rounded-3xl p-6 sm:p-8 space-y-5">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--bg-emerald-soft)] text-[var(--emerald)]">
              <ReceiptIcon size={22} />
            </span>
            <div>
              <h2 className="text-xl font-bold">{t.landing.b2cTitle}</h2>
              <p className="text-xs text-[var(--text-secondary)]">{t.landing.b2cSub}</p>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              { icon: <ChartIcon size={16} />, label: t.customer.analytics },
              { icon: <ShieldIcon size={16} />, label: t.customer.warranties },
              { icon: <TagIcon size={16} />, label: t.customer.prices },
              { icon: <LeafIcon size={16} />, label: t.customer.eco },
            ].map((feat) => (
              <div key={feat.label} className="tapora-subtle flex items-center gap-2.5 rounded-2xl px-4 py-3 text-sm font-semibold">
                <span className="text-[var(--emerald)]">{feat.icon}</span>
                <span>{feat.label}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="tapora-surface rounded-3xl p-6 sm:p-8 space-y-5">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--bg-mint-soft)] text-[var(--emerald)]">
              <StoreIcon size={22} />
            </span>
            <div>
              <h2 className="text-xl font-bold">{t.landing.b2bTitle}</h2>
              <p className="text-xs text-[var(--text-secondary)]">{t.landing.b2bSub}</p>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              { icon: <ChartIcon size={16} />, label: t.merchant.revenue },
              { icon: <TerminalIcon size={16} />, label: t.merchant.branches },
              { icon: <ReceiptIcon size={16} />, label: t.merchant.transactions },
              { icon: <SparklesIcon size={16} />, label: t.merchant.telegram },
            ].map((feat) => (
              <div key={feat.label} className="tapora-subtle flex items-center gap-2.5 rounded-2xl px-4 py-3 text-sm font-semibold">
                <span className="text-[var(--emerald)]">{feat.icon}</span>
                <span>{feat.label}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section className="space-y-6">
        <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">{t.landing.pricingTitle}</h2>
        <div className="grid gap-5 md:grid-cols-3">
          {pricing.map((tier) => (
            <div
              key={tier.name}
              className={`rounded-3xl border p-6 space-y-4 ${
                tier.highlight
                  ? 'border-[var(--emerald)] bg-gradient-to-b from-[var(--bg-emerald-soft)] to-[var(--bg-surface)] shadow-md'
                  : 'tapora-surface'
              }`}
            >
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[var(--emerald)]">{tier.note}</p>
                <h3 className="mt-1 text-xl font-bold">{tier.name}</h3>
                <p className="tabular-nums mt-2 text-2xl font-extrabold text-[var(--text-primary)]">{tier.price}</p>
              </div>
              <ul className="space-y-2 text-sm text-[var(--text-secondary)]">
                {tier.features.map((f) => (
                  <li key={f} className="flex items-center gap-2">
                    <CheckIcon size={15} className="text-[var(--emerald)]" />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      {/* FAQ */}
      <section className="space-y-5">
        <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">{t.landing.faqTitle}</h2>
        <div className="space-y-3">
          {faqs.map((faq, idx) => {
            const open = openFaq === idx;
            return (
              <div key={faq.q} className="tapora-surface overflow-hidden rounded-2xl">
                <button
                  type="button"
                  onClick={() => setOpenFaq(open ? -1 : idx)}
                  className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-sm font-bold text-[var(--text-primary)] sm:text-base"
                >
                  <span>{faq.q}</span>
                  <ChevronDownIcon size={18} className={`transition-transform ${open ? 'rotate-180 text-[var(--emerald)]' : ''}`} />
                </button>
                {open && (
                  <div className="border-t border-[var(--border-color)] px-5 py-4 text-sm leading-relaxed text-[var(--text-secondary)]">
                    {faq.a}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
