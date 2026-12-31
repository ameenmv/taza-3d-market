import React, { useEffect, useMemo, useRef } from 'react';
import { Download, RotateCcw, Home } from 'lucide-react';
import { computeCartSummary, useMarketStore } from '../store/useMarketStore';
import { downloadThermalReceiptPng, drawBarcode } from './receiptExport';

/**
 * Stage 5 + Upgrade #5: Serrated Thermal Paper Receipt Finale over Bokeh Blurred Checkout
 * Includes live Code-128 barcode canvas + 1-click 2x Retina PNG download!
 */
export const ReceiptOverlay: React.FC = () => {
  const phase = useMarketStore((s) => s.phase);
  const lang = useMarketStore((s) => s.lang);
  const cart = useMarketStore((s) => s.cart);
  const activeBundleId = useMarketStore((s) => s.activeBundleId);
  const engineCb = useMarketStore((s) => s.engine);

  const barcodeRef = useRef<HTMLCanvasElement>(null);
  const isAr = lang === 'ar';
  const cur = isAr ? 'ج.م' : 'EGP';

  const summary = useMemo(() => computeCartSummary(cart, activeBundleId), [cart, activeBundleId]);
  const receiptNo = useMemo(() => String(104280 + summary.total % 89000), [summary.total]);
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

  const handleDownload = () => {
    downloadThermalReceiptPng({
      lang,
      entries: summary.entries,
      subtotal: summary.subtotal,
      discount: summary.discount,
      vat: summary.vat,
      total: summary.total,
      bundle: summary.bundle,
      timestamp,
      receiptNo,
    });
  };

  return (
    <div className="receipt-backdrop">
      <div className="receipt-stack">
        <div className="thermal-paper">
          <div className="thermal-sawtooth-top" />
          <div className="thermal-body">
            <div className="thermal-logo">
              <span className="brand-dot" />
              <span>{isAr ? 'تازة ماركت' : 'TAZA MARKET'}</span>
            </div>
            <div className="thermal-meta tabular">
              <span>{isAr ? 'المتجر الـ 3D التفاعلي • كاشير ٢' : '3D Flagship Store • Lane 2'}</span>
              <span>
                {timestamp} • #{receiptNo}
              </span>
            </div>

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

        <div className="receipt-cta-row">
          <button className="btn-primary" onClick={handleDownload}>
            <Download size={16} />
            <span>{isAr ? 'تحميل الفاتورة PNG' : 'Download Receipt PNG'}</span>
          </button>
          <button className="btn-glass" onClick={() => engineCb.resetAndShopAgain?.()}>
            <RotateCcw size={15} />
            <span>{isAr ? 'تسوق من جديد' : 'Shop Again'}</span>
          </button>
          <button className="btn-glass" onClick={() => engineCb.returnToDollhouse?.()}>
            <Home size={15} />
            <span>{isAr ? 'العودة للماكيت' : 'Dollhouse'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
