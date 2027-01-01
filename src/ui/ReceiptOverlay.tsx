import React, { useEffect, useMemo, useRef } from 'react';
import { Download, RotateCcw, Home, Smartphone, AtSign, Trophy } from 'lucide-react';
import { computeCartSummary, useMarketStore } from '../store/useMarketStore';
import { downloadStoryCardPng, downloadThermalReceiptPng, drawBarcode } from './receiptExport';

/**
 * Stage 5 + Upgrade #5 + V4 Viral Share Engine:
 * Serrated Thermal Paper Receipt Finale with 3D mouse-tilt perspective & sheen,
 * live @handle personalization, 30s Speedrun Certification stamp, 2x Retina PNG download,
 * and 1-click 1080×1920 (9:16) Luxury Obsidian Story Share Card export!
 */
export const ReceiptOverlay: React.FC = () => {
  const phase = useMarketStore((s) => s.phase);
  const lang = useMarketStore((s) => s.lang);
  const cart = useMarketStore((s) => s.cart);
  const activeBundleId = useMarketStore((s) => s.activeBundleId);
  const speedrun = useMarketStore((s) => s.speedrun);
  const customerHandle = useMarketStore((s) => s.customerHandle);
  const setCustomerHandle = useMarketStore((s) => s.setCustomerHandle);
  const engineCb = useMarketStore((s) => s.engine);

  const barcodeRef = useRef<HTMLCanvasElement>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const isAr = lang === 'ar';
  const cur = isAr ? 'ج.م' : 'EGP';

  const summary = useMemo(() => computeCartSummary(cart, activeBundleId), [cart, activeBundleId]);
  const receiptNo = useMemo(() => String(104280 + (summary.total % 89000)), [summary.total]);
  const timestamp = useMemo(() => {
    const d = new Date();
    return `${d.toLocaleDateString('en-GB')} ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
  }, [phase]);

  useEffect(() => {
    if (phase !== 'receipt' || !barcodeRef.current) return;
    const c = barcodeRef.current;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    drawBarcode(ctx, `TAZA${receiptNo}${summary.total}`, 8, 4, c.width - 16, c.height - 8);
  }, [phase, receiptNo, summary.total]);

  if (phase !== 'receipt') return null;

  const formattedHandle = (() => {
    const clean = customerHandle.trim().slice(0, 22);
    if (!clean) return '';
    return clean.startsWith('@') ? clean.toUpperCase() : `@${clean.toUpperCase()}`;
  })();

  const speedrunElapsed = speedrun.won && speedrun.elapsed > 0 ? speedrun.elapsed : null;

  const buildPayload = () => ({
    lang,
    entries: summary.entries,
    subtotal: summary.subtotal,
    discount: summary.discount,
    vat: summary.vat,
    total: summary.total,
    bundle: summary.bundle,
    timestamp,
    receiptNo,
    customerHandle: customerHandle.trim(),
    speedrunElapsed,
  });

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = paperRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    el.style.setProperty('--rx', `${(-ny * 10).toFixed(2)}deg`);
    el.style.setProperty('--ry', `${(nx * 12).toFixed(2)}deg`);
    el.style.setProperty('--gx', `${((nx + 0.5) * 100).toFixed(1)}%`);
    el.style.setProperty('--gy', `${((ny + 0.5) * 100).toFixed(1)}%`);
  };

  const handleMouseLeave = () => {
    const el = paperRef.current;
    if (!el) return;
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
    el.style.setProperty('--gx', '50%');
    el.style.setProperty('--gy', '20%');
  };

  return (
    <div className="receipt-backdrop">
      <div className="receipt-stack">
        {/* Personalize Receipt & Story Card with @handle */}
        <label className="receipt-handle-bar">
          <AtSign size={14} color="#d8b878" />
          <input
            type="text"
            maxLength={22}
            value={customerHandle}
            onChange={(e) => setCustomerHandle(e.target.value)}
            placeholder={isAr ? 'أضف اسمك أو @حسابك للستوري...' : 'Add your @handle for your Story card...'}
            aria-label="Customer handle"
          />
        </label>

        {/* Interactive 3D Mouse-Tilt Serrated Thermal Receipt */}
        <div
          className="thermal-tilt-stage"
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
        >
          <div ref={paperRef} className="thermal-paper">
            <div className="thermal-sheen" aria-hidden="true" />
            <div className="thermal-sawtooth-top" />
            <div className="thermal-body">
              <div className="thermal-logo">
                <span className="brand-dot" />
                <span>{isAr ? 'تازة ماركت' : 'TAZA MARKET'}</span>
              </div>
              <div className="thermal-meta tabular">
                <span>{isAr ? 'المتجر الـ 3D التفاعلي • كاشير ٢' : '3D Flagship Store • Lane 02'}</span>
                <span>
                  {timestamp} • #{receiptNo}
                </span>
                {formattedHandle && (
                  <span className="thermal-guest-line">
                    {isAr ? `الضيف: ${formattedHandle}` : `GUEST: ${formattedHandle}`}
                  </span>
                )}
              </div>

              {speedrunElapsed !== null && (
                <div className="thermal-speedrun-stamp tabular">
                  <Trophy size={12} />
                  <span>
                    {isAr
                      ? `تحدي 30ث معتمد • ${speedrunElapsed.toFixed(1)} ثانية`
                      : `30S SPEEDRUN CERTIFIED • ${speedrunElapsed.toFixed(1)}S`}
                  </span>
                </div>
              )}

              <div className="thermal-divider" />

              <div className="thermal-items">
                {summary.entries.map(({ sku, qty }) => (
                  <div key={sku.id} className="thermal-item">
                    <div className="thermal-item-main">
                      <span>{isAr ? sku.nameAr : sku.nameEn}</span>
                      <span className="tabular font-bold">
                        {(sku.price * qty).toLocaleString()} {cur}
                      </span>
                    </div>
                    <div className="thermal-item-sub tabular">
                      {qty} × {sku.price} {cur} ({isAr ? sku.weightAr : sku.weightEn})
                    </div>
                  </div>
                ))}
              </div>

              <div className="thermal-divider" />

              <div className="thermal-totals tabular">
                <div className="thermal-sum-row">
                  <span>{isAr ? 'المجموع الفرعي' : 'Subtotal'}</span>
                  <span>
                    {summary.subtotal.toLocaleString()} {cur}
                  </span>
                </div>
                {summary.discount > 0 && (
                  <div className="thermal-sum-row discount">
                    <span>
                      {isAr
                        ? `خصم باقة الشيف (-${summary.bundle?.discountPercent ?? 15}%)`
                        : `Chef Bundle (-${summary.bundle?.discountPercent ?? 15}%)`}
                    </span>
                    <span>
                      -{summary.discount.toLocaleString()} {cur}
                    </span>
                  </div>
                )}
                <div className="thermal-sum-row">
                  <span>{isAr ? 'ضريبة القيمة المضافة ١٤٪' : 'VAT 14%'}</span>
                  <span>
                    {summary.vat.toLocaleString()} {cur}
                  </span>
                </div>
                <div className="thermal-grand-row">
                  <span>{isAr ? 'الإجمالي' : 'TOTAL'}</span>
                  <span>
                    {summary.total.toLocaleString()} {cur}
                  </span>
                </div>
              </div>

              <div className="thermal-barcode-wrap">
                <canvas ref={barcodeRef} width={280} height={58} />
                <div className="thermal-code tabular">* TAZA-{receiptNo} *</div>
              </div>

              <div className="thermal-foot">
                {isAr
                  ? 'إيصال تفاعلي تجريبي — لا يتم خصم أي مبالغ حقيقية. شكراً لزيارتك!'
                  : 'Interactive 3D demo receipt — no real payment charged. Thank you!'}
              </div>
            </div>
            <div className="thermal-sawtooth-bottom" />
          </div>
        </div>

        <div className="receipt-cta-row">
          <button className="btn-primary" onClick={() => downloadStoryCardPng(buildPayload())}>
            <Smartphone size={16} />
            <span>{isAr ? 'كارت ستوري 9:16' : 'Share Story (9:16)'}</span>
          </button>
          <button className="btn-glass" onClick={() => downloadThermalReceiptPng(buildPayload())}>
            <Download size={15} />
            <span>{isAr ? 'فاتورة PNG' : 'Receipt PNG'}</span>
          </button>
          <button className="btn-glass" onClick={() => engineCb.resetAndShopAgain?.()}>
            <RotateCcw size={15} />
            <span>{isAr ? 'تسوق من جديد' : 'Shop Again'}</span>
          </button>
          <button className="btn-glass" onClick={() => engineCb.returnToDollhouse?.()}>
            <Home size={15} />
            <span>{isAr ? 'الماكيت' : 'Dollhouse'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
