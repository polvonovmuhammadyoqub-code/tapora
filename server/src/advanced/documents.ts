import { fileURLToPath } from 'node:url';
import type { Response } from 'express';
import PDFDocument from 'pdfkit';
import writeXlsxFile from 'write-excel-file/node';
import { demoDisclosure, demoPaymentNames, type DemoLanguage, type DemoReceipt, type ReceiptDetail } from '@tapora/shared';
import type { AnalyticsReport } from './analytics.js';

const font = fileURLToPath(new URL('../../assets/NotoSans-Regular.ttf', import.meta.url));

function pdf(title: string, body: (doc: PDFKit.PDFDocument) => void) {
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 45, font, info: { Title: title } });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.fontSize(22).text(title).moveDown();
    doc.fontSize(11);
    body(doc);
    doc.end();
  });
}

function uzs(value: string | number) {
  const amount = BigInt(value);
  const absolute = amount < 0n ? -amount : amount;
  return `${amount < 0n ? '-' : ''}${absolute / 100n}.${String(absolute % 100n).padStart(2, '0')} UZS`;
}

function reportRows(report: AnalyticsReport): Array<[string, string | number]> {
  return [
    ['From (local date, inclusive)', report.startDate], ['To (local date, exclusive)', report.endDateExclusive],
    ['Timezone', report.timezone], ['Currency', report.currency], ['Transactions', report.transactionCount],
    ['Gross revenue (tiyin)', report.revenueTiyin], ['Refund records', report.refundCount],
    ['Refund amount (tiyin)', report.refundTiyin], ['Net sales (tiyin)', report.netSalesTiyin],
    ['Average gross receipt (tiyin)', report.averageReceiptTiyin],
  ];
}

export function reportWorkbook(report: AnalyticsReport) {
  return writeXlsxFile([
    { sheet: 'Summary', data: [['TAPORA sales', 'Non-fiscal data'], ...reportRows(report)] },
    {
      sheet: 'Payment methods', data: [
        ['Payment method', 'Transactions', 'Refunds', 'Revenue (tiyin)', 'Refunds (tiyin)', 'Net sales (tiyin)'],
        ...report.paymentMethods.map((row) => [
          row.paymentMethod, row.transactionCount, row.refundCount, row.revenueTiyin, row.refundTiyin, row.netSalesTiyin,
        ]),
      ],
    },
    {
      sheet: 'Products', data: [
        ['Product', 'Product ID', 'Quantity', 'Transactions', 'Gross revenue (tiyin)'],
        ...report.products.map((row) => [row.name, row.productId, row.unitsSold, row.transactionCount, row.revenueTiyin]),
      ],
    },
  ]).toBuffer();
}

export function reportPdf(report: AnalyticsReport) {
  return pdf('TAPORA sales report', (doc) => {
    doc.text('Non-fiscal sales data').moveDown();
    for (const [label, value] of reportRows(report)) doc.text(`${label}: ${value}`);
    doc.moveDown().fontSize(15).text('Payment methods').fontSize(11);
    for (const row of report.paymentMethods) {
      doc.text(`${row.paymentMethod}  |  ${row.transactionCount} sales, ${row.refundCount} refunds`);
      doc.text(`Gross ${uzs(row.revenueTiyin)}  |  Refunds ${uzs(row.refundTiyin)}  |  Net ${uzs(row.netSalesTiyin)}`).moveDown(0.5);
    }
    doc.moveDown().fontSize(15).text('Product performance').fontSize(11);
    for (const row of report.products) {
      doc.text(`${row.name}  |  ${row.unitsSold} units  |  ${uzs(row.revenueTiyin)} gross`);
    }
  });
}

const receiptCopy = {
  en: ['TAPORA digital receipt', 'Non-fiscal copy. Keep the original fiscal receipt from the merchant.', 'Receipt', 'Total', 'en-GB'],
  uz: ['TAPORA raqamli cheki', 'Nofiskal nusxa. Savdo nuqtasi bergan asl fiskal chekni saqlang.', 'Chek', 'Jami', 'uz-UZ'],
  ru: ['Цифровой чек TAPORA', 'Нефискальная копия. Сохраните оригинал фискального чека.', 'Чек', 'Итого', 'ru-RU'],
} as const;

export function receiptPdf(receipt: ReceiptDetail, language: keyof typeof receiptCopy = 'en') {
  const [title, nonFiscal, numberLabel, totalLabel, locale] = receiptCopy[language];
  return pdf(title, (doc) => {
    doc.text(nonFiscal).moveDown();
    const occurred = new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Tashkent',
    }).format(new Date(receipt.occurredAt));
    doc.text(receipt.merchantName).text(receipt.storeName).text(`${occurred} (Asia/Tashkent)`)
      .text(`${numberLabel} ${receipt.id}`).moveDown();
    for (const item of receipt.items) {
      doc.text(`${item.name}  |  ${item.quantity} × ${uzs(item.unitPriceTiyin)}  |  ${uzs(item.lineTotalTiyin)}`);
    }
    doc.moveDown().fontSize(15).text(`${totalLabel} ${uzs(receipt.totalTiyin)}`);
  });
}

export function demoReceiptPdf(receipt: DemoReceipt, language: DemoLanguage) {
  const [, , numberLabel, totalLabel, locale] = receiptCopy[language];
  return pdf('Tapora Market', (doc) => {
    doc.fontSize(15).text(demoDisclosure[language]).moveDown().fontSize(11);
    const occurred = new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Tashkent',
    }).format(new Date(receipt.occurredAt));
    doc.text(`${numberLabel} ${receipt.id}`).text(receipt.terminal).text(occurred)
      .text(demoPaymentNames[receipt.payment][language]).moveDown();
    for (const item of receipt.items) {
      doc.text(`${item.name[language]}  |  ${item.quantity} × ${uzs(item.unitPriceTiyin)}  |  ${uzs(item.lineTotalTiyin)}`);
    }
    doc.moveDown().fontSize(15).text(`${totalLabel} ${uzs(receipt.totalTiyin)}`);
  });
}

export function attachment(res: Response, body: Buffer, filename: string, type: 'pdf' | 'xlsx') {
  res.set({
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Content-Type': type === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  }).send(body);
}
