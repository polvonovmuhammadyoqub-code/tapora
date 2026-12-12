import { useState, type ReactNode } from 'react';
import { useI18n } from '@tapora/shared/i18n';
import {
  AlertCircleIcon, ArrowRightIcon, ChevronDownIcon, FileTextIcon, NfcIcon,
  ReceiptIcon, ScanIcon, SearchIcon, ShieldIcon, StoreIcon, TrashIcon, UsersIcon,
  WalletIcon, XIcon,
} from '@tapora/shared/icons';
import { LanguageSwitch, TaporaMark, ThemeToggle } from '@tapora/shared/ui';
import heroDesktopImg from './assets/hero-desktop.jpg';
import heroMobileImg from './assets/hero-mobile.jpg';
import problemPaperImg from './assets/problem-paper.webp';
import problemPaperSmallImg from './assets/problem-paper-small.webp';
import { HowItWorksSection } from './HowItWorksSection';
import { landingExperienceCopy } from './LandingExperienceCopy';
import { TaporaNfcSections } from './TaporaNfcSections';
import './landing-experience.css';
import {
  BusinessShowcase, ComparisonSection, CustomerAppShowcase,
  InteractiveProductDemo, useRevealRef,
} from './LandingSections';

const paperImpact = {
  uz: {
    title: 'Qog‘oz cheklar — milliardlab yashirin xarajat.',
    intro: '2025-yilda O‘zbekistonda onlayn kassalar orqali 1,3 milliarddan ortiq chek rasmiylashtirilgan. Qog‘ozga bog‘liqlik biznes va xaridor uchun ortiqcha xarajat va chiqindi keltiradi.',
    stats: [['1,3 mlrd+', '2025-yilda rasmiylashtirilgan cheklar'], ['35,7 mlrd so‘m', 'Qog‘oz xarajati ssenariysi'], ['749 tonna', 'Termoqog‘oz sarfi ssenariysi'], ['195 000 km', 'Chek lentasi uzunligi ssenariysi']],
    note: 'Hisob-kitob: 1,3 mlrd chek to‘liq qog‘ozda chiqarilgan deb faraz qilinadi; 15 sm × 80 mm, 48 g/m², 6 × 60 m rulon uchun 65 900 so‘m. Haqiqiy bosma cheklar ulushi va chiqindi hajmi noma’lum. Bu amaldagi xarajat emas, namunaviy ssenariy.',
    recycling: 'Termoqog‘ozni oddiy makulaturaga qo‘shish tavsiya etilmaydi.',
    sources: 'Manbalar:', fiscal: 'Fiskal statistika', paper: 'Qog‘oz narxi', ecology: 'Ekologik tavsiyalar',
  },
  ru: {
    title: 'Бумажные чеки — скрытые расходы на миллиарды.',
    intro: 'В 2025 году в Узбекистане онлайн-кассы оформили более 1,3 млрд чеков. Бумажные чеки создают дополнительные расходы и отходы.',
    stats: [['1,3 млрд+', 'Чеков оформлено в 2025 году'], ['35,7 млрд сумов', 'Сценарий затрат на бумагу'], ['749 тонн', 'Сценарий расхода термобумаги'], ['195 000 км', 'Расчётная длина чековой ленты']],
    note: 'Расчёт при печати всех 1,3 млрд чеков: 15 см × 80 мм, 48 г/м², 65 900 сумов за 6 рулонов по 60 м. Фактическая доля печатных чеков и объём отходов неизвестны. Это сценарий, а не измеренные расходы.',
    recycling: 'Термочеки не рекомендуется сдавать вместе с обычной макулатурой.',
    sources: 'Источники:', fiscal: 'Фискальная статистика', paper: 'Цена бумаги', ecology: 'Экологические рекомендации',
  },
  en: {
    title: 'Paper receipts — billions in hidden costs.',
    intro: 'In 2025, online cash registers in Uzbekistan recorded more than 1.3 billion receipts. Reliance on paper creates additional costs and waste.',
    stats: [['1.3 billion+', 'Receipts recorded in 2025'], ['35.7 billion UZS', 'Illustrative paper cost'], ['749 tonnes', 'Illustrative thermal paper use'], ['195,000 km', 'Illustrative receipt tape length']],
    note: 'Scenario assuming all 1.3 billion receipts are printed: 15 cm × 80 mm, 48 g/m², UZS 65,900 per six 60 m rolls. The actual printed share and waste volume are unknown. These are estimates, not measured costs.',
    recycling: 'Thermal receipts are not recommended for ordinary paper recycling.',
    sources: 'Sources:', fiscal: 'Fiscal statistics', paper: 'Paper price', ecology: 'Recycling guidance',
  },
} as const;

