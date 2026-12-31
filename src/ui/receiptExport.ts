import type { CartEntry, Language } from '../store/useMarketStore';
import type { RecipeBundle } from '../data/catalog';

export interface ReceiptPayload {
  lang: Language;
  entries: CartEntry[];
  subtotal: number;
  discount: number;
  vat: number;
  total: number;
  bundle: RecipeBundle | null | undefined;
  timestamp: string;
  receiptNo: string;
}

/** Deterministic high-contrast barcode drawer used both on-screen & in 2x Retina PNG export */
export function drawBarcode(
  ctx: CanvasRenderingContext2D,
  code: string,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  ctx.fillStyle = '#0F172A';
  const totalModules = 76;
  const modW = w / totalModules;
  let hash = 2166136261;
  for (let i = 0; i < code.length; i++) {
    hash ^= code.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  for (let m = 0; m < totalModules; m++) {
    const guard = m === 0 || m === 2 || m === totalModules - 1 || m === totalModules - 3 || m === 38;
    const bit = guard || (((hash >>> (m % 24)) ^ (m * 13 + code.charCodeAt(m % code.length))) & 1) === 1;
    if (bit) {
      const barH = guard ? h : h - 8;
      ctx.fillRect(x + m * modW, y, Math.max(1, modW * 0.82), barH);
    }
  }
}

/**
 * Upgrade #5: Renders a crisp 2x Retina serrated thermal paper receipt offscreen and downloads PNG.
 */
export function downloadThermalReceiptPng(data: ReceiptPayload): void {
  const scale = 2;
  const width = 380;
  const rowH = 38;
  const baseH = 380 + data.entries.length * rowH + (data.discount > 0 ? 28 : 0);

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = baseH * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);

  const isAr = data.lang === 'ar';

  // Transparent outer margin + serrated thermal paper body
  const pad = 12;
  const pw = width - pad * 2;
  const ph = baseH - pad * 2;

  ctx.save();
  ctx.beginPath();
  const teeth = 26;
  const toothW = pw / teeth;
  // Top serrated edge
  ctx.moveTo(pad, pad + 6);
  for (let i = 0; i < teeth; i++) {
    ctx.lineTo(pad + (i + 0.5) * toothW, pad);
    ctx.lineTo(pad + (i + 1) * toothW, pad + 6);
  }
  ctx.lineTo(pad + pw, pad + ph - 6);
  // Bottom serrated edge
  for (let i = teeth - 1; i >= 0; i--) {
    ctx.lineTo(pad + (i + 0.5) * toothW, pad + ph);
    ctx.lineTo(pad + i * toothW, pad + ph - 6);
  }
  ctx.closePath();
  ctx.fillStyle = '#FBF9F4';
  ctx.shadowColor = 'rgba(15,23,42,0.18)';
  ctx.shadowBlur = 14;
  ctx.fill();
  ctx.restore();

  // Brand Header
  ctx.fillStyle = '#E31837';
  ctx.font = isAr ? '900 28px "Cairo", sans-serif' : '900 26px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(isAr ? 'تازة ماركت • TAZA' : 'TAZA MARKET', width / 2, 58);

  ctx.fillStyle = '#64748B';
  ctx.font = '500 11px "IBM Plex Mono", monospace';
  ctx.fillText(isAr ? 'المتجر التفاعلي ثلاثي الأبعاد • كاشير ٢' : '3D Flagship Market • Lane 2', width / 2, 80);
  ctx.fillText(`${data.timestamp}  #${data.receiptNo}`, width / 2, 98);

  // Dashed divider
  const drawDash = (y: number) => {
    ctx.save();
    ctx.strokeStyle = '#CBD5E1';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(pad + 18, y);
    ctx.lineTo(width - pad - 18, y);
    ctx.stroke();
    ctx.restore();
  };

  drawDash(116);

  // Item rows
  let y = 142;
  const cur = isAr ? 'ج.م' : 'EGP';
  data.entries.forEach(({ sku, qty }) => {
    const name = isAr ? sku.nameAr : sku.nameEn;
    ctx.fillStyle = '#0F172A';
    ctx.font = isAr ? '700 13px "Cairo", sans-serif' : '600 13px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = isAr ? 'right' : 'left';
    ctx.fillText(name, isAr ? width - pad - 20 : pad + 20, y);

    ctx.fillStyle = '#0F172A';
    ctx.font = '700 13px "IBM Plex Mono", monospace';
    ctx.textAlign = isAr ? 'left' : 'right';
    ctx.fillText(`${(sku.price * qty).toLocaleString()} ${cur}`, isAr ? pad + 20 : width - pad - 20, y);

    ctx.fillStyle = '#64748B';
    ctx.font = '500 11px "IBM Plex Mono", monospace';
    ctx.textAlign = isAr ? 'right' : 'left';
    ctx.fillText(`${qty} × ${sku.price} ${cur}  (${isAr ? sku.weightAr : sku.weightEn})`, isAr ? width - pad - 20 : pad + 20, y + 16);
    y += rowH;
  });

  drawDash(y + 4);
  y += 28;

  const drawSummaryRow = (label: string, val: string, bold = false, accent = false) => {
    ctx.fillStyle = accent ? '#16A34A' : '#0F172A';
    ctx.font = bold
      ? isAr
        ? '900 18px "Cairo", sans-serif'
        : '800 18px "Plus Jakarta Sans", sans-serif'
      : isAr
      ? '600 13px "Cairo", sans-serif'
      : '500 13px "IBM Plex Mono", monospace';
    ctx.textAlign = isAr ? 'right' : 'left';
    ctx.fillText(label, isAr ? width - pad - 20 : pad + 20, y);

    ctx.font = bold ? '900 18px "IBM Plex Mono", monospace' : '600 13px "IBM Plex Mono", monospace';
    ctx.textAlign = isAr ? 'left' : 'right';
    ctx.fillText(val, isAr ? pad + 20 : width - pad - 20, y);
    y += bold ? 32 : 22;
  };

  drawSummaryRow(isAr ? 'المجموع الفرعي' : 'Subtotal', `${data.subtotal.toLocaleString()} ${cur}`);
  if (data.discount > 0) {
    drawSummaryRow(
      isAr ? `خصم الباقة (-${data.bundle?.discountPercent ?? 15}%)` : `Bundle Discount (-${data.bundle?.discountPercent ?? 15}%)`,
      `-${data.discount.toLocaleString()} ${cur}`,
      false,
      true
    );
  }
  drawSummaryRow(isAr ? 'ضريبة القيمة المضافة ١٤٪' : 'VAT 14%', `${data.vat.toLocaleString()} ${cur}`);
  y += 6;
  drawSummaryRow(isAr ? 'الإجمالي' : 'TOTAL', `${data.total.toLocaleString()} ${cur}`, true);

  // Barcode
  drawBarcode(ctx, `TAZA${data.receiptNo}${data.total}`, pad + 38, y + 6, pw - 76, 54);
  ctx.fillStyle = '#64748B';
  ctx.font = '500 10px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`* TAZA-${data.receiptNo} *`, width / 2, y + 74);

  ctx.fillStyle = '#94A3B8';
  ctx.font = isAr ? '600 11px "Cairo", sans-serif' : '500 11px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(
    isAr ? 'شكراً لتسوقك في تازة 3D — تجربة تفاعلية' : 'Thank you for visiting TAZA 3D Flagship Market!',
    width / 2,
    y + 98
  );

  const link = document.createElement('a');
  link.download = `taza-receipt-${data.receiptNo}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}
