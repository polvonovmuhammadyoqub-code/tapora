import type { ReceiptDetail, ReceiptSummary } from '@tapora/shared';
import type { Lang } from '@tapora/shared/i18n';

export type SpendCategory = 'groceries' | 'cafe' | 'electronics' | 'pharmacy' | 'other';

export const CATEGORY_COLORS: Record<SpendCategory, string> = {
  groceries: '#0E6B4B',
  cafe: '#1FB881',
  electronics: '#2B6CB0',
  pharmacy: '#D69E2E',
  other: '#6C7F79',
};

export const CATEGORY_LABELS: Record<Lang, Record<SpendCategory, string>> = {
  uz: {
    groceries: 'Oziq-ovqat va bozor',
    cafe: 'Kafe va ichimliklar',
    electronics: 'Texnika',
    pharmacy: 'Dorixona',
    other: 'Boshqa xaridlar',
  },
  ru: {
    groceries: 'Продукты и маркет',
    cafe: 'Кафе и напитки',
    electronics: 'Электроника',
    pharmacy: 'Аптека',
    other: 'Другое',
  },
  en: {
    groceries: 'Groceries & Market',
    cafe: 'Cafe & Drinks',
    electronics: 'Electronics',
    pharmacy: 'Pharmacy',
    other: 'Other Retail',
  },
};

export function classifyItemOrMerchant(text: string): SpendCategory {
  const s = text.toLowerCase();
  if (/(bread|non|milk|sut|tea|choy|market|korzinka|havas|chorsu|apple|rice|oil|sugar|water|suv|samsa)/.test(s)) {
    return 'groceries';
  }
  if (/(café|cafe|coffee|espresso|latte|registan|burger|plov|restaurant|osh)/.test(s)) {
    return 'cafe';
  }
  if (/(phone|laptop|cable|charger|ssd|tv|airpods|texno|mediapark|elektron)/.test(s)) {
    return 'electronics';
  }
  if (/(aptek|pharm|vitamin|dorixona|tablet)/.test(s)) {
    return 'pharmacy';
  }
  return 'other';
}

export interface PriceObservation {
  merchantName: string;
  storeName: string;
  unitPriceTiyin: number;
  occurredAt: string;
  receiptId: string;
}

export interface PriceSeries {
  productName: string;
  observations: PriceObservation[];
  minTiyin: number;
  maxTiyin: number;
  latestTiyin: number;
}

export function buildPriceHistory(details: ReceiptDetail[]): PriceSeries[] {
  const map = new Map<string, { displayName: string; obs: PriceObservation[] }>();
  for (const receipt of details) {
    for (const item of receipt.items) {
      const key = item.name.trim().toLowerCase();
      const bucket = map.get(key) ?? { displayName: item.name.trim(), obs: [] };
      bucket.obs.push({
        merchantName: receipt.merchantName,
        storeName: receipt.storeName,
        unitPriceTiyin: item.unitPriceTiyin,
        occurredAt: receipt.occurredAt,
        receiptId: receipt.id,
      });
      map.set(key, bucket);
    }
  }

  return Array.from(map.values())
    .map(({ displayName, obs }) => {
      const sorted = [...obs].sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));
      const prices = sorted.map((o) => o.unitPriceTiyin);
      return {
        productName: displayName,
        observations: sorted,
        minTiyin: Math.min(...prices),
        maxTiyin: Math.max(...prices),
        latestTiyin: sorted[0]?.unitPriceTiyin ?? 0,
      };
    })
    .sort((a, b) => b.observations.length - a.observations.length || a.productName.localeCompare(b.productName));
}

export function computeEcoImpact(receipts: ReceiptSummary[], details: ReceiptDetail[]) {
  const receiptCount = receipts.length;
  const totalLines = details.reduce((acc, r) => acc + r.items.length, 0);
  // Standard thermal receipt: ~18cm base + ~2.2cm per item line; ~1.1g thermal paper per receipt
  const paperCm = receiptCount * 18 + totalLines * 2.2;
  const paperMeters = Number((paperCm / 100).toFixed(2));
  const thermalGrams = Math.round(receiptCount * 1.1 + totalLines * 0.14);
  const co2Grams = Math.round(thermalGrams * 2.8);
  return { receiptCount, paperMeters, thermalGrams, co2Grams };
}