export function LandingPage({
  signInCard,
  onContinueToApp,
  isAuthenticated = false,
}: {
  signInCard?: ReactNode;
  onContinueToApp?: () => void;
  isAuthenticated?: boolean;
}) {
  const { t, lang, money } = useI18n();
  const experience = landingExperienceCopy[lang];
  const [openFaq, setOpenFaq] = useState<number>(0);
  const [showSignInModal, setShowSignInModal] = useState(false);

  const problemReveal = useRevealRef();
  const solutionReveal = useRevealRef();
  const faqReveal = useRevealRef();
  const finalReveal = useRevealRef();

  const problemIcons = [
    <AlertCircleIcon size={18} key="a" />,
    <FileTextIcon size={18} key="f" />,
    <ReceiptIcon size={18} key="r" />,
    <SearchIcon size={18} key="s" />,
    <TrashIcon size={18} key="t" />,
  ];

  function openWalletAction() {
    if (isAuthenticated && onContinueToApp) {
      onContinueToApp();
    } else {
      setShowSignInModal(true);
    }
  }

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* SECTION 1 — FULL-SCREEN CINEMATIC HERO */}
      <section className="relative flex min-h-[100dvh] flex-col justify-between overflow-hidden bg-[#071B16] text-[#F7F5EF]">
        {/* Responsive Cinematic Photography */}
        <picture className="pointer-events-none absolute inset-x-0 top-0 h-[56dvh] md:inset-0 md:h-full">
          <source media="(min-width: 768px)" srcSet={heroDesktopImg} />
          <img
            src={heroMobileImg}
            alt="Customer tapping a smartphone near an NFC receipt terminal"
            className="h-full w-full object-cover object-[center_26%] md:object-center"
          />
        </picture>

        {/* Atmospheric Obsidian-Emerald Scrims */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#071B16]/75 via-[#071B16]/10 via-32% to-[#071B16] to-54% md:bg-gradient-to-r md:from-[#071B16]/95 md:via-[#071B16]/72 md:to-[#071B16]/20"
        />

        {/* Top Navigation Bar inside Hero */}
        <header className="relative z-10 mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-x-2 px-4 pt-4 sm:px-8 sm:pt-6">
          <a href="/" className="inline-flex min-h-[44px] items-center gap-2.5">
            <TaporaMark size={32} />
            <div className="leading-tight">
              <span className="block text-sm font-extrabold tracking-[0.22em] text-[#F7F5EF]">TAPORA</span>
              <span className="hidden text-[10px] font-medium tracking-wide text-[#DCC18A] sm:block">
                {t.brandSubtitle}
              </span>
            </div>
          </a>

          <nav className="tapora-landing-jumps order-last flex basis-full flex-wrap items-center gap-x-1 md:order-none md:basis-auto"
            aria-label={experience.navigation}>
            <a href="#how-it-works">{experience.how}</a>
            <a href="#pricing">{experience.pricing}</a>
            <a href="#business">{experience.business}</a>
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <LanguageSwitch dark />
            <ThemeToggle dark />
          </div>
        </header>

        {/* Hero Main Content */}
        <div className="relative z-10 mx-auto flex w-full max-w-7xl flex-1 flex-col justify-end px-4 pt-56 pb-4 sm:px-8 md:justify-center md:pt-12 md:pb-12">
          <div className="max-w-lg space-y-4 md:space-y-6">
            {/* Mobile centered Tapora brand subtitle matching mockup */}
            <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-[#DCC18A]">
              <span className="h-px w-6 bg-[#DCC18A]/50" />
              <span>{t.brandSubtitle}</span>
            </div>

            <h1 className="text-[1.75rem] leading-[1.1] font-extrabold tracking-tight text-[#F7F5EF] sm:text-5xl">
              {t.landing.heroHeadline}
            </h1>

            <p className="text-sm leading-relaxed text-[#F7F5EF]/80 sm:text-base">
              {t.landing.heroSub}
            </p>

            {/* Workspace and isolated demo navigation */}
            <nav aria-label="Tapora Workspaces" className="flex flex-col gap-2.5 pt-1">
              <button
                type="button"
                onClick={openWalletAction}
                className="group flex min-h-[54px] w-full items-center justify-between rounded-full border border-[#34D399]/50 bg-gradient-to-r from-[#065F46] via-[#10B981]/85 to-[#065F46] px-5 py-3 text-left text-base font-bold text-[#F7F5EF] shadow-[0_14px_34px_-10px_rgba(16,185,129,0.55)] transition duration-200 hover:brightness-110 active:scale-[0.985]"
              >
                <span className="flex items-center gap-3.5">
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-white/15 text-[#DCC18A]">
                    <WalletIcon size={20} />
                  </span>
                  <span>{t.workspaces.receipts}</span>
                </span>
                <ArrowRightIcon size={19} className="transition-transform group-hover:translate-x-1" />
              </button>

              {(
                [
                  { href: '/cashier/', label: t.workspaces.cashier, icon: <ScanIcon size={19} /> },
                  { href: '/merchant/', label: t.workspaces.merchant, icon: <StoreIcon size={19} /> },
                  { href: '/admin/', label: t.workspaces.admin, icon: <ShieldIcon size={19} /> },
                  { href: '/agent/', label: t.workspaces.agent, icon: <UsersIcon size={19} /> },
                  { href: 'https://tapora-demo-market.onrender.com/demo-pos', label: ({ uz: 'Tapora Market — test doʻkon', ru: 'Tapora Market — тестовый магазин', en: 'Tapora Market — test store' })[lang], icon: <StoreIcon size={19} /> },
                  { href: 'https://tapora-demo-market.onrender.com/demo-pos/tap/demo-terminal', label: ({ uz: 'Test NFC — raqamli chek', ru: 'Тест NFC — цифровой чек', en: 'Test NFC — digital receipt' })[lang], icon: <NfcIcon size={19} /> },
                ] as const
              ).map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  className="group flex min-h-[52px] w-full items-center justify-between rounded-full border border-white/15 bg-[#071B16]/55 px-5 py-2.5 text-sm font-semibold text-[#F7F5EF] backdrop-blur-xl transition duration-200 hover:border-[#DCC18A]/50 hover:bg-[#0C251E]/80 active:scale-[0.985]"
                >
                  <span className="flex items-center gap-3.5">
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-white/8 text-[#DCC18A]">
                      {item.icon}
                    </span>
                    <span>{item.label}</span>
                  </span>
                  <ArrowRightIcon size={16} className="text-[#F7F5EF]/50 transition-transform group-hover:translate-x-1 group-hover:text-[#DCC18A]" />
                </a>
              ))}
            </nav>
          </div>
        </div>

        {/* Scroll Indicator */}
        <div className="relative z-10 flex justify-center pb-5">
          <a
            href="#problem"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-white/15 bg-white/5 px-4 py-1.5 text-xs font-medium text-[#F7F5EF]/80 backdrop-blur-md transition hover:border-[#34D399]/50 hover:text-white"
          >
            <span>{t.landing.scrollHint}</span>
            <ChevronDownIcon size={15} className="animate-bounce" />
          </a>
        </div>
      </section>

      {/* Sign-In Modal */}
      {showSignInModal && signInCard && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#071B16]/75 p-4 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
        >
          <div className="relative w-full max-w-md space-y-3 animate-fade-up">
            <button
              type="button"
              onClick={() => setShowSignInModal(false)}
              aria-label={t.close}
              className="ml-auto flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-[#071B16]/90 text-[#F7F5EF] shadow-lg transition hover:border-[#34D399]"
            >
              <XIcon size={18} />
            </button>
            {signInCard}
          </div>
        </div>
      )}

      {/* SECTION 2 — THE PROBLEM */}
      <section
        id="problem"
        ref={problemReveal.ref}
        className={`reveal-section ${problemReveal.visible ? 'is-visible' : ''} mx-auto max-w-7xl px-4 py-16 sm:px-8 sm:py-24`}
      >
        <div className="grid items-center gap-10 lg:grid-cols-[0.95fr_1.05fr]">
          <div className="overflow-hidden rounded-[2rem] border border-[var(--border-color)] shadow-xl">
            <img
              src={problemPaperImg}
              srcSet={problemPaperSmallImg + ' 640w, ' + problemPaperImg + ' 1216w'}
              sizes="(min-width: 1280px) 600px, (min-width: 768px) 47vw, 94vw"
              decoding="async"
              alt={experience.problemAlt}
              width={1216} height={896}
              className="aspect-[16/11] w-full object-cover"
              loading="lazy"
            />
          </div>

          <div className="space-y-6">
            <div className="space-y-3">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-warn-soft)] px-3 py-1 text-xs font-bold text-amber-800 dark:text-amber-300">
                {t.landing.problemBadge}
              </span>
              <h2 className="text-3xl font-extrabold tracking-tight text-[var(--text-primary)] sm:text-4xl">
                {paperImpact[lang].title}
              </h2>
              <p className="text-base leading-relaxed text-[var(--text-secondary)]">
                {paperImpact[lang].intro}
              </p>
            </div>

            <div className="space-y-3">
              {t.landing.problemPoints.map((pt, idx) => (
                <div key={pt.title} className="tapora-surface flex items-start gap-3.5 rounded-2xl p-4">
                  <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-subtle)] text-[var(--emerald)] dark:text-[var(--mint)]">
                    {problemIcons[idx % problemIcons.length]}
                  </span>
                  <div>
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">{pt.title}</h3>
                    <p className="mt-0.5 text-xs leading-relaxed text-[var(--text-secondary)]">{pt.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="mt-10 rounded-[2rem] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 sm:p-8">
          <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2 lg:grid-cols-4">
            {paperImpact[lang].stats.map(([value, label]) => (
              <div key={label} className="min-w-0 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-subtle)] p-4">
                <p className="break-words text-2xl font-extrabold tracking-tight text-[var(--emerald)] dark:text-[var(--mint)] sm:text-3xl">{value}</p>
                <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">{label}</p>
              </div>
            ))}
          </div>
          <p className="mt-5 text-sm font-semibold text-[var(--text-primary)]">{paperImpact[lang].recycling}</p>
          <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">{paperImpact[lang].note}</p>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-[var(--text-secondary)]">
            <span>{paperImpact[lang].sources}</span>
            <a className="underline underline-offset-4" href="https://t.me/s/fiskaltahlil/1411" target="_blank" rel="noopener noreferrer">{paperImpact[lang].fiscal}</a>
            <a className="underline underline-offset-4" href="https://bigmart.uz/uz" target="_blank" rel="noopener noreferrer">{paperImpact[lang].paper}</a>
            <a className="underline underline-offset-4" href="https://www.pca.state.mn.us/business-with-us/bpa-and-bps-in-thermal-paper" target="_blank" rel="noopener noreferrer">{paperImpact[lang].ecology}</a>
          </div>
        </div>
      </section>

      {/* SECTION 3 — THE SOLUTION */}
      <section
        ref={solutionReveal.ref}
        className={`reveal-section ${solutionReveal.visible ? 'is-visible' : ''} mx-auto max-w-7xl px-4 py-16 sm:px-8 sm:py-24`}
      >
        <div className="grid items-center gap-10 lg:grid-cols-2">
          <div className="space-y-6">
            <div className="space-y-3">
              <span className="receipt-tag">{t.landing.solutionBadge}</span>
              <h2 className="text-3xl font-extrabold tracking-tight text-[var(--text-primary)] sm:text-4xl">
                {t.landing.solutionTitle}
              </h2>
              <p className="text-base leading-relaxed text-[var(--text-secondary)]">
                {t.landing.solutionSub}
              </p>
            </div>

            <div className="space-y-4">
              {t.landing.solutionSteps.map((step) => (
                <div key={step.num} className="tapora-surface flex items-start gap-4 rounded-3xl p-5">
                  <span className="tabular-nums inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#10B981] to-[#065F46] text-sm font-extrabold text-[#F7F5EF]">
                    {step.num}
                  </span>
                  <div className="space-y-1">
                    <h3 className="text-base font-bold text-[var(--text-primary)]">{step.title}</h3>
                    <p className="text-sm leading-relaxed text-[var(--text-secondary)]">{step.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Realistic Smartphone + NFC Device Composition */}
          <div className="relative mx-auto flex w-full max-w-md flex-col items-center justify-center rounded-[2.25rem] border border-[var(--border-color)] bg-gradient-to-br from-[#071B16] to-[#065F46]/90 p-8 text-[#F7F5EF] shadow-2xl">
            <div className="animate-float-slow w-full max-w-[270px] rounded-[2rem] border border-white/20 bg-[#F7F5EF] p-5 text-[#071B16] shadow-2xl">
              <div className="flex items-center justify-between border-b border-[#071B16]/10 pb-3">
                <div className="flex items-center gap-2">
                  <TaporaMark size={22} />
                  <span className="text-xs font-extrabold tracking-widest">TAPORA</span>
                </div>
                <span className="rounded-full bg-[#10B981]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#065F46]">
                  NFC · QR
                </span>
              </div>
              <div className="mt-4 space-y-2 text-xs">
                <p className="font-bold text-sm">Chorsu Market</p>
                <div className="flex justify-between text-[#2F4840]">
                  <span>Non bread × 2</span>
                  <span className="tabular-nums font-semibold">{money(1_300_000)}</span>
                </div>
                <div className="flex justify-between text-[#2F4840]">
                  <span>Green tea × 1</span>
                  <span className="tabular-nums font-semibold">{money(2_500_000)}</span>
                </div>
                <div className="flex items-baseline justify-between border-t border-dashed border-[#071B16]/20 pt-2.5">
                  <span className="text-[11px] font-bold uppercase text-[#5C726A]">{t.customer.total}</span>
                  <span className="tabular-nums text-lg font-extrabold text-[#065F46]">{money(3_800_000)}</span>
                </div>
              </div>
            </div>

            <div className="mt-6 flex items-center gap-3 rounded-full border border-[#34D399]/30 bg-white/10 px-4 py-2 text-xs font-semibold backdrop-blur-md">
              <NfcIcon size={16} className="text-[#34D399]" />
              <span>NFC + QR · 5 min TTL · SHA-256</span>
            </div>
          </div>
        </div>
      </section>

      <HowItWorksSection />

      {/* SECTION 4 — INTERACTIVE PRODUCT DEMONSTRATION */}
      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-8">
        <InteractiveProductDemo />
      </section>

      {/* SECTION 5 — FOR CUSTOMERS */}
      <CustomerAppShowcase />

      {/* SECTION 6 — FOR BUSINESSES */}
      <BusinessShowcase />

      {/* SECTION 7 — TRADITIONAL RECEIPTS VS TAPORA */}
      <ComparisonSection />

      {/* SECTION 8 — FAQ */}
      <section
        ref={faqReveal.ref}
        className={`reveal-section ${faqReveal.visible ? 'is-visible' : ''} mx-auto max-w-4xl px-4 py-16 sm:px-8 sm:py-24`}
      >
        <div className="mb-10 text-center space-y-3">
          <span className="receipt-tag">{t.landing.faqBadge}</span>
          <h2 className="text-3xl font-extrabold tracking-tight text-[var(--text-primary)] sm:text-4xl">
            {t.landing.faqTitle}
          </h2>
        </div>

        <div className="space-y-3">
          {t.landing.faqs.map((faq, idx) => {
            const open = openFaq === idx;
            return (
              <div key={faq.q} className="tapora-surface overflow-hidden rounded-3xl transition">
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setOpenFaq(open ? -1 : idx)}
                  className="flex min-h-[58px] w-full items-center justify-between gap-4 px-6 py-4 text-left text-sm font-bold text-[var(--text-primary)] sm:text-base"
                >
                  <span>{faq.q}</span>
                  <ChevronDownIcon
                    size={18}
                    className={`shrink-0 transition-transform duration-200 ${open ? 'rotate-180 text-[var(--emerald-bright)]' : 'text-[var(--text-muted)]'}`}
                  />
                </button>
                {open && (
                  <div className="animate-fade-up border-t border-[var(--border-color)] px-6 py-4 text-sm leading-relaxed text-[var(--text-secondary)]">
                    {faq.a}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <TaporaNfcSections />

      {/* SECTION 9 — FINAL CTA + CLEAN PROFESSIONAL FOOTER */}
      <section
        ref={finalReveal.ref}
        className={`reveal-section ${finalReveal.visible ? 'is-visible' : ''} mx-auto max-w-7xl px-4 pb-16 sm:px-8`}
      >
        <div className="tapora-hero-card relative overflow-hidden rounded-[2.5rem] px-6 py-14 text-center sm:px-12 sm:py-20">
          <div className="mx-auto max-w-2xl space-y-5">
            <div className="mx-auto flex w-fit items-center gap-2 rounded-full border border-[#DCC18A]/30 bg-white/10 px-4 py-1.5 text-xs font-semibold text-[#DCC18A]">
              <TaporaMark size={18} />
              <span>TAPORA</span>
            </div>
            <h2 className="text-3xl font-extrabold tracking-tight text-[#F7F5EF] sm:text-5xl">
              {t.landing.finalTitle}
            </h2>
            <p className="text-sm leading-relaxed text-[#F7F5EF]/80 sm:text-base">
              {t.landing.finalSub}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={openWalletAction}
                className="tapora-btn-primary px-7 py-3 text-sm"
              >
                <WalletIcon size={17} />
                <span>{t.landing.finalWalletBtn}</span>
                <ArrowRightIcon size={16} />
              </button>
              <a
                href="/merchant/"
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-white/25 bg-white/10 px-6 py-3 text-sm font-semibold text-[#F7F5EF] backdrop-blur-md transition hover:border-[#DCC18A] hover:bg-white/15"
              >
                <StoreIcon size={17} className="text-[#DCC18A]" />
                <span>{t.landing.finalBusinessBtn}</span>
              </a>
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-[var(--border-color)] bg-[var(--bg-surface)]/70">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-8 text-xs text-[var(--text-muted)] sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <TaporaMark size={20} />
              <span className="font-extrabold tracking-[0.2em] text-[var(--text-primary)]">TAPORA</span>
              <span>·</span>
              <span>{t.brandTagline}</span>
            </div>
            <p className="max-w-xl text-[11px]">{t.nonFiscalHint}</p>
          </div>
          <div className="flex items-center gap-2">
            <LanguageSwitch />
            <ThemeToggle />
          </div>
        </div>
      </footer>
    </div>
  );
}
