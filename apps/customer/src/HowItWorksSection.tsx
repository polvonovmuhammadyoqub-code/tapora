import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { useI18n } from '@tapora/shared/i18n';
import { DownloadIcon, GiftIcon, NfcIcon, ReceiptIcon, WalletIcon } from '@tapora/shared/icons';
import { TaporaMark } from '@tapora/shared/ui';
import tileImage from './assets/products/tapora-nfc-stage.webp';
import { landingExperienceCopy } from './LandingExperienceCopy';

const stages = ['device', 'tap', 'receipt', 'rewards', 'telegram'] as const;
const boundaries = [0.15, 0.35, 0.60, 0.80];
const clamp = (x: number) => Math.min(1, Math.max(0, x));
function ease(x: number) {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
}

type Pose = { tileX: number; tileY: number; tileScale: number; phoneX: number; phoneY: number; phoneScale: number;
  phoneRotation: number; phoneOpacity: number };
const poses: readonly { at: number; pose: Pose }[] = [
  { at: 0, pose: { tileX: 0, tileY: 0, tileScale: 1.09, phoneX: 0, phoneY: -122, phoneScale: .84, phoneRotation: -10, phoneOpacity: 0 } },
  { at: .15, pose: { tileX: 0, tileY: 0, tileScale: 1.09, phoneX: 0, phoneY: -122, phoneScale: .84, phoneRotation: -10, phoneOpacity: 0 } },
  { at: .27, pose: { tileX: 0, tileY: 8, tileScale: .96, phoneX: 0, phoneY: -7, phoneScale: .9, phoneRotation: -5, phoneOpacity: 1 } },
  { at: .35, pose: { tileX: 0, tileY: 8, tileScale: .96, phoneX: 0, phoneY: -7, phoneScale: .9, phoneRotation: -5, phoneOpacity: 1 } },
  { at: .42, pose: { tileX: 26, tileY: 32, tileScale: .68, phoneX: -25, phoneY: -1, phoneScale: 1, phoneRotation: 0, phoneOpacity: 1 } },
  { at: .71, pose: { tileX: 28, tileY: 29, tileScale: .67, phoneX: -24, phoneY: -2, phoneScale: 1, phoneRotation: -2, phoneOpacity: 1 } },
  { at: 1, pose: { tileX: 29, tileY: 27, tileScale: .72, phoneX: -31, phoneY: -1, phoneScale: 1.03, phoneRotation: -3, phoneOpacity: 1 } },
];
const poseVariables = {
  tileX: ['--tour-tile-x', '%'], tileY: ['--tour-tile-y', '%'], tileScale: ['--tour-tile-scale', ''],
  phoneX: ['--tour-phone-x', '%'], phoneY: ['--tour-phone-y', '%'], phoneScale: ['--tour-phone-scale', ''],
  phoneRotation: ['--tour-phone-rotation', 'deg'], phoneOpacity: ['--tour-phone-opacity', ''],
} as const;
const poseKeys = Object.keys(poseVariables) as (keyof Pose)[];
const demoTime = '2026-11-12T09:20:00Z';

