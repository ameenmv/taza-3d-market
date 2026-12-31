import React, { useEffect, useRef } from 'react';
import { X, Plus, Minus, Sparkles, MapPin, RotateCw } from 'lucide-react';
import { SKU_BY_ID } from '../data/catalog';
import { useMarketStore } from '../store/useMarketStore';
import { InspectViewport } from '../engine/InspectViewport';
import type { SupermarketEngine } from '../engine/SupermarketEngine';

interface InspectModalProps {
  engineRef: React.RefObject<SupermarketEngine | null>;
}

/**
 * Upgrade #3: Interactive 360° 3D Product Inspect Turntable Modal
 */
export const InspectModal: React.FC<InspectModalProps> = ({ engineRef }) => {
  const inspectedSkuId = useMarketStore((s) => s.inspectedSkuId);
  const setInspectedSkuId = useMarketStore((s) => s.setInspectedSkuId);
  const lang = useMarketStore((s) => s.lang);
  const cart = useMarketStore((s) => s.cart);
  const engineCb = useMarketStore((s) => s.engine);

  const stageRef = useRef<HTMLDivElement>(null);

  const sku = inspectedSkuId ? SKU_BY_ID[inspectedSkuId] : null;
  const qty = sku ? cart[sku.id] ?? 0 : 0;
  const isAr = lang === 'ar';

  useEffect(() => {
    if (!sku || !stageRef.current || !engineRef.current) return;
    const mesh = engineRef.current.createInspectMesh(sku.id);
    if (!mesh) return;

    const viewport = new InspectViewport(stageRef.current, mesh);
    return () => {
      viewport.dispose();
    };
  }, [sku, engineRef]);

  if (!sku) return null;

  const macroBars = [
    { label: isAr ? 'سعرات' : 'Calories', val: `${sku.nutrition.kcal} kcal`, pct: Math.min(100, (sku.nutrition.kcal / 500) * 100), color: '#c84b5c' },
    { label: isAr ? 'بروتين' : 'Protein', val: sku.nutrition.protein, pct: Math.min(100, (parseFloat(sku.nutrition.protein) || 0) * 3.2), color: '#6cb4d8' },
    { label: isAr ? 'كربوهيدرات' : 'Carbs', val: sku.nutrition.carbs, pct: Math.min(100, (parseFloat(sku.nutrition.carbs) || 0) * 1.2), color: '#d8b878' },
    { label: isAr ? 'دهون' : 'Fat', val: sku.nutrition.fat, pct: Math.min(100, (parseFloat(sku.nutrition.fat) || 0) * 3.2), color: '#5ec290' },
  ];

  return (
    <div className="modal-backdrop" onClick={() => setInspectedSkuId(null)}>
      <div className="inspect-card" onClick={(e) => e.stopPropagation()}>
        <button
          className="icon-btn inspect-close modal-close-btn"
          onClick={() => setInspectedSkuId(null)}
          aria-label="Close"
        >
          <X size={18} />
        </button>

        {/* Left: Live 360° Interactive 3D Studio Turntable */}
        <div className="inspect-stage-wrap">
          <div className="inspect-brand-chip">{sku.brand}</div>
          <div ref={stageRef} className="inspect-stage-canvas" />
          <div className="inspect-drag-hint">
            <RotateCw size={13} />
            <span>{isAr ? 'اسحب لتدوير المنتج ٣٦٠°' : 'Drag to spin 360°'}</span>
          </div>
        </div>

        {/* Right: Editorial Details & Nutrition Macros */}
        <div className="inspect-info">
          <div className="inspect-tags">
            {sku.tags.map((t) => (
              <span key={t} className="tag-pill">
                <Sparkles size={11} />
                {t}
              </span>
            ))}
          </div>

          <h2 className="inspect-title">{isAr ? sku.nameAr : sku.nameEn}</h2>
          <p className="inspect-sub">
            {isAr ? sku.subtitleAr : sku.subtitleEn} • <strong>{isAr ? sku.weightAr : sku.weightEn}</strong>
          </p>

          <div className="inspect-origin">
            <MapPin size={14} />
            <span>{isAr ? sku.originAr : sku.originEn}</span>
          </div>

          <div className="inspect-price-row">
            <span className="inspect-price tabular">
              {sku.price} <small>{isAr ? 'ج.م' : 'EGP'}</small>
            </span>
            {sku.oldPrice && (
              <span className="inspect-old-price tabular">
                {sku.oldPrice} {isAr ? 'ج.م' : 'EGP'}
              </span>
            )}
          </div>

          {sku.nutrition.kcal > 0 && (
            <div className="macro-panel">
              <div className="macro-head">{isAr ? 'القيم الغذائية (لكل ١٠٠ جم)' : 'Nutrition Profile (per 100g)'}</div>
              {macroBars.map((m) => (
                <div key={m.label} className="macro-row">
                  <div className="macro-meta">
                    <span>{m.label}</span>
                    <span className="tabular">{m.val}</span>
                  </div>
                  <div className="macro-track">
                    <div className="macro-fill" style={{ width: `${Math.max(6, m.pct)}%`, background: m.color }} />
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="inspect-actions">
            {qty > 0 && (
              <div className="qty-stepper">
                <button onClick={() => engineCb.removeOneFromCart?.(sku.id)} aria-label="Decrease">
                  <Minus size={15} />
                </button>
                <span className="tabular">{qty}</span>
                <button onClick={() => engineCb.addItemFromUI?.(sku.id)} aria-label="Increase">
                  <Plus size={15} />
                </button>
              </div>
            )}
            <button
              className="btn-primary inspect-add-btn"
              onClick={() => {
                engineCb.addItemFromUI?.(sku.id);
              }}
            >
              <Plus size={16} />
              <span>{isAr ? 'أضف للسلة' : 'Add to Basket'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
