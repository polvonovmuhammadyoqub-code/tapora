import type { ReceiptDetail } from './index.js';

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5_000);
}

function escapeCsvCell(raw: string | number | boolean): string {
  const text = String(raw);
  const formulaSafe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${formulaSafe.replace(/"/g, '""')}"`;
}

export function downloadCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | boolean>>,
) {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, filename.endsWith('.csv') ? filename : `${filename}.csv`);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function buildJpegPdf(jpegBytes: Uint8Array, widthPx: number, heightPx: number): Blob {
  const encoder = new TextEncoder();
  const ptWidth = 595;
  const ptHeight = Math.max(240, Math.round((heightPx / widthPx) * ptWidth));
  const contentStream = `q ${ptWidth} 0 0 ${ptHeight} 0 0 cm /Im0 Do Q\n`;

  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let cursor = 0;

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    cursor += bytes.length;
  };
  const pushText = (text: string) => pushBytes(encoder.encode(text));

  pushText('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  const startObj = (id: number, body: string) => {
    offsets[id] = cursor;
    pushText(`${id} 0 obj\n${body}\nendobj\n`);
  };

  startObj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  startObj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  startObj(
    3,
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${ptWidth} ${ptHeight}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`,
  );

  offsets[4] = cursor;
  pushText(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${widthPx} /Height ${heightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`,
  );
  pushBytes(jpegBytes);
  pushText('\nendstream\nendobj\n');

  startObj(5, `<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream`);

  const xrefOffset = cursor;
  pushText(`xref\n0 6\n0000000000 65535 f \n`);
  for (let id = 1; id <= 5; id++) {
    pushText(`${String(offsets[id] ?? 0).padStart(10, '0')} 00000 n \n`);
  }
  pushText(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const merged = new Uint8Array(cursor);
  let pos = 0;
  for (const chunk of chunks) {
    merged.set(chunk, pos);
    pos += chunk.length;
  }
  return new Blob([merged], { type: 'application/pdf' });
}

function canvasToPdf(canvas: HTMLCanvasElement, filename: string) {
  const dataUrl = canvas.toDataURL('image/jpeg', 0.94);
  const base64 = dataUrl.split(',')[1] ?? '';
  const pdf = buildJpegPdf(base64ToBytes(base64), canvas.width, canvas.height);
  triggerDownload(pdf, filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

export interface ReceiptPdfLabels {
  nonFiscal: string;
  receiptTitle: string;
  storeLabel: string;
  dateLabel: string;
  totalLabel: string;
  footerNote: string;
  formatMoney: (tiyin: number) => string;
  formatDate: (iso: string) => string;
}

export function downloadReceiptPdf(receipt: ReceiptDetail, labels: ReceiptPdfLabels) {
  const width = 1000;
  const rowHeight = 64;
  const height = Math.max(760, 460 + receipt.items.length * rowHeight);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#F7F6F1';
  ctx.fillRect(0, 0, width, height);

  // White receipt card
  const pad = 56;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(pad, pad, width - pad * 2, height - pad * 2);
  ctx.strokeStyle = '#DCE4DE';
  ctx.lineWidth = 2;
  ctx.strokeRect(pad, pad, width - pad * 2, height - pad * 2);

  // Emerald header bar
  ctx.fillStyle = '#0E6B4B';
  ctx.fillRect(pad, pad, width - pad * 2, 118);

  ctx.fillStyle = '#C9F27B';
  ctx.font = 'bold 28px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('TAPORA', pad + 40, pad + 58);

  ctx.fillStyle = '#E6F5EE';
  ctx.font = '500 20px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(labels.receiptTitle, pad + 40, pad + 92);

  // Non-fiscal pill
  ctx.fillStyle = '#C9F27B';
  const badgeText = labels.nonFiscal.toUpperCase();
  ctx.font = 'bold 18px "Segoe UI", system-ui, sans-serif';
  const badgeW = ctx.measureText(badgeText).width + 36;
  ctx.fillRect(width - pad - badgeW - 36, pad + 38, badgeW, 42);
  ctx.fillStyle = '#093D2D';
  ctx.fillText(badgeText, width - pad - badgeW - 18, pad + 66);

  let y = pad + 178;
  ctx.fillStyle = '#111C1A';
  ctx.font = 'bold 34px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(fitText(ctx, receipt.merchantName, 760), pad + 40, y);

  y += 38;
  ctx.fillStyle = '#556862';
  ctx.font = '500 22px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(`${labels.storeLabel}: ${receipt.storeName}`, pad + 40, y);

  y += 32;
  ctx.fillText(`${labels.dateLabel}: ${labels.formatDate(receipt.occurredAt)} UZT`, pad + 40, y);

  y += 28;
  ctx.strokeStyle = '#DCE4DE';
  ctx.setLineDash([8, 8]);
  ctx.beginPath();
  ctx.moveTo(pad + 40, y);
  ctx.lineTo(width - pad - 40, y);
  ctx.stroke();
  ctx.setLineDash([]);

  y += 42;
  for (const item of receipt.items) {
    ctx.fillStyle = '#111C1A';
    ctx.font = '600 22px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(fitText(ctx, item.name, 520), pad + 40, y);

    const lineAmt = labels.formatMoney(item.lineTotalTiyin);
    ctx.textAlign = 'right';
    ctx.fillText(lineAmt, width - pad - 40, y);
    ctx.textAlign = 'left';

    ctx.fillStyle = '#6C7F79';
    ctx.font = '400 18px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(`${item.quantity} × ${labels.formatMoney(item.unitPriceTiyin)}`, pad + 40, y + 25);
    y += rowHeight;
  }

  y += 10;
  ctx.strokeStyle = '#111C1A';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(pad + 40, y);
  ctx.lineTo(width - pad - 40, y);
  ctx.stroke();

  y += 52;
  ctx.fillStyle = '#556862';
  ctx.font = '600 24px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(labels.totalLabel, pad + 40, y);

  ctx.fillStyle = '#0E6B4B';
  ctx.font = 'bold 36px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(labels.formatMoney(receipt.totalTiyin), width - pad - 40, y);
  ctx.textAlign = 'left';

  y += 52;
  ctx.fillStyle = '#6C7F79';
  ctx.font = '400 17px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(`ID: ${receipt.id}`, pad + 40, y);
  y += 28;
  ctx.fillText(fitText(ctx, labels.footerNote, 800), pad + 40, y);

  canvasToPdf(canvas, `tapora-receipt-${receipt.id.slice(0, 8)}.pdf`);
}

export function downloadReportPdf(options: {
  filename: string;
  title: string;
  subtitle: string;
  badge: string;
  kpis: Array<{ label: string; value: string }>;
  columns: string[];
  rows: string[][];
}) {
  const width = 1200;
  const maxRows = Math.min(options.rows.length, 28);
  const height = Math.max(820, 430 + maxRows * 42);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#0E6B4B';
  ctx.fillRect(0, 0, width, 120);

  ctx.fillStyle = '#C9F27B';
  ctx.font = 'bold 26px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('TAPORA', 48, 52);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 28px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(fitText(ctx, options.title, 760), 48, 92);

  ctx.fillStyle = '#C9F27B';
  ctx.font = 'bold 16px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(options.badge.toUpperCase(), width - 48, 52);
  ctx.fillStyle = '#D6EDE3';
  ctx.font = '400 17px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(fitText(ctx, options.subtitle, 450), width - 48, 90);
  ctx.textAlign = 'left';

  // KPI strip
  let y = 155;
  const kpiW = (width - 96 - Math.max(0, options.kpis.length - 1) * 16) / Math.max(1, options.kpis.length);
  options.kpis.forEach((kpi, idx) => {
    const x = 48 + idx * (kpiW + 16);
    ctx.fillStyle = '#F7F6F1';
    ctx.fillRect(x, y, kpiW, 88);
    ctx.strokeStyle = '#DCE4DE';
    ctx.strokeRect(x, y, kpiW, 88);
    ctx.fillStyle = '#556862';
    ctx.font = '500 16px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(fitText(ctx, kpi.label, kpiW - 24), x + 16, y + 32);
    ctx.fillStyle = '#111C1A';
    ctx.font = 'bold 24px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(fitText(ctx, kpi.value, kpiW - 24), x + 16, y + 68);
  });

  // Table header
  y = 285;
  const colCount = Math.max(1, options.columns.length);
  const colW = (width - 96) / colCount;
  ctx.fillStyle = '#EFF2EC';
  ctx.fillRect(48, y, width - 96, 42);
  ctx.fillStyle = '#111C1A';
  ctx.font = 'bold 16px "Segoe UI", system-ui, sans-serif';
  options.columns.forEach((col, i) => {
    ctx.fillText(fitText(ctx, col, colW - 14), 58 + i * colW, y + 27);
  });

  y += 42;
  ctx.font = '400 15px "Segoe UI", system-ui, sans-serif';
  options.rows.slice(0, maxRows).forEach((row, rIdx) => {
    if (rIdx % 2 === 1) {
      ctx.fillStyle = '#FAFBF8';
      ctx.fillRect(48, y, width - 96, 40);
    }
    ctx.strokeStyle = '#E8EEEA';
    ctx.beginPath();
    ctx.moveTo(48, y + 40);
    ctx.lineTo(width - 48, y + 40);
    ctx.stroke();

    ctx.fillStyle = '#111C1A';
    row.forEach((cell, cIdx) => {
      ctx.fillText(fitText(ctx, cell, colW - 14), 58 + cIdx * colW, y + 26);
    });
    y += 40;
  });

  canvasToPdf(canvas, options.filename);
}
