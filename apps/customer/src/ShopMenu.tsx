import { useEffect, useState } from 'react';
import type { ShopMenu as Menu } from '@tapora/shared';
import { useI18n } from '@tapora/shared/i18n';
import { SimulatedBadge, request } from '@tapora/shared/ui';

const menuCopy = {
  uz: { title: 'Do‘kon menyusi', offers: 'Aksiyalar', until: 'Tugash vaqti:', search: 'Mahsulot qidirish', none: 'Hech narsa topilmadi.' },
  ru: { title: 'Меню магазина', offers: 'Акции', until: 'Действует до', search: 'Поиск товара', none: 'Ничего не найдено.' },
  en: { title: 'Shop menu', offers: 'Offers', until: 'Ends', search: 'Search products', none: 'Nothing found.' },
} as const;
const searchFrom = 9;

/** The menu is an extra under the receipt, so a failed or empty menu shows nothing. */
export function ShopMenu({ path, accessToken }: { path: string; accessToken?: string }) {
  const { lang, money, dateTime } = useI18n();
  const copy = menuCopy[lang];
  const [menu, setMenu] = useState<Menu>();
  const [query, setQuery] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    request<Menu>(path, accessToken, { signal: controller.signal }).then(
      (result) => { if (!controller.signal.aborted) setMenu(result); },
      () => undefined,
    );
    return () => controller.abort();
  }, [path, accessToken]);

  if (!menu || (!menu.products.length && !menu.offers.length)) return null;
  const wanted = query.trim().toLocaleLowerCase();
  const products = menu.products.filter((product) => product.name.toLocaleLowerCase().includes(wanted));

  return <section aria-label={copy.title} className="no-print space-y-4 border-t border-[var(--border-color)] pt-5">
    {menu.offers.length > 0 && <div className="space-y-2">
      <h2 className="text-lg font-bold">{copy.offers}</h2>
      {menu.offers.map((offer) => <div key={offer.id} className="tapora-subtle space-y-1 rounded-2xl p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-bold">{offer.title}</h3><SimulatedBadge />
        </div>
        <p className="text-sm">{offer.description}</p>
        <p className="text-xs text-[var(--text-muted)]">{copy.until} {dateTime(offer.endsAt)}</p>
      </div>)}
    </div>}
    {menu.products.length > 0 && <div className="space-y-2">
      <h2 className="text-lg font-bold">{copy.title}</h2>
      {menu.products.length >= searchFrom && <input type="search" className="tapora-input" value={query}
        aria-label={copy.search} placeholder={copy.search} onChange={(event) => setQuery(event.target.value)} />}
      {products.length ? <ul className="divide-y divide-[var(--border-color)]">
        {products.map((product) => <li key={product.id} className="flex justify-between gap-3 py-2">
          <span className="min-w-0 break-words">{product.name}</span>
          <strong className="whitespace-nowrap tabular-nums">{money(product.listPriceTiyin)}</strong>
        </li>)}
      </ul> : <p role="status">{copy.none}</p>}
    </div>}
  </section>;
}
