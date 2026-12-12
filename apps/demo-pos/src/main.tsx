import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowDownRight, ArrowRight, Check, ChevronRight, CircleAlert, CreditCard, Expand, LayoutGrid,
  LoaderCircle, LockKeyhole, Minus, Nfc as NFC, Plus, QrCode, Search, ShoppingBasket, SquareMenu, Trash2, Wallet, X,
} from 'lucide-react';
import {
  demoApi, demoCatalog, demoCategories, demoDisclosure, demoPath, demoPayments, demoPaymentNames, demoTerminal,
  type DemoDelivery, type DemoGuest, type DemoOperator, type DemoPayment, type DemoReceipt, type DemoState,
} from '@tapora/shared';
import { LANG_LABELS, LanguageProvider, useI18n } from '@tapora/shared/i18n';
import { translate } from './copy';
import './style.css';

type Cart = Record<string, number>;
type Panel = 'catalog' | 'delivery' | 'activity';
const photoIds = new Map<string, number>(demoCatalog.map(({ id }, index) => [id, index]));
const payments = { cash: Wallet, card: CreditCard, qr: QrCode };
const stateLabels = {
  WAITING: 'waiting', CONNECTED: 'connected', CONFIRMED: 'confirmed',
  COMPLETED: 'claimed', EXPIRED: 'expired', CANCELLED: 'cancelled',
} as const satisfies Record<DemoState, string>;

function useCopy() {
  const { lang } = useI18n();
  return (key: Parameters<typeof translate>[1]) => translate(lang, key);
}

class DemoError extends Error {}

async function request<T>(path: string, method = 'GET', body?: unknown, key?: string): Promise<T> {
  const reply = await fetch(demoApi + path, {
    method, cache: 'no-store', signal: AbortSignal.timeout(8000),
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(key ? { 'Idempotency-Key': key } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!reply.ok) {
    const data = await reply.json().catch(() => ({}));
    throw new DemoError(data.error?.code ?? 'SERVICE_ERROR');
  }
  return reply.json();
}

function useErrorCopy() {
  const t = useCopy();
  return (error: unknown) => {
    if (!(error instanceof DemoError)) return t('offline');
    if (error.message === 'INVALID_KEY') return t('invalidKey');
    if (error.message === 'NFC_SELECT_SALE') return t('nfcSelectSale');
    if (['NOT_FOUND', 'HANDOFF_CLOSED', 'INVALID_INPUT'].includes(error.message)) return t('errorCode');
    if (['RATE_LIMITED', 'SESSION_LIMIT', 'SALE_LIMIT'].includes(error.message)) return t('rate');
    return t('genericError');
  };
}

function Header({ online, presenter }: { online: boolean; presenter?: () => void }) {
  const t = useCopy();
  const { lang, setLang } = useI18n();
  async function fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      presenter?.();
    }
  }
  return <header className="top">
    <div className="branding"><span className="brand-icon"><ShoppingBasket size={22} /></span>
      <span>Tapora <span className="brand-light">Market</span></span><span className="demo-pill">{t('mode')}</span></div>
    <div className="top-actions">
      <span role="status" className={online ? 'signal' : 'signal down'}><i />{t(online ? 'online' : 'offline')}</span>
      <div className="languages">{(['uz', 'ru', 'en'] as const).map((candidate) =>
        <button key={candidate} type="button" aria-pressed={lang === candidate} onClick={() => setLang(candidate)}>{LANG_LABELS[candidate]}</button>)}</div>
      {presenter && <button className="top-button" type="button" onClick={presenter}><SquareMenu size={15} />{t('presentation')}</button>}
      <button className="top-button icon-button" type="button" onClick={() => void fullscreen()} title={t('fullscreen')} aria-label={t('fullscreen')}><Expand size={17} /></button>
    </div>
  </header>;
}

function Dialog({ children, close, busy }: { children: ReactNode; close: () => void; busy: boolean }) {
  const t = useCopy();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} onCancel={(event) => { event.preventDefault(); if (!busy) close(); }}>
    <button type="button" aria-label={t('close')} title={t('close')} className="close icon-button" disabled={busy} onClick={close}><X size={20} /></button>
    {children}
  </dialog>;
}

