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
  customerHandle?: string;
  speedrunElapsed?: number | null;
}

/** Deterministic high-contrast barcode drawer used both on-screen & in PNG / Story exports */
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

function formatHandle(raw?: string): string {
  const clean = (raw ?? '').trim().slice(0, 22);
  if (!clean) return '';
  return clean.startsWith('@') ? clean.toUpperCase() : `@${clean.toUpperCase()}`;
}

/** Shared serrated thermal paper renderer at logical width=380, returns rendered height */
function drawThermalPaper(
  ctx: CanvasRenderingContext2D,
  data: ReceiptPayload,
  offsetX: number,
  offsetY: number,
  maxItems = 14
): number {
  const width = 380;
  const rowH = 38;
  const handle = formatHandle(data.customerHandle);
  const hasSpeedrun = typeof data.speedrunElapsed === 'number' && data.speedrunElapsed > 0;
  const shownEntries = data.entries.slice(0, maxItems);
  const extraCount = Math.max(0, data.entries.length - shownEntries.length);

  const extraHeadH = (handle ? 24 : 0) + (hasSpeedrun ? 38 : 0);
  const baseH =
    376 +
    extraHeadH +
    shownEntries.length * rowH +
    (extraCount > 0 ? 22 : 0) +
    (data.discount > 0 ? 26 : 0);

  const isAr = data.lang === 'ar';
  const cur = isAr ? 'ج.م' : 'EGP';
  const pad = 12;
  const pw = width - pad * 2;
  const ph = baseH - pad * 2;

  ctx.save();
  ctx.translate(offsetX, offsetY);

  // Serrated thermal paper silhouette
  ctx.save();
  ctx.beginPath();
  const teeth = 26;
  const toothW = pw / teeth;
  ctx.moveTo(pad, pad + 6);
  for (let i = 0; i < teeth; i++) {
    ctx.lineTo(pad + (i + 0.5) * toothW, pad);
    ctx.lineTo(pad + (i + 1) * toothW, pad + 6);
  }
  ctx.lineTo(pad + pw, pad + ph - 6);
  for (let i = teeth - 1; i >= 0; i--) {
    ctx.lineTo(pad + (i + 0.5) * toothW, pad + ph);
    ctx.lineTo(pad + i * toothW, pad + ph - 6);
  }
  ctx.closePath();
  ctx.fillStyle = '#FBF9F4';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.36)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 14;
  ctx.fill();
  ctx.restore();

  // Brand Header
  ctx.fillStyle = '#8E1426';
  ctx.font = isAr ? '900 28px "Cairo", sans-serif' : '700 28px "Cormorant Garamond", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(isAr ? 'تازة ماركت • TAZA' : 'TAZA MARKET', width / 2, 56);

  ctx.fillStyle = '#64748B';
  ctx.font = '500 11px "IBM Plex Mono", monospace';
  ctx.fillText(isAr ? 'المتجر التفاعلي ثلاثي الأبعاد • كاشير ٢' : '3D Flagship Market • Lane 02', width / 2, 78);
  ctx.fillText(`${data.timestamp}  •  #${data.receiptNo}`, width / 2, 96);

  let yCursor = 112;

  if (handle) {
    ctx.fillStyle = '#1E1B18';
    ctx.font = '700 12px "IBM Plex Mono", monospace';
    ctx.fillText(isAr ? `الضيف: ${handle}` : `GUEST: ${handle}`, width / 2, yCursor + 6);
    yCursor += 24;
  }

  if (hasSpeedrun) {
    ctx.save();
    ctx.strokeStyle = '#8E1426';
    ctx.fillStyle = 'rgba(142, 20, 38, 0.08)';
    ctx.lineWidth = 1.5;
    const bw = pw - 42;
    const bx = pad + 21;
    ctx.fillRect(bx, yCursor - 4, bw, 28);
    ctx.strokeRect(bx, yCursor - 4, bw, 28);
    ctx.fillStyle = '#8E1426';
    ctx.font = '700 11.5px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      isAr
        ? `★ تحدي 30ث معتمد • ${data.speedrunElapsed!.toFixed(1)} ثانية ★`
        : `★ 30S SPEEDRUN CERTIFIED • ${data.speedrunElapsed!.toFixed(1)}S ★`,
      width / 2,
      yCursor + 14
    );
    ctx.restore();
    yCursor += 38;
  }

  const drawDash = (y: number) => {
    ctx.save();
    ctx.strokeStyle = '#D6D0C4';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(pad + 18, y);
    ctx.lineTo(width - pad - 18, y);
    ctx.stroke();
    ctx.restore();
  };

  drawDash(yCursor);

  // Item rows
  let y = yCursor + 26;
  shownEntries.forEach(({ sku, qty }) => {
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
    ctx.fillText(
      `${qty} × ${sku.price} ${cur}  (${isAr ? sku.weightAr : sku.weightEn})`,
      isAr ? width - pad - 20 : pad + 20,
      y + 16
    );
    y += rowH;
  });

  if (extraCount > 0) {
    ctx.fillStyle = '#64748B';
    ctx.font = '600 11px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(isAr ? `+ ${extraCount} منتجات أخرى` : `+ ${extraCount} more items`, width / 2, y + 4);
    y += 22;
  }

  drawDash(y + 4);
  y += 28;

  const drawSummaryRow = (label: string, val: string, bold = false, accent = false) => {
    ctx.fillStyle = accent ? '#15803D' : '#0F172A';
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
      isAr
        ? `خصم الباقة (-${data.bundle?.discountPercent ?? 15}%)`
        : `Bundle Discount (-${data.bundle?.discountPercent ?? 15}%)`,
      `-${data.discount.toLocaleString()} ${cur}`,
      false,
      true
    );
  }
  drawSummaryRow(isAr ? 'ضريبة القيمة المضافة ١٤٪' : 'VAT 14%', `${data.vat.toLocaleString()} ${cur}`);
  y += 6;
  drawSummaryRow(isAr ? 'الإجمالي' : 'TOTAL', `${data.total.toLocaleString()} ${cur}`, true);

  // Barcode
  drawBarcode(ctx, `TAZA${data.receiptNo}${data.total}`, pad + 38, y + 6, pw - 76, 52);
  ctx.fillStyle = '#64748B';
  ctx.font = '500 10px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`* TAZA-${data.receiptNo} *`, width / 2, y + 72);

  ctx.fillStyle = '#94A3B8';
  ctx.font = isAr ? '600 11px "Cairo", sans-serif' : '500 11px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(
    isAr ? 'شكراً لتسوقك في تازة 3D — تجربة تفاعلية' : 'Thank you for visiting TAZA 3D Flagship Market!',
    width / 2,
    y + 96
  );

  ctx.restore();
  return baseH;
}

