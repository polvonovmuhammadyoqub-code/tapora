import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@tapora/shared/i18n';
import {
  ArrowRightIcon, ChartIcon, CheckCircleIcon, CheckIcon, DownloadIcon, GiftIcon,
  HomeIcon, NfcIcon, QrIcon, ReceiptIcon, SearchIcon, ShieldIcon, SmartphoneIcon,
  SparklesIcon, StoreIcon, TagIcon, TrendingUpIcon, UserIcon, UsersIcon, WalletIcon,
  ZapIcon,
} from '@tapora/shared/icons';
import { landingExperienceCopy } from './LandingExperienceCopy';
import { NonFiscal, SimulatedBadge, TaporaMark } from '@tapora/shared/ui';

export function useRevealRef() {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.14 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return { ref, visible };
}

export function InteractiveProductDemo() {
  const { t, lang, money, label } = useI18n();
  const copy = landingExperienceCopy[lang];
  const { ref, visible } = useRevealRef();
  const [mode, setMode] = useState<'nfc' | 'qr'>('nfc');
  const [stage, setStage] = useState<0 | 1 | 2 | 3>(0);
  const autoPlayed = useRef(false);
  const timersRef = useRef<number[]>([]);

  function clearTimers() {
    for (const id of timersRef.current) window.clearTimeout(id);
    timersRef.current = [];
  }

  function runSequence() {
    clearTimers();
    setStage(1);
    timersRef.current.push(
      window.setTimeout(() => setStage(2), 750),
      window.setTimeout(() => setStage(3), 1650),
    );
  }

  useEffect(() => {
    if (visible && !autoPlayed.current) {
      autoPlayed.current = true;
      const t0 = window.setTimeout(() => runSequence(), 350);
      return () => {
        window.clearTimeout(t0);
        clearTimers();
      };
    }
    return undefined;
  }, [visible]);

  useEffect(() => () => clearTimers(), []);

  function switchMode(next: 'nfc' | 'qr') {
    setMode(next);
    setStage(0);
    window.setTimeout(() => runSequence(), 120);
  }

  const stageLabel =
    stage === 0
      ? t.landing.demoStepIdle
      : stage === 1
        ? t.landing.demoStepConnecting
        : stage === 2
          ? t.landing.demoStepConfirmed
          : t.landing.demoStepWallet;

  return (
    <div
      ref={ref}
      id="demo"
      className={`reveal-section ${visible ? 'is-visible' : ''} rounded-[2.25rem] border border-[var(--border-color)] bg-gradient-to-br from-[#071B16] via-[#09241D] to-[#065F46]/90 p-5 text-[#F7F5EF] shadow-2xl sm:p-8 lg:p-10`}
    >
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-6">
        <div className="space-y-2">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#DCC18A]/35 bg-[#DCC18A]/10 px-3.5 py-1 text-xs font-bold text-[#DCC18A]">
            <SparklesIcon size={13} />
            {t.landing.demoBadge}
          </span>
          <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{t.landing.demoTitle}</h2>
          <p className="max-w-2xl text-sm text-[#F7F5EF]/75">{t.landing.demoSub}</p>
        </div>

        <div className="grid w-full grid-cols-2 gap-1 rounded-full border border-white/15 bg-white/5 p-1 sm:w-auto sm:gap-2">
          <button
            type="button"
            onClick={() => switchMode('nfc')}
            className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-full px-2 sm:px-4 text-xs font-bold transition ${
              mode === 'nfc' ? 'bg-[#10B981] text-[#071B16] shadow-md' : 'text-[#F7F5EF]/80 hover:text-white'
            }`}
          >
            <NfcIcon size={15} />
            <span>{t.landing.demoNfcMode}</span>
          </button>
          <button
            type="button"
            onClick={() => switchMode('qr')}
            className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-full px-2 sm:px-4 text-xs font-bold transition ${
              mode === 'qr' ? 'bg-[#10B981] text-[#071B16] shadow-md' : 'text-[#F7F5EF]/80 hover:text-white'
            }`}
          >
            <QrIcon size={15} />
            <span>{t.landing.demoQrMode}</span>
          </button>
        </div>
      </div>

      {/* 3-Column Visual Simulator: Terminal -> Phone -> Wallet */}
      <div className="mt-8 grid items-center gap-6 lg:grid-cols-3">
        {/* 1. NFC / QR Terminal */}
        <div className="rounded-3xl border border-white/12 bg-black/30 p-6 backdrop-blur-md">
          <div className="flex items-center justify-between text-xs text-[#F7F5EF]/70">
            <span className="font-semibold text-[#DCC18A]">{t.landing.demoTerminalLabel}</span>
            <span className="tabular-nums font-mono">05:00</span>
          </div>

          <div className="my-6 flex flex-col items-center justify-center">
            {mode === 'nfc' ? (
              <div className="relative flex h-36 w-36 items-center justify-center">
                <span className={`absolute inset-0 rounded-full border-2 border-[#34D399]/50 ${stage >= 1 ? 'animate-pulse-ring' : ''}`} />
                <span className={`absolute inset-4 rounded-full border-2 border-[#10B981]/60 ${stage >= 1 ? 'animate-pulse-ring' : ''}`} style={{ animationDelay: '0.45s' }} />
                <div className="relative flex h-20 w-20 items-center justify-center rounded-3xl border border-[#34D399]/40 bg-gradient-to-br from-[#10B981] to-[#065F46] text-[#F7F5EF] shadow-lg">
                  <NfcIcon size={34} />
                </div>
              </div>
            ) : (
              <div className="flex h-36 w-36 items-center justify-center rounded-2xl border border-[#34D399]/40 bg-white p-3 shadow-lg">
                <svg viewBox="0 0 100 100" className="h-full w-full text-[#071B16]" fill="currentColor" aria-hidden="true">
                  <rect x="6" y="6" width="26" height="26" rx="4" fill="none" stroke="currentColor" strokeWidth="6" />
                  <rect x="14" y="14" width="10" height="10" rx="2" />
                  <rect x="68" y="6" width="26" height="26" rx="4" fill="none" stroke="currentColor" strokeWidth="6" />
                  <rect x="76" y="14" width="10" height="10" rx="2" />
                  <rect x="6" y="68" width="26" height="26" rx="4" fill="none" stroke="currentColor" strokeWidth="6" />
                  <rect x="14" y="76" width="10" height="10" rx="2" />
                  <rect x="42" y="10" width="8" height="8" />
                  <rect x="54" y="18" width="8" height="8" />
                  <rect x="40" y="40" width="20" height="20" rx="4" fill="#065F46" />
                  <rect x="10" y="44" width="12" height="8" />
                  <rect x="68" y="44" width="12" height="8" />
                  <rect x="44" y="72" width="10" height="18" />
                  <rect x="64" y="68" width="16" height="8" />
                  <rect x="74" y="82" width="18" height="10" />
                </svg>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={runSequence}
            className="tapora-btn-primary w-full text-xs"
          >
            {mode === 'nfc' ? <NfcIcon size={16} /> : <QrIcon size={16} />}
            <span>{stage === 3 ? t.landing.demoReset : mode === 'nfc' ? t.landing.demoTriggerNfc : t.landing.demoTriggerQr}</span>
          </button>
        </div>

        {/* 2. Smartphone Receipt Confirmation */}
        <div className="flex flex-col items-center">
          <div
            className={`w-full max-w-[290px] rounded-[2.2rem] border-2 bg-[#051410] p-3.5 shadow-2xl transition-all duration-500 ${
              stage >= 2
                ? 'border-[#34D399]/70 shadow-[0_0_45px_-10px_rgba(52,211,153,0.45)] -translate-y-1'
                : 'border-white/15'
            }`}
          >
            <div className="mx-auto mb-3 h-1.5 w-14 rounded-full bg-white/15" />
            <div className="min-h-[260px] rounded-[1.5rem] bg-[#F7F5EF] p-4 text-[#071B16]">
              <div className="flex items-center justify-between border-b border-[#071B16]/10 pb-2.5">
                <div className="flex items-center gap-1.5">
                  <TaporaMark size={20} />
                  <span className="text-[11px] font-extrabold tracking-widest">TAPORA</span>
                </div>
                <span className="rounded-full bg-[#065F46]/10 px-2 py-0.5 text-[10px] font-bold text-[#065F46]">
                  {t.nonFiscal}
                </span>
              </div>

              {stage < 2 ? (
                <div className="flex h-48 flex-col items-center justify-center gap-3 text-center">
                  <div className={`flex h-12 w-12 items-center justify-center rounded-2xl ${stage === 1 ? 'bg-[#10B981]/20 text-[#065F46] animate-pulse' : 'bg-[#071B16]/5 text-[#5C726A]'}`}>
                    {mode === 'nfc' ? <NfcIcon size={24} /> : <QrIcon size={24} />}
                  </div>
                  <p className="max-w-[190px] text-xs font-semibold text-[#2F4840]">{stageLabel}</p>
                </div>
              ) : (
                <div className="animate-receipt-slide space-y-3 pt-3">
                  <div className="flex items-center gap-2 rounded-xl bg-[#10B981]/15 px-3 py-2 text-xs font-bold text-[#065F46]">
                    <CheckCircleIcon size={16} className="text-[#10B981]" />
                    <span>{t.landing.demoStepConfirmed}</span>
                  </div>
                  <div>
                    <p className="text-sm font-extrabold">{copy.exampleStore}</p>
                    <p className="text-[11px] text-[#5C726A]">{copy.preview}</p>
                  </div>
                  <div className="space-y-1.5 border-t border-dashed border-[#071B16]/15 pt-2 text-xs">
                    <div className="flex justify-between">
                      <span>{copy.bread} × 2</span>
                      <span className="tabular-nums font-semibold">{money(1_300_000)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>{copy.tea} × 1</span>
                      <span className="tabular-nums font-semibold">{money(2_500_000)}</span>
                    </div>
                  </div>
                  <div className="flex items-baseline justify-between border-t border-[#071B16]/15 pt-2">
                    <span className="text-[11px] font-bold uppercase text-[#5C726A]">{t.customer.total}</span>
                    <span className="tabular-nums text-base font-extrabold text-[#065F46]">{money(3_800_000)}</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* 3. Wallet Sync State */}
        <div className="rounded-3xl border border-white/12 bg-black/30 p-6 backdrop-blur-md space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#10B981]/20 text-[#34D399]">
                <WalletIcon size={18} />
              </span>
              <span className="text-sm font-bold">{t.customer.wallet}</span>
            </div>
            <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${stage === 3 ? 'bg-[#10B981]/25 text-[#34D399]' : 'bg-white/10 text-[#F7F5EF]/60'}`}>
              {stage === 3 ? t.landing.demoStepWallet : copy.preview}
            </span>
          </div>

          <div className="space-y-2.5">
            {stage === 3 && (
              <div className="animate-receipt-slide flex items-center justify-between rounded-2xl border border-[#34D399]/40 bg-[#10B981]/15 p-3.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-white">{copy.exampleStore}</p>
                  <p className="text-[11px] text-[#34D399]">{label('CARD')} · {t.nonFiscal}</p>
                </div>
                <span className="tabular-nums text-sm font-extrabold text-[#34D399]">{money(3_800_000)}</span>
              </div>
            )}

            <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/5 p-3.5 opacity-70">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{copy.cafe}</p>
                <p className="text-[11px] text-[#F7F5EF]/60">{label('CARD')} · {t.nonFiscal}</p>
              </div>
              <span className="tabular-nums text-sm font-bold">{money(2_200_000)}</span>
            </div>

            <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/5 p-3.5 opacity-55">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{copy.exampleStore}</p>
                <p className="text-[11px] text-[#F7F5EF]/60">{label('CASH')} · {t.nonFiscal}</p>
              </div>
              <span className="tabular-nums text-sm font-bold">{money(1_400_000)}</span>
            </div>
          </div>

          <p className="text-xs leading-relaxed text-[#F7F5EF]/65">{stageLabel}</p>
        </div>
      </div>
    </div>
  );
}

export function CustomerAppShowcase() {
  const { t, lang, money, label } = useI18n();
  const copy = landingExperienceCopy[lang];
  const { ref, visible } = useRevealRef();
  const [activeTab, setActiveTab] = useState<'home' | 'receipts' | 'analytics'>('home');

  const icons = [
    <WalletIcon size={17} key="w" />,
    <SearchIcon size={17} key="s" />,
    <ChartIcon size={17} key="c" />,
    <ShieldIcon size={17} key="sh" />,
    <DownloadIcon size={17} key="d" />,
    <TagIcon size={17} key="t" />,
    <UsersIcon size={17} key="u" />,
    <GiftIcon size={17} key="g" />,
  ];

  return (
    <section ref={ref} className={`reveal-section ${visible ? 'is-visible' : ''} mx-auto max-w-7xl px-4 py-16 sm:px-8 sm:py-24`}>
      <div className="grid items-center gap-12 lg:grid-cols-[0.92fr_1.08fr]">
        {/* Realistic Mobile Banking App Mockup */}
        <div className="mx-auto w-full max-w-[340px]">
          <div className="rounded-[2.8rem] border-[6px] border-[#112A23] bg-[#071B16] p-3 text-[#F7F5EF] shadow-[0_32px_70px_-20px_rgba(7,27,22,0.55)]">
            <div className="mx-auto mb-3 h-5 w-24 rounded-full bg-black/70" />
            <div className="rounded-[2.1rem] bg-[var(--bg-canvas)] text-[var(--text-primary)] overflow-hidden border border-[var(--border-color)]">
              <div className="p-4 space-y-4">
                {/* Mockup App Header */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <TaporaMark size={22} />
                    <span className="text-xs font-extrabold tracking-widest">TAPORA</span>
                  </div>
                  <NonFiscal compact />
                </div>

                {/* Emerald Balance Card */}
                <div className="tapora-hero-card rounded-2xl p-4 space-y-2">
                  <div className="flex items-center justify-between text-[11px] text-[#DCC18A]">
                    <span>{t.customer.monthlyOverview}</span>
                    <SparklesIcon size={13} />
                  </div>
                  <p className="tabular-nums text-2xl font-extrabold">{money(6_000_000)}</p>
                  <div className="flex items-center justify-between text-[11px] text-[#F7F5EF]/75 pt-1">
                    <span>2 {t.customer.receiptsWord}</span>
                    <span className="rounded-full bg-[#34D399]/20 px-2 py-0.5 font-semibold text-[#34D399]">UZS</span>
                  </div>
                </div>

                {/* Interactive Preview Tab Switch */}
                {activeTab === 'home' && (
                  <div className="space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">{t.customer.recentReceipts}</p>
                    <div className="tapora-surface flex items-center justify-between rounded-2xl p-3">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--bg-emerald-soft)] text-[var(--emerald)]">
                          <ReceiptIcon size={15} />
                        </span>
                        <div>
                          <p className="text-xs font-bold">{copy.exampleStore}</p>
                          <p className="text-[10px] text-[var(--text-muted)]">{label('CARD')} · 14:20</p>
                        </div>
                      </div>
                      <span className="tabular-nums text-xs font-extrabold text-[var(--emerald)]">{money(3_800_000)}</span>
                    </div>
                    <div className="tapora-surface flex items-center justify-between rounded-2xl p-3">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--bg-emerald-soft)] text-[var(--emerald)]">
                          <ReceiptIcon size={15} />
                        </span>
                        <div>
                          <p className="text-xs font-bold">{copy.cafe}</p>
                          <p className="text-[10px] text-[var(--text-muted)]">{label('CARD')} · 11:05</p>
                        </div>
                      </div>
                      <span className="tabular-nums text-xs font-extrabold">{money(2_200_000)}</span>
                    </div>
                  </div>
                )}

                {activeTab === 'receipts' && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 rounded-xl bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-muted)]">
                      <SearchIcon size={13} />
                      <span>{t.search}…</span>
                    </div>
                    <div className="tapora-surface rounded-2xl p-3 text-xs space-y-1">
                      <div className="flex justify-between font-bold">
                        <span>{copy.bread} × 2</span>
                        <span className="tabular-nums">{money(1_300_000)}</span>
                      </div>
                      <div className="flex justify-between text-[var(--text-secondary)]">
                        <span>{copy.tea} × 1</span>
                        <span className="tabular-nums">{money(2_500_000)}</span>
                      </div>
                    </div>
                  </div>
                )}

                {activeTab === 'analytics' && (
                  <div className="tapora-surface rounded-2xl p-3 space-y-2">
                    <p className="text-[11px] font-bold">{t.customer.analytics}</p>
                    <div className="flex h-16 items-end gap-2">
                      {[45, 72, 58, 92, 68].map((h, i) => (
                        <div key={i} className="flex-1 rounded-t-md bg-gradient-to-t from-[#065F46] to-[#34D399]" style={{ height: `${h}%` }} />
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Mockup Bottom Nav Bar */}
              <div className="grid grid-cols-4 border-t border-[var(--border-color)] bg-[var(--bg-surface)] px-2 py-2 text-[10px] font-semibold">
                <button
                  type="button"
                  onClick={() => setActiveTab('home')}
                  className={`flex flex-col items-center gap-0.5 py-1 ${activeTab === 'home' ? 'text-[var(--emerald)] font-bold' : 'text-[var(--text-muted)]'}`}
                >
                  <HomeIcon size={14} />
                  <span>{t.customer.home}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('receipts')}
                  className={`flex flex-col items-center gap-0.5 py-1 ${activeTab === 'receipts' ? 'text-[var(--emerald)] font-bold' : 'text-[var(--text-muted)]'}`}
                >
                  <ReceiptIcon size={14} />
                  <span>{t.customer.navReceipts}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('analytics')}
                  className={`flex flex-col items-center gap-0.5 py-1 ${activeTab === 'analytics' ? 'text-[var(--emerald)] font-bold' : 'text-[var(--text-muted)]'}`}
                >
                  <ChartIcon size={14} />
                  <span>{t.customer.navAnalytics}</span>
                </button>
                <div className="flex flex-col items-center gap-0.5 py-1 text-[var(--text-muted)]">
                  <UserIcon size={14} />
                  <span>{t.customer.navProfile}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Features Copy & Grid */}
        <div className="space-y-6">
          <div className="space-y-3">
            <span className="receipt-tag">{t.landing.customersBadge}</span>
            <h2 className="text-3xl font-extrabold tracking-tight text-[var(--text-primary)] sm:text-4xl">
              {t.landing.customersTitle}
            </h2>
            <p className="text-base leading-relaxed text-[var(--text-secondary)]">
              {t.landing.customersSub}
            </p>
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2">
            {t.landing.customerFeatures.map((feat, idx) => (
              <div key={feat.title} className="tapora-surface rounded-2xl p-4 space-y-1.5 transition hover:-translate-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-emerald-soft)] text-[var(--emerald)] dark:text-[var(--mint)]">
                      {icons[idx % icons.length]}
                    </span>
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">{feat.title}</h3>
                  </div>
                  {idx === 7 && <SimulatedBadge label={copy.preview} />}
                </div>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">{feat.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

export function BusinessShowcase() {
  const { t, lang, money, label } = useI18n();
  const copy = landingExperienceCopy[lang];
  const { ref, visible } = useRevealRef();

  const b2bIcons = [
    <ZapIcon size={17} key="z" />,
    <ReceiptIcon size={17} key="r" />,
    <TrendingUpIcon size={17} key="t" />,
    <StoreIcon size={17} key="s" />,
    <TagIcon size={17} key="tg" />,
    <GiftIcon size={17} key="g" />,
  ];

  return (
    <section id="business" ref={ref} className={`reveal-section ${visible ? 'is-visible' : ''} mx-auto max-w-7xl px-4 py-16 sm:px-8 sm:py-24`}>
      <div className="grid items-center gap-12 lg:grid-cols-[1.05fr_0.95fr]">
        {/* Left: Copy + Business Features + CTA */}
        <div className="space-y-6">
          <div className="space-y-3">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DCC18A]/40 bg-[var(--bg-gold-soft)] px-3 py-1 text-xs font-bold text-[var(--gold-ink)]">
              <StoreIcon size={13} />
              {t.landing.businessesBadge}
            </span>
            <h2 className="text-3xl font-extrabold tracking-tight text-[var(--text-primary)] sm:text-4xl">
              {t.landing.businessesTitle}
            </h2>
            <p className="text-base leading-relaxed text-[var(--text-secondary)]">
              {t.landing.businessesSub}
            </p>
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2">
            {t.landing.businessFeatures.map((feat, idx) => (
              <div key={feat.title} className="tapora-surface rounded-2xl p-4 space-y-1.5">
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-emerald-soft)] text-[var(--emerald)] dark:text-[var(--mint)]">
                    {b2bIcons[idx % b2bIcons.length]}
                  </span>
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">{feat.title}</h3>
                </div>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">{feat.desc}</p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-2.5 pt-2">
            <a href="/merchant/" className="tapora-btn-primary px-6 py-3">
              <StoreIcon size={17} />
              <span>{t.landing.businessCta}</span>
              <ArrowRightIcon size={16} />
            </a>
            <a href="#connect" className="tapora-btn-secondary px-6 py-3">{copy.connectStore}</a>
          </div>
        </div>

        {/* Right: Layered Desktop + Mobile B2B Dashboard Mockup */}
        <div className="relative">
          <div className="rounded-[2rem] border border-[var(--border-strong)] bg-[#071B16] p-5 text-[#F7F5EF] shadow-2xl sm:p-6">
            <div className="flex items-center justify-between border-b border-white/10 pb-3.5">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-[#34D399]" />
                <span className="text-xs font-bold tracking-wide">{copy.exampleStore}</span>
              </div>
              <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-semibold text-[#DCC18A]">
                {t.merchant.monthly}
              </span>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-[#34D399]/30 bg-[#065F46]/55 p-3.5">
                <p className="text-[11px] text-[#DCC18A]">{t.merchant.netSales}</p>
                <p className="tabular-nums mt-1 text-lg font-extrabold">{money(48_500_000)}</p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5">
                <p className="text-[11px] text-[#F7F5EF]/65">{t.merchant.avgCheck}</p>
                <p className="tabular-nums mt-1 text-lg font-extrabold">{money(3_800_000)}</p>
              </div>
            </div>

            <div className="mt-4 rounded-2xl border border-white/10 bg-white/5 p-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#F7F5EF]/80">{t.merchant.paymentMethodsTitle}</span>
                <span className="text-[#34D399] font-bold">Excel · PDF</span>
              </div>
              <div className="space-y-2 text-[11px]">
                <div className="space-y-1">
                  <div className="flex justify-between"><span>{label('CARD')}</span><span>68%</span></div>
                  <div className="h-2 overflow-hidden rounded-full bg-white/10">
                    <div className="h-full w-[68%] rounded-full bg-[#10B981]" />
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between"><span>{label('CASH')}</span><span>32%</span></div>
                  <div className="h-2 overflow-hidden rounded-full bg-white/10">
                    <div className="h-full w-[32%] rounded-full bg-[#DCC18A]" />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Floating Mobile Card Overlay */}
          <div className="mt-4 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 shadow-xl sm:absolute sm:-bottom-16 sm:-left-5 sm:mt-0 sm:w-56">
            <div className="flex items-center gap-2 text-xs font-bold text-[var(--emerald)] dark:text-[var(--mint)]">
              <SmartphoneIcon size={15} />
              <span>{t.merchant.branches}</span>
            </div>
            <p className="mt-1.5 text-xs font-semibold text-[var(--text-primary)]">{copy.exampleStore}</p>
            <p className="text-[11px] text-[var(--text-muted)]">{label('CASHIER')} 1 · {t.onlineBadge}</p>
          </div>
        </div>
      </div>
    </section>
  );
}

export function ComparisonSection() {
  const { t } = useI18n();
  const { ref, visible } = useRevealRef();

  return (
    <section ref={ref} className={`reveal-section ${visible ? 'is-visible' : ''} mx-auto max-w-6xl px-4 py-16 sm:px-8 sm:py-24`}>
      <div className="mx-auto max-w-2xl text-center space-y-3 mb-10">
        <span className="receipt-tag">{t.landing.comparisonBadge}</span>
        <h2 className="text-3xl font-extrabold tracking-tight text-[var(--text-primary)] sm:text-4xl">
          {t.landing.comparisonTitle}
        </h2>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <div className="tapora-surface rounded-[2rem] p-6 sm:p-8 space-y-5">
          <div className="flex items-center justify-between">
            <h3 className="text-xl font-bold text-[var(--text-primary)]">{t.landing.comparisonTraditionalTitle}</h3>
            <span className="rounded-full bg-[var(--bg-subtle)] px-3 py-1 text-xs font-semibold text-[var(--text-muted)]">{t.landing.comparisonPaper}</span>
          </div>
          <ul className="space-y-3.5">
            {t.landing.comparisonTraditional.map((item) => (
              <li key={item} className="flex items-start gap-3 text-sm text-[var(--text-secondary)]">
                <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--text-muted)]" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="tapora-hero-card rounded-[2rem] p-6 sm:p-8 space-y-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <TaporaMark size={26} />
              <h3 className="text-xl font-bold text-[#F7F5EF]">{t.landing.comparisonTaporaTitle}</h3>
            </div>
            <span className="rounded-full bg-[#34D399]/20 px-3 py-1 text-xs font-bold text-[#34D399]">NFC &amp; QR</span>
          </div>
          <ul className="space-y-3.5">
            {t.landing.comparisonTapora.map((item) => (
              <li key={item} className="flex items-start gap-3 text-sm text-[#F7F5EF]/90">
                <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#10B981]/25 text-[#34D399]">
                  <CheckIcon size={13} />
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