function useScrollStory() {
  const track = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const container = track.current;
    const stage = frame.current;
    if (!container || !stage) return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const shortMobile = window.matchMedia('(max-width: 820px) and (max-height: 620px)');
    const desktop = window.matchMedia('(min-width: 821px)');
    const previewMotion = window.location.hostname === '127.0.0.1'
      && new URLSearchParams(window.location.search).get('preview') === 'nfc-animation';
    const isStatic = () => shortMobile.matches || (reducedMotion.matches && !previewMotion);
    const fragments = Array.from(stage.querySelectorAll<HTMLElement>('[data-tour-step]'));
    const points = stage.querySelector<HTMLElement>('[data-tour-points]');
    let raf = 0;
    let previous = -1;
    let previousPoints = -1;
    let distance = 1;
    let pinTop = 0;

    function draw() {
      raf = 0;
      if (!container || !stage || isStatic()) return;
      const offset = (pinTop - container.getBoundingClientRect().top) / distance;
      const progress = clamp(offset);
      const entrance = Math.max(-.06, Math.min(offset, 1));
      if (entrance === previous) return;
      previous = entrance;
      stage.dataset.stage = String(1 + boundaries.filter((edge) => progress >= edge).length);
      const nextIndex = Math.max(1, poses.findIndex(({ at }) => progress <= at));
      const before = poses[nextIndex - 1]!;
      const after = poses[nextIndex]!;
      const mix = ease((progress - before.at) / (after.at - before.at));
      for (const key of poseKeys) {
        const [name, suffix] = poseVariables[key];
        const value = before.pose[key] + (after.pose[key] - before.pose[key]) * mix;
        stage.style.setProperty(name, value.toFixed(3) + suffix);
      }
      const signal = ease((progress - .24) / .035) * (1 - ease((progress - .30) / .05));
      stage.style.setProperty('--tour-signal', String(signal));
      const fade = .036;
      // On desktop, finish fading out a stage before the next one starts to appear.
      const overlap = desktop.matches ? 0 : fade * .3;
      for (const fragment of fragments) {
        const index = Number(fragment.dataset.tourStep);
        const enter = index ? ease((progress - boundaries[index - 1]! + overlap) / (fade + overlap))
          : ease((entrance + .06) / .08);
        const exit = index < boundaries.length ? ease((progress - boundaries[index]! + fade) / fade) : 0;
        fragment.style.setProperty('--tour-step-opacity', String(enter * (1 - exit)));
        fragment.style.setProperty('--tour-step-offset', ((1 - enter) * 22 - exit * 18) + 'px');
      }
      const balance = Math.round(124 * ease((progress - .57) / .13));
      if (points && previousPoints !== balance) {
        previousPoints = balance;
        points.textContent = String(balance);
      }
    }

    function schedule() {
      if (!raf && !isStatic()) raf = requestAnimationFrame(draw);
    }

    function measure() {
      if (!container || !stage) return;
      previous = -1;
      container.toggleAttribute('data-preview-motion', previewMotion && !shortMobile.matches);
      if (isStatic()) {
        delete stage.dataset.stage;
        return;
      }
      distance = Math.max(1, container.offsetHeight - stage.offsetHeight);
      pinTop = Number.parseFloat(getComputedStyle(stage).top) || 0;
      schedule();
    }

    const resize = new ResizeObserver(measure);
    resize.observe(container);
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', measure);
    window.addEventListener('pageshow', measure);
    reducedMotion.addEventListener('change', measure);
    measure();
    return () => {
      cancelAnimationFrame(raf);
      resize.disconnect();
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', measure);
      window.removeEventListener('pageshow', measure);
      reducedMotion.removeEventListener('change', measure);
    };
  }, []);
  return { track, frame };
}

function PhoneFrame({ children }: { children: ReactNode }) {
  return (
    <div className="tapora-tour-phone">
      <div className="tapora-tour-phone-display">
        <span className="tapora-tour-phone-camera" />
        <div className="tapora-tour-screen">
          <div className="tapora-tour-phone-brand"><TaporaMark size={21} /><b>Tapora</b></div>
          <div className="tapora-tour-screen-content">{children}</div>
        </div>
        <span className="tapora-tour-phone-home" />
      </div>
    </div>
  );
}

function ReceiptScreen() {
  const { lang, t, money, shortDate } = useI18n();
  const copy = landingExperienceCopy[lang];
  return (
    <div className="tapora-tour-screen-layer tapora-tour-receipt" data-tour-step="2">
      <span className="tapora-tour-caption">{copy.receipt} · {copy.preview}</span>
      <strong>{copy.exampleStore}</strong>
      <small>{shortDate(demoTime)} · {t.nonFiscal}</small>
      <span>{copy.bread} × 2 <b>{money(1_300_000)}</b></span>
      <span>{copy.tea} × 1 <b>{money(2_500_000)}</b></span>
      <span className="tapora-tour-total">{t.customer.total} <b>{money(3_800_000)}</b></span>
      <span className="tapora-tour-pdf"><DownloadIcon size={12} /> PDF</span>
      <span className="tapora-tour-save"><WalletIcon size={12} /> {t.save}</span>
    </div>
  );
}