/**
 * Upgrade #5: Renders a crisp 2x Retina serrated thermal paper receipt PNG.
 */
export function downloadThermalReceiptPng(data: ReceiptPayload): void {
  const scale = 2;
  const width = 380;
  const handle = formatHandle(data.customerHandle);
  const hasSpeedrun = typeof data.speedrunElapsed === 'number' && data.speedrunElapsed > 0;
  const extraHeadH = (handle ? 24 : 0) + (hasSpeedrun ? 38 : 0);
  const baseH = 376 + extraHeadH + data.entries.length * 38 + (data.discount > 0 ? 26 : 0);

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = baseH * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);

  drawThermalPaper(ctx, data, 0, 0, 50);

  const link = document.createElement('a');
  link.download = `taza-receipt-${data.receiptNo}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

/**
 * V4 Viral Share Engine: Exports a 1080×1920 (9:16) Luxury Obsidian Instagram Story / TikTok / X Card PNG!
 */
export function downloadStoryCardPng(data: ReceiptPayload): void {
  const W = 1080;
  const H = 1920;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const isAr = data.lang === 'ar';

  // 1. Atmospheric Obsidian-Bordeaux Luxury Studio Backdrop
  const bg = ctx.createRadialGradient(W * 0.5, H * 0.34, 80, W * 0.5, H * 0.5, H * 0.72);
  bg.addColorStop(0, '#2c1518');
  bg.addColorStop(0.45, '#151110');
  bg.addColorStop(1, '#090808');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle champagne spotlight bloom behind receipt
  const glow = ctx.createRadialGradient(W * 0.5, H * 0.52, 40, W * 0.5, H * 0.52, 480);
  glow.addColorStop(0, 'rgba(216, 184, 120, 0.22)');
  glow.addColorStop(0.6, 'rgba(142, 20, 38, 0.10)');
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // 2. Editorial Champagne-Brass Architectural Frame + Corner Registration Ticks
  const frameInset = 54;
  ctx.strokeStyle = 'rgba(216, 184, 120, 0.34)';
  ctx.lineWidth = 2;
  ctx.strokeRect(frameInset, frameInset, W - frameInset * 2, H - frameInset * 2);

  // Corner brass L-brackets
  ctx.strokeStyle = '#d8b878';
  ctx.lineWidth = 4;
  const tick = 34;
  const corners: [number, number, number, number][] = [
    [frameInset, frameInset, 1, 1],
    [W - frameInset, frameInset, -1, 1],
    [frameInset, H - frameInset, 1, -1],
    [W - frameInset, H - frameInset, -1, -1],
  ];
  corners.forEach(([cx, cy, dx, dy]) => {
    ctx.beginPath();
    ctx.moveTo(cx + dx * tick, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy + dy * tick);
    ctx.stroke();
  });

  // 3. Top Editorial Title Masthead
  ctx.textAlign = 'center';
  ctx.fillStyle = '#d8b878';
  ctx.font = '600 22px "IBM Plex Mono", monospace';
  ctx.fillText(
    isAr ? 'متجر ثلاثي الأبعاد • تجربة تفاعلية' : 'INTERACTIVE 3D RETAIL FLAGSHIP',
    W / 2,
    146
  );

  ctx.fillStyle = '#f8f4ec';
  ctx.font = isAr ? '800 72px "Cairo", sans-serif' : '600 84px "Cormorant Garamond", Georgia, serif';
  ctx.fillText(isAr ? 'تازة ماركت' : 'TAZA MARKET', W / 2, 236);

  const handle = formatHandle(data.customerHandle);
  if (handle) {
    ctx.fillStyle = 'rgba(216, 184, 120, 0.9)';
    ctx.font = '600 26px "IBM Plex Mono", monospace';
    ctx.fillText(isAr ? `سلة ${handle}` : `CURATED BY ${handle}`, W / 2, 290);
  } else {
    ctx.fillStyle = 'rgba(248, 244, 236, 0.62)';
    ctx.font = '500 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(
      isAr ? 'سوبرماركت تقدر تدخله وتشتري منه بنفسك' : 'A market you can walk into',
      W / 2,
      290
    );
  }

  // 4. Center Scaled Serrated Thermal Receipt (slightly angled like an editorial studio flatlay!)
  const maxStoryItems = 9;
  const shownCount = Math.min(data.entries.length, maxStoryItems);
  const hasSpeedrun = typeof data.speedrunElapsed === 'number' && data.speedrunElapsed > 0;
  const logicalH =
    376 +
    (handle ? 24 : 0) +
    (hasSpeedrun ? 38 : 0) +
    shownCount * 38 +
    (data.entries.length > maxStoryItems ? 22 : 0) +
    (data.discount > 0 ? 26 : 0);

  const availH = 1280;
  const receiptScale = Math.min(1.92, availH / logicalH);
  const drawW = 380 * receiptScale;
  const drawH = logicalH * receiptScale;

  ctx.save();
  ctx.translate(W / 2, 340 + availH / 2);
  ctx.rotate(-0.022);
  ctx.scale(receiptScale, receiptScale);
  drawThermalPaper(ctx, data, -drawW / (2 * receiptScale), -drawH / (2 * receiptScale), maxStoryItems);
  ctx.restore();

  // 5. Bottom Viral Share Footer
  ctx.fillStyle = 'rgba(216, 184, 120, 0.14)';
  ctx.strokeStyle = 'rgba(216, 184, 120, 0.48)';
  ctx.lineWidth = 2;
  const pillW = 660;
  const pillH = 74;
  const pillX = (W - pillW) / 2;
  const pillY = H - 224;
  ctx.fillRect(pillX, pillY, pillW, pillH);
  ctx.strokeRect(pillX, pillY, pillW, pillH);

  ctx.fillStyle = '#f8f4ec';
  ctx.font = '700 25px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText('TAZA-3D-MARKET.VERCEL.APP', W / 2, pillY + 46);

  ctx.fillStyle = 'rgba(226, 218, 204, 0.62)';
  ctx.font = isAr ? '600 22px "Cairo", sans-serif' : '500 21px "IBM Plex Mono", monospace';
  ctx.fillText(
    isAr ? 'جرب تحدي الـ 30 ثانية بنفسك الآن' : 'WALK IN • WEIGH PRODUCE • BEAT THE 30S SPEEDRUN',
    W / 2,
    H - 102
  );

  const link = document.createElement('a');
  link.download = `taza-story-${data.receiptNo}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}