export function answerReceiptQuestion(
  prompt: string,
  receipts: ReceiptSummary[],
  details: ReceiptDetail[],
  lang: Lang,
  money: (t: number) => string,
  dateTime: (iso: string) => string,
): string {
  const q = prompt.trim().toLowerCase();
  if (receipts.length === 0) {
    return lang === 'uz'
      ? 'Hozircha hisobingizda saqlangan cheklar yoʻq. Kassadan QR yoki NFC orqali chek qoʻshing.'
      : lang === 'ru'
        ? 'В вашем аккаунте пока нет сохранённых чеков. Отсканируйте QR или NFC на кассе.'
        : 'You have no saved receipts yet. Claim one via QR or NFC to analyze your spending.';
  }

  const totalTiyin = receipts.reduce((s, r) => s + r.totalTiyin, 0);
  const maxReceipt = receipts.reduce((best, r) => (r.totalTiyin > best.totalTiyin ? r : best), receipts[0]!);
  const byMerchant = new Map<string, number>();
  for (const r of receipts) {
    byMerchant.set(r.merchantName, (byMerchant.get(r.merchantName) ?? 0) + r.totalTiyin);
  }
  const topMerchant = Array.from(byMerchant.entries()).sort((a, b) => b[1] - a[1])[0];

  if (/(max|eng katta|eng qimmat|самый дорогой|макс)/.test(q)) {
    return lang === 'uz'
      ? `Eng katta chek: ${maxReceipt.merchantName} (${maxReceipt.storeName}) — ${money(maxReceipt.totalTiyin)}, sana: ${dateTime(maxReceipt.occurredAt)}.`
      : lang === 'ru'
        ? `Самый крупный чек: ${maxReceipt.merchantName} (${maxReceipt.storeName}) — ${money(maxReceipt.totalTiyin)} от ${dateTime(maxReceipt.occurredAt)}.`
        : `Highest receipt: ${maxReceipt.merchantName} (${maxReceipt.storeName}) for ${money(maxReceipt.totalTiyin)} on ${dateTime(maxReceipt.occurredAt)}.`;
  }

  // Product match in details
  const matchedItems: Array<{ name: string; price: number; merchant: string }> = [];
  for (const d of details) {
    for (const item of d.items) {
      if (q.length >= 2 && item.name.toLowerCase().includes(q)) {
        matchedItems.push({ name: item.name, price: item.unitPriceTiyin, merchant: d.merchantName });
      }
    }
  }
  if (matchedItems.length > 0) {
    const sample = matchedItems[0]!;
    return lang === 'uz'
      ? `"${sample.name}" boʻyicha ${matchedItems.length} ta yozuv topildi. Soʻnggi narx: ${money(sample.price)} (${sample.merchant}).`
      : lang === 'ru'
        ? `По товару «${sample.name}» найдено записей: ${matchedItems.length}. Последняя цена: ${money(sample.price)} (${sample.merchant}).`
        : `Found ${matchedItems.length} entries matching "${sample.name}". Latest unit price: ${money(sample.price)} at ${sample.merchant}.`;
  }

  return lang === 'uz'
    ? `Sizda jami ${receipts.length} ta chek bor, umumiy xarajat: ${money(totalTiyin)}. Eng koʻp xarajat qilingan joy: ${topMerchant?.[0] ?? '—'} (${money(topMerchant?.[1] ?? 0)}).`
    : lang === 'ru'
      ? `У вас сохранено чеков: ${receipts.length} на общую сумму ${money(totalTiyin)}. Лидер по тратам: ${topMerchant?.[0] ?? '—'} (${money(topMerchant?.[1] ?? 0)}).`
      : `You have ${receipts.length} claimed receipts totaling ${money(totalTiyin)}. Top merchant: ${topMerchant?.[0] ?? '—'} (${money(topMerchant?.[1] ?? 0)}).`;
}