function Notice({ text }: { text: string }) {
  if (!text) return null;
  return <p className="notice" role="alert"><CircleAlert size={17} />{text}</p>;
}

function CartPanel({ cart, change, clear, open }: {
  cart: Cart; change: (id: string, delta: number) => void; clear: () => void; open: () => void;
}) {
  const t = useCopy();
  const { lang, money } = useI18n();
  const lines = demoCatalog.filter(({ id }) => cart[id]);
  const total = lines.reduce((sum, item) => sum + item.priceTiyin * (cart[item.id] ?? 0), 0);
  const quantity = lines.reduce((sum, item) => sum + (cart[item.id] ?? 0), 0);
  return <aside className="cart" aria-label={t('basket')}>
    <div className="cart-title"><h2><ShoppingBasket size={22} />{t('basket')} <span>{quantity}</span></h2>
      <button type="button" className="text-button" disabled={!lines.length} onClick={clear}>{t('clear')}</button></div>
    <div className="cart-lines">{lines.length ? lines.map((product) => {
      const count = cart[product.id] ?? 0;
      return <div className="cart-line" key={product.id}>
        <div className="photo thumb" data-photo={photoIds.get(product.id)} />
        <div className="line-copy"><strong>{product.name[lang]}</strong><small>{money(product.priceTiyin * count)}</small>
          <div className="stepper">
            <button type="button" title={t('less')} aria-label={t('less') + ' ' + product.name[lang]} onClick={() => change(product.id, -1)}><Minus size={14} /></button>
            <output>{count}</output>
            <button type="button" title={t('add')} aria-label={t('add') + ' ' + product.name[lang]} disabled={count >= 20} onClick={() => change(product.id, 1)}><Plus size={14} /></button>
          </div>
        </div>
        <button type="button" className="icon-button text-button" aria-label={t('remove') + ' ' + product.name[lang]} onClick={() => change(product.id, -count)}><Trash2 size={16} /></button>
      </div>;
    }) : <div className="empty"><span><ShoppingBasket size={30} /></span><strong>{t('empty')}</strong><p>{t('emptyHint')}</p></div>}</div>
    <div className="totals">
      <div><span>{t('subtotal')}</span><span>{money(total)}</span></div>
      <div className="grand"><span>{t('total')}</span><strong>{money(total)}</strong></div>
      <button className="primary full" type="button" disabled={!lines.length} onClick={open}>{t('checkout')} <ArrowRight size={18} /></button>
    </div>
  </aside>;
}

function Receipt({ receipt }: { receipt: DemoReceipt }) {
  const { lang, money, dateTime } = useI18n();
  const t = useCopy();
  return <article className="receipt">
    <header><span className="eyebrow">{t('receipt')}</span><h1>{receipt.merchant}</h1><span className="disclosure">{demoDisclosure[lang]}</span></header>
    <dl><div><dt>{t('details')}</dt><dd>{receipt.id}</dd></div><div><dt>{t('terminal')}</dt><dd>{receipt.terminal}</dd></div>
      <div><dt>{dateTime(receipt.occurredAt)}</dt><dd>{demoPaymentNames[receipt.payment][lang]}</dd></div></dl>
    <ul>{receipt.items.map((item) => <li key={item.productId}>
      <div><strong>{item.name[lang]}</strong><small>{item.quantity} × {money(item.unitPriceTiyin)}</small></div>
      <strong>{money(item.lineTotalTiyin)}</strong>
    </li>)}</ul>
    <div className="receipt-total"><span>{t('total')}</span><strong>{money(receipt.totalTiyin)}</strong></div>
  </article>;
}