function PhoneScreens() {
  const { lang, t, money } = useI18n();
  const copy = landingExperienceCopy[lang];
  return (
    <PhoneFrame>
      <div className="tapora-tour-screen-layer tapora-tour-checkout" data-tour-step="1">
        <span className="tapora-tour-icon"><NfcIcon size={26} /></span>
        <strong>{copy.confirmation}</strong>
        <span>{copy.checkCode}</span>
        <b className="tabular-nums">0284 1673</b>
      </div>
      <ReceiptScreen />
      <div className="tapora-tour-screen-layer tapora-tour-rewards" data-tour-step="3">
        <span className="tapora-tour-icon"><GiftIcon size={24} /></span>
        <strong>{copy.points}</strong>
        <b className="tapora-tour-balance" data-tour-points>124</b>
        <small>{copy.simulation}</small>
      </div>
      <div className="tapora-tour-screen-layer tapora-tour-telegram" data-tour-step="4">
        <div><b>Telegram</b><small>@Tapreceipt_bot</small></div>
        <code>/receipts</code>
        <div className="tapora-tour-chat-card">
          <ReceiptIcon size={17} />
          <small>{copy.botReceipt}</small>
          <b>{copy.exampleStore}</b>
          <b>{money(3_800_000)}</b>
          <small>{t.nonFiscal} · PDF</small>
        </div>
      </div>
    </PhoneFrame>
  );
}

/** The product and phone shown in the hero. Shares its artwork with the scroll tour. */
export function HeroDevice() {
  return (
    <div className="tapora-hero-device" aria-hidden="true">
      <div className="tapora-tour-orbits" />
      <img className="tapora-tour-tile" src={tileImage} alt="" width={900} height={720} fetchPriority="high" />
      <span className="tapora-hero-pulse" />
      <PhoneFrame><ReceiptScreen /></PhoneFrame>
    </div>
  );
}

export function HowItWorksSection() {
  const { lang } = useI18n();
  const copy = landingExperienceCopy[lang];
  const { track, frame } = useScrollStory();
  return (
    <section id="how-it-works" aria-labelledby="tapora-story-title" className="mx-auto max-w-7xl px-4 py-12 sm:px-8 sm:py-16">
      <header className="mb-5 max-w-2xl sm:mb-6">
        <h2 id="tapora-story-title" className="text-3xl leading-tight font-bold tracking-tight sm:text-4xl">{copy.storyTitle}</h2>
        <p className="mt-2 leading-relaxed text-[var(--text-secondary)]">{copy.storyIntro}</p>
      </header>
      <div ref={track} className="tapora-tour-track">
        <div ref={frame} className="tapora-tour-frame" data-stage="1">
          <div className="tapora-tour-main">
            <ol className="tapora-tour-steps">
              {copy.steps.map(([title, description], index) => (
                <li key={stages[index]} className="tapora-tour-step" data-tour-step={index}>
                  <h3>{title}</h3>
                  <p>{description}</p>
                </li>
              ))}
            </ol>
            <div className="tapora-tour-visual" aria-hidden="true">
              <div className="tapora-tour-orbits" />
              <div className="tapora-tour-contact-glow" />
              <img className="tapora-tour-tile" src={tileImage} alt="" width={900} height={720}
                loading="lazy" decoding="async" />
              <div className="tapora-tour-waves"><NfcIcon size={24} /></div>
              <PhoneScreens />
            </div>
          </div>
          <div className="tapora-tour-progress" aria-hidden="true">
            {stages.map((stage) => <span key={stage} />)}
          </div>
        </div>
      </div>
    </section>
  );
}
