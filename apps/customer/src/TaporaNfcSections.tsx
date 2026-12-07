import { useRef, useState, type MouseEvent } from 'react';
import { useI18n } from '@tapora/shared/i18n';
import { ArrowRightIcon, CheckIcon, CopyIcon, StoreIcon, XIcon } from '@tapora/shared/icons';
import { landingExperienceCopy } from './LandingExperienceCopy';

const telephone = '+998 92 198 50 99';
const telephoneUri = 'tel:+998921985099';
const colours = ['white', 'black'] as const;
const views = ['angle', 'front', 'top', 'detail', 'counter'] as const;
const pictures = import.meta.glob<string>('./assets/products/tapora-nfc-*.webp', {
  eager: true, query: '?url&no-inline', import: 'default',
});

type Colour = typeof colours[number];
type View = typeof views[number];
type PriceList = { deviceTiyin?: number; monthlyTiyin?: number };

function productImage(colour: Colour, view: View, thumbnail = false) {
  const name = 'tapora-nfc-' + colour + '-' + view + (thumbnail ? '-thumb' : '');
  return pictures['./assets/products/' + name + '.webp'];
}

export function TaporaNfcSections({ prices = {} }: { prices?: PriceList }) {
  const { lang, money, t } = useI18n();
  const copy = landingExperienceCopy[lang];
  const [colour, selectColour] = useState<Colour>('white');
  const [view, selectView] = useState<View>('angle');
  const [clipboard, setClipboard] = useState<'copied' | 'failed'>();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);

  function showContact(event: MouseEvent<HTMLButtonElement>) {
    trigger.current = event.currentTarget;
    setClipboard(undefined);
    dialog.current?.showModal();
  }

  async function copyTelephone() {
    try {
      await navigator.clipboard.writeText(telephone);
      setClipboard('copied');
    } catch {
      setClipboard('failed');
    }
  }

  const currentImage = productImage(colour, view);
  return (
    <>
      <section id="pricing" aria-labelledby="tapora-nfc-title" className="mx-auto max-w-7xl px-4 py-16 sm:px-8 sm:py-24">
        <div className="grid items-center gap-8 lg:grid-cols-[1.2fr_1fr] lg:gap-14">
          <div className="min-w-0 space-y-3">
            <figure className="tapora-nfc-image overflow-hidden rounded-[1.75rem] border border-[var(--border-color)] sm:rounded-[2.25rem]">
              <img key={currentImage} src={currentImage} width={1100} height={825} loading="lazy" decoding="async"
                alt={'Tapora NFC · ' + copy.colors[colour] + ' · ' + copy.views[view]} />
              <figcaption>{copy.productConcept}</figcaption>
            </figure>
            <div className="tapora-nfc-gallery" role="group" aria-label={copy.gallery}>
              {views.map((item) => (
                <button key={item} type="button" aria-label={copy.views[item]} aria-pressed={item === view}
                  onClick={() => selectView(item)}>
                  <img src={productImage(colour, item, true)} width={240} height={180} loading="lazy" decoding="async" alt="" />
                </button>
              ))}
            </div>
          </div>
          <div className="min-w-0 space-y-5">
            <div className="space-y-2">
              <h2 id="tapora-nfc-title" className="text-3xl font-extrabold tracking-tight sm:text-5xl">Tapora NFC</h2>
              <p className="max-w-lg text-base leading-relaxed text-[var(--text-secondary)]">{copy.productDescription}</p>
            </div>
            <ul className="space-y-2.5">
              {copy.productBenefits.map((entry) => (
                <li key={entry} className="flex items-start gap-2.5 text-sm leading-relaxed text-[var(--text-secondary)]">
                  <CheckIcon size={16} className="mt-0.5 shrink-0 text-[var(--emerald)] dark:text-[var(--mint)]" />
                  {entry}
                </li>
              ))}
            </ul>
            <div className="space-y-2" role="group" aria-label={copy.productColor}>
              <p className="text-sm font-semibold">{copy.productColor}</p>
              <div className="flex flex-wrap gap-2">
                {colours.map((item) => (
                  <button key={item} type="button" className="tapora-nfc-colour" aria-pressed={item === colour}
                    onClick={() => selectColour(item)}>
                    <span className={'tapora-nfc-colour-swatch tapora-nfc-colour-' + item} />
                    {copy.colors[item]}
                  </button>
                ))}
              </div>
            </div>
            {(prices.deviceTiyin !== undefined || prices.monthlyTiyin !== undefined) && (
              <dl className="space-y-2 border-t border-[var(--border-color)] pt-4 text-sm">
                {prices.deviceTiyin !== undefined && <div className="flex justify-between gap-3">
                  <dt>{copy.devicePrice}</dt><dd className="font-semibold">{money(prices.deviceTiyin)}</dd>
                </div>}
                {prices.monthlyTiyin !== undefined && <div className="flex justify-between gap-3">
                  <dt>{copy.monthlyPrice}</dt><dd className="font-semibold">{money(prices.monthlyTiyin)}</dd>
                </div>}
              </dl>
            )}
            <button type="button" className="tapora-btn-primary" aria-haspopup="dialog" onClick={showContact}>
              {copy.priceRequest}<ArrowRightIcon size={17} />
            </button>
          </div>
        </div>
      </section>
      <section id="business" aria-labelledby="tapora-onboarding-title" className="mx-auto max-w-7xl px-4 pb-16 sm:px-8 sm:pb-24">
        <div className="tapora-business-invitation">
          <div className="max-w-2xl space-y-3">
            <h2 id="tapora-onboarding-title" className="text-2xl font-extrabold leading-tight tracking-tight text-[#F7F5EF] sm:text-4xl">
              {copy.businessTitle}
            </h2>
            <p className="text-sm leading-relaxed text-[#E1EEE4] sm:text-base">{copy.businessBody}</p>
          </div>
          <button type="button" className="tapora-btn-primary shrink-0" aria-haspopup="dialog" onClick={showContact}>
            <StoreIcon size={17} />{copy.connectStore}<ArrowRightIcon size={17} />
          </button>
        </div>
      </section>
      <dialog ref={dialog} className="tapora-business-dialog tapora-surface"
        aria-labelledby="tapora-contact-title" aria-describedby="tapora-contact-description"
        onClose={() => trigger.current?.focus()}>
        <div className="flex items-start justify-between gap-3">
          <h2 id="tapora-contact-title" className="text-2xl font-extrabold tracking-tight">{copy.contactTitle}</h2>
          <form method="dialog">
            <button autoFocus type="submit" className="tapora-btn-secondary !min-h-11 !px-3" aria-label={t.close}>
              <XIcon size={17} />
            </button>
          </form>
        </div>
        <p id="tapora-contact-description" className="text-sm leading-relaxed text-[var(--text-secondary)]">{copy.contactBody}</p>
        <p className="tapora-business-number">{telephone}</p>
        <div className="flex flex-wrap gap-2">
          <a href={telephoneUri} className="tapora-btn-primary">{copy.call}</a>
          <button type="button" className="tapora-btn-secondary" onClick={() => void copyTelephone()}>
            <CopyIcon size={16} />{copy.copyNumber}
          </button>
        </div>
        <p className="min-h-5 text-sm text-[var(--text-secondary)]" role="status">
          {clipboard === 'copied' ? copy.copied : clipboard === 'failed' ? copy.copyError : ''}
        </p>
      </dialog>
    </>
  );
}