function Countdown({ until }: { until: string }) {
  const t = useCopy();
  const [time, setTime] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setTime(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  const remaining = Math.max(0, Math.ceil((Date.parse(until) - time) / 1000));
  return <span className="countdown" aria-label={t('timer')}>{Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}</span>;
}

function DeliveryScreen({ receipt, delivery, run, busy, next }: {
  receipt: DemoReceipt; delivery: DemoDelivery | null; busy: boolean; next: () => void;
  run: (operation: 'handoff' | 'confirm' | 'cancel', code?: string) => void;
}) {
  const t = useCopy();
  const { lang, money } = useI18n();
  const [checkCode, setCheckCode] = useState('');
  const [qrFailed, setQrFailed] = useState(false);
  useEffect(() => { setCheckCode(''); setQrFailed(false); }, [delivery?.id]);
  const active = delivery && ['WAITING', 'CONNECTED', 'CONFIRMED'].includes(delivery.state);
  return <section className="delivery" aria-labelledby="delivery-title">
    <div className="delivery-summary">
      <div className="delivery-mark"><span /><span />{delivery?.state === 'COMPLETED' ? <Check size={46} /> : <NFC size={46} />}</div>
      <span className="eyebrow">{t('paid')}</span><h1 id="delivery-title">{t(delivery ? stateLabels[delivery.state] : 'ready')}</h1>
      <strong className="sale-total">{money(receipt.totalTiyin)}</strong>
      <small className="sale-id">{receipt.id}</small><span className="disclosure">{demoDisclosure[lang]}</span>
      {!delivery && <button type="button" className="primary" disabled={busy} onClick={() => void run('handoff')}><NFC size={19} />{t('send')}</button>}
      {delivery && ['EXPIRED', 'CANCELLED'].includes(delivery.state) &&
        <button type="button" className="primary" disabled={busy} onClick={() => void run('handoff')}>{t('retry')}</button>}
      <button type="button" className="secondary" disabled={busy} onClick={next}>{t('next')} <ArrowRight size={17} /></button>
    </div>
    {active && <div className="delivery-guide">
      <div className="guide-top"><h2>{t('tap')}</h2><Countdown until={delivery.expiresAt} /></div>
      <p>{t('codeHint')}</p>
      <strong className="pair-code">{delivery.code}</strong>
      <a className="text-button" href={delivery.nfcUrl} target="_blank" rel="noreferrer">{delivery.nfcUrl}</a>
      <div className="qr-row">
        {!qrFailed && <img width="160" height="160" src={demoApi + '/sales/' + receipt.id + '/qr/' + delivery.id} alt={t('qr')} onError={() => setQrFailed(true)} />}
        <div><QrCode size={23} /><p>{t('qr')}</p><a href={delivery.qrUrl} target="_blank" rel="noreferrer">{t('openPhone')} <ArrowDownRight size={14} /></a></div>
      </div>
      <form onSubmit={(event) => { event.preventDefault(); void run('confirm', checkCode); }}>
        <label htmlFor="confirm-code">{t('check')}</label>
        <div className="confirm-row"><input id="confirm-code" inputMode="numeric" maxLength={8} autoComplete="off" value={checkCode}
          onChange={(event) => setCheckCode(event.target.value.replace(/\D/g, ''))} disabled={delivery.state !== 'CONNECTED'} />
          <button type="submit" className="primary" disabled={busy || delivery.state !== 'CONNECTED' || checkCode.length !== 8}>{t('confirm')}</button></div>
      </form>
      <button type="button" className="text-button" disabled={busy} onClick={() => void run('cancel')}>{t('cancel')}</button>
    </div>}
  </section>;
}

function Market() {
  const t = useCopy();
  const lang = useI18n().lang;
  const money = useI18n().money;
  const describe = useErrorCopy();
  const [operator, setOperator] = useState<DemoOperator | null>(null);
  const [cart, setCart] = useState<Cart>({});
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>('all');
  const [panel, setPanel] = useState<Panel>('catalog');
  const [presenter, setPresenter] = useState(false);
  const [modal, setModal] = useState<'unlock' | 'pay' | null>(null);
  const [key, setKey] = useState('');
  const [payment, setPayment] = useState<DemoPayment>('cash');
  const [busy, setBusy] = useState(false);
  const [online, setOnline] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const sending = useRef(false);
  const checkout = useRef<{ key: string; payment: DemoPayment; items: Array<{ productId: string; quantity: number }> } | null>(null);

  useEffect(() => {
    let active = true;
    let timeout: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const snapshot = await request<DemoOperator>('/session');
        if (active) { setOperator(snapshot); setOnline(true); }
      } catch (err) {
        if (active && err instanceof DemoError && err.message === 'OPERATOR_REQUIRED') { setOperator(null); setOnline(true); }
        else if (active) setOnline(false);
      } finally {
        if (active) timeout = setTimeout(() => void refresh(), 1500);
      }
    }
    void refresh();
    return () => { active = false; clearTimeout(timeout); };
  }, []);

  function action(task: () => Promise<void>) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    void task().catch((err: unknown) => {
      if (err instanceof DemoError && err.message === 'OPERATOR_REQUIRED') {
        checkout.current = null;
        setOperator(null);
        setModal('unlock');
      } else setError(err);
    }).finally(() => { sending.current = false; setBusy(false); });
  }
  function change(id: string, delta: number) {
    setCart((previous) => {
      const next = { ...previous };
      const count = Math.max(0, Math.min(20, (next[id] ?? 0) + delta));
      if (count) next[id] = count;
      else delete next[id];
      return next;
    });
  }
  function unlock(event: FormEvent) {
    event.preventDefault();
    action(async () => {
      setOperator(await request<DemoOperator>('/session', 'POST', { key }));
      setKey('');
      setModal(Object.keys(cart).length ? 'pay' : null);
    });
  }
  function pay() {
    action(async () => {
      checkout.current ??= { key: crypto.randomUUID(), payment, items: Object.entries(cart).map(([productId, quantity]) => ({ productId, quantity })) };
      const { key: requestKey, ...payload } = checkout.current;
      const receipt = await request<DemoReceipt>('/sales', 'POST', payload, requestKey);
      checkout.current = null;
      setOperator((prior) => prior && ({ ...prior, latest: { receipt, delivery: prior.latest?.receipt.id === receipt.id ? prior.latest.delivery : null } }));
      setCart({});
      setModal(null);
      setPanel('delivery');
    });
  }
  function deliveryAction(receipt: DemoReceipt, operation: 'handoff' | 'confirm' | 'cancel', code?: string) {
    action(async () => {
      const d = await request<DemoDelivery>('/sales/' + receipt.id + '/' + operation, 'POST', code ? { checkCode: code } : undefined);
      setOperator((prior) => prior && ({ ...prior, latest: { receipt, delivery: d } }));
    });
  }

  const products = demoCatalog.filter((item) => (category === 'all' || item.category === category)
    && item.name[lang].toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const selected = demoCatalog.filter((item) => cart[item.id]);
  const total = selected.reduce((sum, item) => sum + item.priceTiyin * (cart[item.id] ?? 0), 0);
  const latest = operator?.latest;
  const stats = operator?.dashboard;
  const visiblePanel = panel === 'delivery' && !latest ? 'catalog' : panel;
  const changePanel = (value: Panel) => { setError(null); setPanel(value); };
  const sections = [
    ['transactions', stats?.transactions], ['receipts', stats?.receipts], ['nfc', stats?.nfcClaims], ['qrClaims', stats?.qrClaims],
    ['delivered', stats?.delivered], ['average', stats?.averageSeconds == null ? '—' : stats.averageSeconds + ' s'],
    ['paper', stats?.simulatedPaperAvoided],
  ] as const;

  return <>
    <Header online={online} presenter={() => { setPresenter(!presenter); if (latest) changePanel('delivery'); }} />
    <main className={presenter ? 'market presentation' : 'market'}>
      <nav className="workspace-nav" aria-label={t('terminal')}>
        <button className={visiblePanel === 'catalog' ? 'selected' : ''} onClick={() => changePanel('catalog')} type="button"><LayoutGrid size={17} />{t('catalog')}</button>
        {latest && <button className={visiblePanel === 'delivery' ? 'selected' : ''} onClick={() => changePanel('delivery')} type="button"><NFC size={18} />{t('resume')}</button>}
        <button className={visiblePanel === 'activity' ? 'selected' : ''} onClick={() => changePanel('activity')} type="button"><SquareMenu size={18} />{t('activity')}</button>
        <span className="terminal-label">{demoTerminal}</span>
      </nav>

      {!modal && <Notice text={error ? describe(error) : ''} />}
      {visiblePanel === 'catalog' && <div className="market-grid">
        <aside className="categories" aria-label={t('categories')}>
          <h2>{t('categories')}</h2>
          {(['all', ...demoCategories] as const).map((cat) => <button key={cat} type="button" aria-pressed={cat === category}
            onClick={() => setCategory(cat)}><span>{t(cat)}</span><ChevronRight size={15} /></button>)}
          <p className="terminal-foot"><span className="mini-dot" />{t('terminal')} · 01</p>
        </aside>
        <section className="catalog">
          <div className="catalog-head"><div><span className="eyebrow">Tapora Market</span><h1>{t('catalog')}</h1></div>
            <label className="search"><Search size={18} /><input type="search" aria-label={t('search')} placeholder={t('search')} value={query} onChange={(event) => setQuery(event.target.value)} /></label></div>
          {products.length ? <div className="product-grid">{products.map((product) =>
            <article className="product" key={product.id}>
              <div className="photo" data-photo={photoIds.get(product.id)} />
              <div className="product-body"><span className="category-label">{t(product.category)}</span><h2>{product.name[lang]}</h2>
                <div className="product-price"><strong>{money(product.priceTiyin)}</strong><button className="add"
                  type="button" aria-label={t('add') + ' ' + product.name[lang]} title={t('add')} disabled={(cart[product.id] ?? 0) >= 20}
                  onClick={() => change(product.id, 1)}><Plus size={19} /></button></div></div>
            </article>)}</div> : <p className="empty">{t('noProducts')}</p>}
        </section>
        <CartPanel cart={cart} change={change} clear={() => setCart({})} open={() => {
          setError(null); setModal(operator ? 'pay' : 'unlock');
        }} />
      </div>}
      {visiblePanel === 'delivery' && latest && <DeliveryScreen receipt={latest.receipt} delivery={latest.delivery} busy={busy}
        run={(operation, code) => deliveryAction(latest.receipt, operation, code)} next={() => changePanel('catalog')} />}
      {visiblePanel === 'activity' && <section className="activity">
        <h1>{t('activity')}</h1>
        {stats ? <><div className="stats">{sections.map(([label, value]) =>
          <article key={label}><span>{t(label)}</span><strong>{value}</strong></article>)}</div>
          <button className="secondary" type="button" disabled={busy} onClick={() => {
            if (window.confirm(t('resetConfirm'))) action(async () => {
              setOperator(await request<DemoOperator>('/session/sales', 'DELETE'));
              setCart({}); checkout.current = null;
            });
          }}>{t('reset')}</button></> : <button className="primary" type="button" onClick={() => setModal('unlock')}><LockKeyhole size={16} />{t('unlock')}</button>}
      </section>}
      {modal && <Dialog close={() => { setModal(null); setError(null); }} busy={busy || checkout.current !== null}>
        <span className="eyebrow">{t('mode')}</span><h2>{t(modal === 'unlock' ? 'unlock' : 'payment')}</h2>
        {modal === 'unlock' ? <form onSubmit={unlock}>
          <label htmlFor="operator-key">{t('key')}</label><input id="operator-key" type="password" autoComplete="off" required value={key} onChange={(event) => setKey(event.target.value)} />
          <button className="primary full" disabled={busy} type="submit"><LockKeyhole size={17} />{t('unlock')}</button>
        </form> : <>
          <p className="muted">{t('simulated')}</p>
          <ul className="payment-lines">{selected.map((item) => <li key={item.id}><span>{cart[item.id]} × {item.name[lang]}</span><strong>{money(item.priceTiyin * (cart[item.id] ?? 0))}</strong></li>)}</ul>
          <div className="grand"><span>{t('total')}</span><strong>{money(total)}</strong></div>
          <fieldset className="methods">
            <legend>{t('choose')}</legend>
            {demoPayments.map((method) => {
              const Icon = payments[method];
              return <label key={method}><input type="radio" name="payment" value={method} checked={payment === method}
                disabled={busy || checkout.current !== null} onChange={() => setPayment(method)} /><Icon size={20} />{demoPaymentNames[method][lang]}</label>;
            })}
          </fieldset>
          <button className="primary full" disabled={busy} type="button" onClick={pay}>
            {busy && <LoaderCircle className="spinner" size={18} />}{t(busy ? 'preparing' : 'pay')}</button>
        </>}
        <Notice text={error ? describe(error) : ''} />
      </Dialog>}
    </main>
  </>;
}

