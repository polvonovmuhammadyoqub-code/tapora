import { useEffect, useState, type ReactNode } from 'react';
import { useI18n } from '@tapora/shared/i18n';
import {
  AlertCircleIcon, ArrowRightIcon, CheckIcon, ChevronDownIcon, FileTextIcon, ReceiptIcon,
  SearchIcon, StoreIcon, TrashIcon, WalletIcon, XIcon,
} from '@tapora/shared/icons';
import { LanguageSwitch, TaporaMark, ThemeToggle } from '@tapora/shared/ui';
import problemPaperImg from './assets/problem-paper.webp';
import problemPaperSmallImg from './assets/problem-paper-small.webp';
import { HeroDevice, HowItWorksSection } from './HowItWorksSection';
import { landingExperienceCopy } from './LandingExperienceCopy';
import { TaporaNfcSections } from './TaporaNfcSections';
import './landing-experience.css';
import {
  BusinessShowcase, ComparisonSection, CustomerAppShowcase,
  InteractiveProductDemo, useRevealRef,
} from './LandingSections';

export function LandingPage({
  signInCard,
  onContinueToApp,
  isAuthenticated = false,
}: {
  signInCard?: ReactNode;
  onContinueToApp?: () => void;
  isAuthenticated?: boolean;
}) {
  const { t, lang } = useI18n();
  const experience = landingExperienceCopy[lang];
  const [openFaq, setOpenFaq] = useState<number>(0);
  const [showSignInModal, setShowSignInModal] = useState(false);

  const problemReveal = useRevealRef();
  const faqReveal = useRevealRef();
  const finalReveal = useRevealRef();

  const problemIcons = [
    <AlertCircleIcon size={18} key="a" />,
    <FileTextIcon size={18} key="f" />,
    <ReceiptIcon size={18} key="r" />,
    <SearchIcon size={18} key="s" />,
    <TrashIcon size={18} key="t" />,
  ];

  useEffect(() => {
    if (!showSignInModal) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setShowSignInModal(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showSignInModal]);

  function openWalletAction() {
    if (isAuthenticated && onContinueToApp) {
      onContinueToApp();
    } else {
      setShowSignInModal(true);
    }
  }

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* HERO */}
      <section className="tapora-hero relative overflow-hidden text-[#F7F5EF]">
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

        <div className="relative mx-auto grid w-full max-w-7xl items-center gap-x-10 px-4 pt-10 sm:px-8 lg:grid-cols-[1.02fr_.98fr] lg:pt-4">
          <div className="max-w-xl lg:py-16">
            <p className="text-sm font-semibold text-[#DCC18A]">{experience.pilot}</p>
            <h1 className="mt-4 text-[2.6rem] leading-[1.04] font-extrabold tracking-[-.035em] text-balance sm:text-6xl">
              {t.landing.heroHeadline}
            </h1>
            <p className="mt-5 max-w-md text-base leading-relaxed text-[#F7F5EF]/80 sm:text-lg">{t.landing.heroSub}</p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <button type="button" onClick={openWalletAction} className="tapora-btn-primary !min-h-[52px] !px-7 !text-base">
                <WalletIcon size={19} />{experience.openWallet}
              </button>
              <a href="#connect" className="tapora-btn-on-dark !min-h-[52px] !px-7 !text-base">
                <StoreIcon size={19} />{experience.connectStore}
              </a>
            </div>
            <ul className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-sm text-[#F7F5EF]/75">
              {experience.facts.map((fact) => <li key={fact} className="inline-flex items-center gap-1.5">
                <CheckIcon size={15} className="shrink-0 text-[#34D399]" />{fact}
              </li>)}
            </ul>
          </div>
          <HeroDevice />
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

      {/* THE PROBLEM */}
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
                {t.landing.problemTitle}
              </h2>
              <p className="text-base leading-relaxed text-[var(--text-secondary)]">
                {t.landing.problemSub}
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
      </section>

      <HowItWorksSection />

      {/* INTERACTIVE PRODUCT DEMONSTRATION */}
      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-8">
        <InteractiveProductDemo />
        <div className="mt-6 flex flex-col gap-5 rounded-[2rem] border border-[var(--border-color)] bg-[var(--bg-surface)] p-6 sm:p-8 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-xl">
            <h3 className="text-xl font-bold tracking-tight">{experience.liveTitle}</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-secondary)]">{experience.liveBody}</p>
          </div>
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <a className="tapora-btn-primary shrink-0" href="https://tapora-demo-market.onrender.com/demo-pos">{experience.liveTill}</a>
            <a className="tapora-btn-secondary shrink-0" href="https://tapora-demo-market.onrender.com/demo-pos/tap/demo-terminal">{experience.livePhone}</a>
          </div>
        </div>
      </section>

      {/* FOR CUSTOMERS */}
      <CustomerAppShowcase />

      {/* FOR BUSINESSES */}
      <BusinessShowcase />

      {/* TRADITIONAL RECEIPTS VS TAPORA */}
      <ComparisonSection />

      <TaporaNfcSections />

      {/* FAQ */}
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

      {/* FINAL CTA + CLEAN PROFESSIONAL FOOTER */}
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
                <span>{experience.openWallet}</span>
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
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 px-4 pb-8 text-xs text-[var(--text-muted)] sm:px-8">
          <nav aria-label="Tapora Workspaces" className="flex flex-wrap items-center gap-x-5">
            <span className="basis-full font-semibold text-[var(--text-secondary)] sm:basis-auto">{experience.staff}</span>
            {([
              ['/cashier/', t.workspaces.cashier], ['/merchant/', t.workspaces.merchant],
              ['/admin/', t.workspaces.admin], ['/agent/', t.workspaces.agent],
            ] as const).map(([href, name]) => <a key={href} href={href}
              className="inline-flex min-h-[44px] items-center font-medium transition hover:text-[var(--emerald)]">{name}</a>)}
          </nav>
          <a href="/privacy" className="inline-flex min-h-[44px] items-center font-medium transition hover:text-[var(--emerald)]">{experience.privacy}</a>
        </div>
      </footer>
    </div>
  );
}