function Phone() {
  const t = useCopy();
  const describe = useErrorCopy();
  const { lang } = useI18n();
  const terminal = location.pathname === demoPath + '/tap/' + demoTerminal ? demoTerminal : undefined;
  const [code, setCode] = useState(() => new URLSearchParams(location.hash.slice(1)).get('code') ?? '');
  const [id, setId] = useState(() => location.pathname.startsWith(demoPath + '/receive/')
    ? location.pathname.slice((demoPath + '/receive/').length) : '');
  const [guest, setGuest] = useState<DemoGuest | null>(null);
  const [online, setOnline] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const connecting = useRef(false);
  const autoAttempted = useRef(false);

  useEffect(() => {
    if (location.hash) history.replaceState(null, '', location.pathname);
  }, []);
  useEffect(() => {
    if (!id) return;
    let active = true;
    let timeout: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        let latest = await request<DemoGuest>('/guest/' + id);
        if (!active) return;
        if (latest.state === 'CONFIRMED') latest = await request<DemoGuest>('/guest/' + id + '/claim', 'POST');
        if (!active) return;
        setGuest(latest); setOnline(true); setError(null);
        if (!['CANCELLED', 'EXPIRED'].includes(latest.state)) timeout = setTimeout(() => void poll(), latest.receipt ? 5000 : 1400);
      } catch (err) {
        if (!active) return;
        setOnline(err instanceof DemoError); setError(err);
        if (err instanceof DemoError && err.message === 'NOT_FOUND') setGuest(null);
        else timeout = setTimeout(() => void poll(), 2500);
      }
    }
    void poll();
    return () => { active = false; clearTimeout(timeout); };
  }, [id]);

  const connectCode = useCallback((saleCode: string) => {
    if (connecting.current) return;
    connecting.current = true;
    setError(null); setBusy(true);
    void request<DemoGuest>('/connect', 'POST', { ...(saleCode ? { code: saleCode } : {}), ...(terminal ? { terminal } : {}) })
      .then((result) => {
        setGuest(result); setId(result.id); setOnline(true);
        history.replaceState(null, '', demoPath + '/receive/' + result.id);
      }).catch(setError).finally(() => { setBusy(false); connecting.current = false; });
  }, [terminal]);

  useEffect(() => {
    if (terminal && !id && !code && !autoAttempted.current) {
      autoAttempted.current = true;
      connectCode('');
    }
  }, [terminal, id, code, connectCode]);

  function connect(event: FormEvent) {
    event.preventDefault();
    connectCode(code);
  }

  return <><Header online={online} /><main className="phone">
    <Notice text={error ? describe(error) : ''} />
    {guest?.receipt ? <>
      <div className="phone-success" role="status"><Check size={19} />{t('claimed')}</div>
      <Receipt receipt={guest.receipt} />
      <a className="primary full" href={demoApi + '/guest/' + id + '/pdf?lang=' + lang}>{t('download')}</a>
    </> : <section className="phone-pane">
      <div className="phone-icon"><NFC size={34} /></div>
      <h1>{guest ? t(stateLabels[guest.state]) : t('receipt')}</h1>
      {guest && ['CONNECTED', 'CONFIRMED'].includes(guest.state) && <><p>{t('show')}</p>
        <strong className="pair-code" aria-label={t('check')}>{guest.checkCode}</strong><Countdown until={guest.expiresAt} /></>}
      {!id && <form onSubmit={connect}><p>{t(terminal ? 'nfcQuickHint' : 'codeHint')}</p><label htmlFor="sale-code">{t('code')}</label>
        <input id="sale-code" autoComplete="off" maxLength={12} spellCheck={false} value={code}
          onChange={(event) => setCode(event.target.value.toUpperCase().replace(/[^0-9A-F]/g, ''))} />
        <button className="primary full" disabled={busy || !(terminal && !code) && !/^[A-F0-9]{12}$/.test(code)} type="submit">{t('connect')}</button></form>}
      {id && !guest && !error && <LoaderCircle className="spinner" size={25} />}
      {id && (guest?.state === 'EXPIRED' || guest?.state === 'CANCELLED' || Boolean(error) && !guest) &&
        <a className="secondary full" href={demoPath + '/tap/' + demoTerminal}>{t('retry')}</a>}
    </section>}
  </main></>;
}

createRoot(document.getElementById('root')!).render(
  <LanguageProvider>{location.pathname.replace(/\/$/, '') === demoPath ? <Market /> : <Phone />}</LanguageProvider>,
);
