import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ShoppingBasket,
  Volume2,
  VolumeX,
  Map as MapIcon,
  MapPin,
  Sun,
  Sunset,
  Moon,
  ChevronLeft,
  ChevronRight,
  Footprints,
  Compass,
  Globe,
  Sparkles,
  Plus,
  Minus,
  X,
  Info,
  ChefHat,
  ArrowRight,
  Timer,
  Check,
  Trophy,
  RotateCcw,
  Mouse,
} from 'lucide-react';
import { SECTIONS, SECTION_BY_ID, type SectionId } from './data/blueprint';
import { RECIPE_BUNDLES, SKU_BY_ID } from './data/catalog';
import {
  computeCartSummary,
  useMarketStore,
  type LightingMood,
  type QualityTier,
} from './store/useMarketStore';
import {
  SupermarketEngine,
  type ProjectedPinPosition,
  type ProjectedTooltipData,
} from './engine/SupermarketEngine';
import { InspectModal } from './ui/InspectModal';
import { ReceiptOverlay } from './ui/ReceiptOverlay';

export const App: React.FC = () => {
  const hostRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<SupermarketEngine | null>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const pinRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const phase = useMarketStore((s) => s.phase);
  const loadingProgress = useMarketStore((s) => s.loadingProgress);
  const loadingLabel = useMarketStore((s) => s.loadingLabel);
  const activeSection = useMarketStore((s) => s.activeSection);
  const navMode = useMarketStore((s) => s.navMode);
  const blueprintOpen = useMarketStore((s) => s.blueprintOpen);
  const lightingMood = useMarketStore((s) => s.lightingMood);
  const qualityTier = useMarketStore((s) => s.qualityTier);
  const lang = useMarketStore((s) => s.lang);
  const muted = useMarketStore((s) => s.muted);
  const cart = useMarketStore((s) => s.cart);
  const activeBundleId = useMarketStore((s) => s.activeBundleId);
  const autopilotRunning = useMarketStore((s) => s.autopilotRunning);
  const speedrun = useMarketStore((s) => s.speedrun);
  const hoveredSkuId = useMarketStore((s) => s.hoveredSkuId);
  const cartDrawerOpen = useMarketStore((s) => s.cartDrawerOpen);
  const setCartDrawerOpen = useMarketStore((s) => s.setCartDrawerOpen);
  const setInspectedSkuId = useMarketStore((s) => s.setInspectedSkuId);
  const checkoutLive = useMarketStore((s) => s.checkoutLive);
  const fps = useMarketStore((s) => s.fps);
  const drawCalls = useMarketStore((s) => s.drawCalls);
  const engineCb = useMarketStore((s) => s.engine);

  const [chefMenuOpen, setChefMenuOpen] = useState(false);
  const [dollhouseChefOpen, setDollhouseChefOpen] = useState(false);
  const [showDollhousePins, setShowDollhousePins] = useState(false);

  const isAr = lang === 'ar';
  const cur = isAr ? 'ج.م' : 'EGP';
  const summary = useMemo(() => computeCartSummary(cart, activeBundleId), [cart, activeBundleId]);
  const hoveredSku = hoveredSkuId ? SKU_BY_ID[hoveredSkuId] : null;
  const activeSecSpec = SECTION_BY_ID[activeSection];

  useEffect(() => {
    if (!hostRef.current) return;
    const engine = new SupermarketEngine(hostRef.current, {
      onTooltipMove: (data: ProjectedTooltipData) => {
        const el = tooltipRef.current;
        if (!el) return;
        if (data.visible) {
          el.classList.add('visible');
          el.style.transform = `translate3d(${data.x.toFixed(1)}px, ${data.y.toFixed(1)}px, 0)`;
        } else {
          el.classList.remove('visible');
        }
      },
      onPinsProject: (pins: ProjectedPinPosition[]) => {
        for (const pin of pins) {
          const el = pinRefs.current[pin.id];
          if (!el) continue;
          if (pin.visible) {
            el.style.opacity = '1';
            el.style.pointerEvents = 'auto';
            el.style.transform = `translate3d(${pin.x.toFixed(1)}px, ${pin.y.toFixed(1)}px, 0) translate(-50%, -50%)`;
          } else {
            el.style.opacity = '0';
            el.style.pointerEvents = 'none';
          }
        }
      },
    });
    engineRef.current = engine;
    engine.init().catch((err) => {
      console.error('Failed to boot TAZA 3D Engine:', err);
    });
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const cycleQuality = () => {
    const order: QualityTier[] = ['high', 'medium', 'low'];
    const next = order[(order.indexOf(qualityTier) + 1) % order.length];
    engineCb.setQualityTier?.(next);
  };

  const stepSection = (dir: -1 | 1) => {
    const idx = SECTIONS.findIndex((s) => s.id === activeSection);
    const next = SECTIONS[(idx + dir + SECTIONS.length) % SECTIONS.length];
    engineCb.goToSection?.(next.id);
  };

  const qualityLabel =
    qualityTier === 'high'
      ? isAr
        ? 'جودة: عالية'
        : 'GFX: High'
      : qualityTier === 'medium'
      ? isAr
        ? 'جودة: متوازنة'
        : 'GFX: Med'
      : isAr
      ? 'جودة: خفيفة'
      : 'GFX: Low';

  const showPinsLayer = blueprintOpen || (phase === 'dollhouse' && showDollhousePins);
  const showSpeedrunHud =
    phase === 'shopping' && !blueprintOpen && (speedrun.active || speedrun.won || speedrun.failed);

  return (
    <div className={`viewport-root ${lightingMood === 'night' ? 'night-theme' : ''}`}>
      {/* Isolated WebGL 2 Canvas Mount */}
      <div ref={hostRef} className="canvas-host" />

      {/* Loading Screen */}
      {phase === 'loading' && (
        <div className="loading-curtain">
          <div className="loading-brand">
            <ShoppingBasket size={26} />
            <span>TAZA • تازة</span>
          </div>
          <div className="loading-bar-track">
            <div className="loading-bar-fill" style={{ width: `${loadingProgress}%` }} />
          </div>
          <div className="loading-label">{loadingLabel}</div>
        </div>
      )}

      {/* 3D Projected Department Pins (Always on in CAD Blueprint; Optional clean toggle on Dollhouse!) */}
      {showPinsLayer && (
        <div className="pins-layer">
          {SECTIONS.map((sec) => (
            <button
              key={sec.id}
              ref={(el) => {
                pinRefs.current[sec.id] = el;
              }}
              className={`pin-pill ${blueprintOpen ? 'blueprint-pin' : ''}`}
              style={{ opacity: 0 }}
              onClick={() => engineCb.goToSection?.(sec.id as SectionId)}
            >
              <span className="pin-dot" style={{ background: sec.accentHex }} />
              <span>{isAr ? sec.nameAr : sec.nameEn}</span>
            </button>
          ))}
        </div>
      )}

      {/* TOP HUD BAR */}
      {phase !== 'loading' && (
        <header className="hud-top">
          <button
            className="brand-pill"
            onClick={() => (phase === 'dollhouse' ? engineCb.enterStore?.() : engineCb.returnToDollhouse?.())}
            title={isAr ? 'العودة للماكيت' : 'Back to Dollhouse'}
          >
            <ShoppingBasket size={18} />
            <span>{isAr ? 'تازة' : 'TAZA'}</span>
          </button>

          {/* 8-Department Horizontal Pill Nav (In-Store) */}
          {phase === 'shopping' && !blueprintOpen && (
            <nav className="section-bar" aria-label="Departments">
              {SECTIONS.map((sec) => (
                <button
                  key={sec.id}
                  className={`section-tab ${activeSection === sec.id ? 'active' : ''}`}
                  onClick={() => engineCb.goToSection?.(sec.id)}
                >
                  {isAr ? sec.nameAr : sec.nameEn}
                </button>
              ))}
            </nav>
          )}

          {/* Right Utility Controls */}
          <div className="utility-cluster">
            {/* Upgrade #7: Dynamic Store Lighting Moods */}
            <div className="mood-group" title={isAr ? 'أجواء الإضاءة' : 'Lighting Mood'}>
              {(
                [
                  ['daylight', Sun, 'Daylight'],
                  ['golden', Sunset, 'Golden Hour'],
                  ['night', Moon, 'Night Market'],
                ] as [LightingMood, typeof Sun, string][]
              ).map(([m, Icon, title]) => (
                <button
                  key={m}
                  className={`mood-btn ${lightingMood === m ? 'active' : ''}`}
                  onClick={() => engineCb.setLightingMood?.(m)}
                  title={title}
                >
                  <Icon size={14} />
                </button>
              ))}
            </div>

            {/* Upgrade #1: Live Interactive 3D CAD Blueprint Mode [M] */}
            {(phase === 'dollhouse' || phase === 'shopping') && (
              <button
                className={`util-pill ${blueprintOpen ? 'active-bp' : ''}`}
                onClick={() => engineCb.toggleBlueprint?.(!blueprintOpen)}
                title="Live 3D CAD Blueprint [M]"
              >
                <MapIcon size={14} />
                <span>{isAr ? 'مخطط CAD' : 'Blueprint'}</span>
              </button>
            )}

            {/* Upgrade #4: Live Bilingual 3D Switch (EN <-> AR) */}
            <button
              className="util-pill"
              onClick={() => engineCb.setLanguage?.(isAr ? 'en' : 'ar')}
              title="Toggle Arabic / English (Updates all 3D signs!)"
            >
              <Globe size={14} />
              <span>{isAr ? 'EN' : 'عربي'}</span>
            </button>

            {/* Adaptive Quality Selector */}
            <button className="util-pill" onClick={cycleQuality}>
              <span>{qualityLabel}</span>
            </button>

            {/* Audio Mute Toggle */}
            <button
              className="util-pill icon-only"
              onClick={() => engineCb.setMuted?.(!muted)}
              aria-label={muted ? 'Unmute' : 'Mute'}
            >
              {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>
          </div>
        </header>
      )}

      {/* Autopilot Banner */}
      {autopilotRunning && (
        <div className="autopilot-banner">
          <Sparkles size={15} color="#FFC400" />
          <span>{isAr ? 'جولة الشيف الأوتوماتيك تجمع مكوناتك...' : 'Chef Auto-Shop collecting your recipe bundle...'}</span>
          <button onClick={() => engineCb.cancelAutopilot?.()}>{isAr ? 'إيقاف' : 'Stop'}</button>
        </div>
      )}

      {/* V4 VIRAL CHALLENGE: LIVE 30-SECOND GROCERY SPEEDRUN HUD */}
      {showSpeedrunHud && (
        <div
          className={`speedrun-hud ${
            speedrun.won ? 'won' : speedrun.failed ? 'failed' : speedrun.timeLeft <= 8 ? 'urgent' : ''
          }`}
        >
          <div className="speedrun-clock tabular">
            {speedrun.won ? (
              <>
                <Trophy size={15} />
                <span>{speedrun.elapsed.toFixed(1)}s</span>
              </>
            ) : speedrun.failed ? (
              <>
                <Timer size={15} />
                <span>{isAr ? 'انتهى الوقت!' : "TIME'S UP"}</span>
              </>
            ) : (
              <>
                <Timer size={15} />
                <span>{speedrun.timeLeft.toFixed(1)}s</span>
              </>
            )}
          </div>

          <div className="speedrun-chips">
            {speedrun.targetSkuIds.map((skuId) => {
              const sku = SKU_BY_ID[skuId];
              if (!sku) return null;
              const done = speedrun.collectedSkuIds.includes(skuId);
              return (
                <button
                  key={skuId}
                  className={`speedrun-chip ${done ? 'done' : ''}`}
                  onClick={() => {
                    if (!done) engineCb.goToSection?.(sku.sectionId);
                  }}
                  title={isAr ? 'اضغط للانتقال للقسم' : 'Click to jump to aisle'}
                >
                  {done ? <Check size={12} /> : <span className="speedrun-dot" />}
                  <span>{isAr ? sku.nameAr.split(' ').slice(0, 2).join(' ') : sku.nameEn.split(' ').slice(0, 2).join(' ')}</span>
                </button>
              );
            })}
          </div>

          <div className="speedrun-actions">
            {speedrun.failed && (
              <button className="speedrun-retry" onClick={() => engineCb.startSpeedrun?.()}>
                <RotateCcw size={12} />
                <span>{isAr ? 'إعادة' : 'Retry'}</span>
              </button>
            )}
            <button
              className="speedrun-close"
              onClick={() => engineCb.cancelSpeedrun?.()}
              aria-label="Exit Speedrun"
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {/* STAGE 1: ULTRA-CLEAN DOLLHOUSE HERO OVERLAY (85%+ Unobstructed 3D Maquette!) */}
      {phase === 'dollhouse' && !blueprintOpen && (
        <>
          <section className="dollhouse-hero">
            <div className="hero-eyebrow">
              <Sparkles size={12} />
              <span>{isAr ? 'تجربة تسوق ثلاثية الأبعاد • 1,200+ منتج' : 'Interactive 3D Retail Flagship • 1,200+ Items'}</span>
            </div>
            <h1 className="hero-title">
              {isAr ? (
                'سوبرماركت تقدر تدخله بنفسك'
              ) : (
                <>
                  A market you can <em>walk into</em>
                </>
              )}
            </h1>
            <p className="hero-sub">
              {isAr
                ? 'لف الماكيت المعماري، ادخل من الأبواب الزجاجية، اجمع سلتك وعدّي على الكاشير.'
                : 'Orbit the architectural maquette, glide inside, curate your 3D basket & scan at checkout.'}
            </p>
            <div className="hero-cta-row">
              <button className="btn-primary" onClick={() => engineCb.enterStore?.()}>
                <span>{isAr ? 'ادخل المتجر' : 'Enter Store'}</span>
                <ArrowRight size={16} />
              </button>
              <button className="btn-glass" onClick={() => engineCb.toggleBlueprint?.(true)}>
                <MapIcon size={15} />
                <span>{isAr ? 'مخطط CAD' : 'Live CAD Plan'}</span>
              </button>
            </div>
            <div className="hero-scroll-hint">
              <Mouse size={12} />
              <span>{isAr ? 'اسكرول أو اضغط للدخول المباشر' : 'Scroll down or zoom in to glide inside'}</span>
            </div>
          </section>

          {/* Compact Bottom-Right Viral Quickbar (Keeps 3D Viewport Spotless!) */}
          <div className="dollhouse-quickbar">
            <button
              className="util-pill speedrun-trigger"
              onClick={() => {
                setDollhouseChefOpen(false);
                engineCb.startSpeedrun?.();
              }}
              title={isAr ? 'تحدي ٣٠ ثانية لتجميع ٤ منتجات' : '30-Second Grocery Speedrun Challenge'}
            >
              <Timer size={14} />
              <span>{isAr ? 'تحدي 30ث' : '30s Speedrun'}</span>
            </button>

            <button
              className={`util-pill ${dollhouseChefOpen ? 'active-gold' : ''}`}
              onClick={() => setDollhouseChefOpen((v) => !v)}
              title={isAr ? 'جولة الشيف الأوتوماتيك (-١٥٪)' : "Chef's Auto-Shop Kits (-15%)"}
            >
              <ChefHat size={14} color="#d8b878" />
              <span>{isAr ? 'باقات الشيف' : 'Chef Kits'}</span>
              <span className="discount-chip-mini">-15%</span>
            </button>

            <button
              className={`util-pill ${showDollhousePins ? 'active-gold' : ''}`}
              onClick={() => setShowDollhousePins((v) => !v)}
              title={isAr ? 'إظهار دبابيس الأقسام' : 'Toggle 3D Department Pins'}
            >
              <MapPin size={14} />
              <span>{isAr ? 'الأقسام' : 'Pins'}</span>
            </button>
          </div>

          {/* Expandable Chef's Recipe Popover on Dollhouse */}
          {dollhouseChefOpen && (
            <aside className="recipe-dock recipe-dock-popover">
              <div className="recipe-dock-head">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                  <ChefHat size={14} color="#d8b878" />
                  {isAr ? 'جولة الشيف الأوتوماتيك' : "Chef's Auto-Shop Kits"}
                </span>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span className="discount-chip">-15%</span>
                  <button
                    className="icon-btn"
                    style={{ width: 24, height: 24 }}
                    onClick={() => setDollhouseChefOpen(false)}
                    aria-label="Close Chef Kits"
                  >
                    <X size={13} />
                  </button>
                </div>
              </div>
              <div className="recipe-list">
                {RECIPE_BUNDLES.map((b) => (
                  <button
                    key={b.id}
                    className="recipe-btn"
                    onClick={() => {
                      setDollhouseChefOpen(false);
                      engineCb.runRecipeAutopilot?.(b.id);
                    }}
                  >
                    <span className="recipe-emoji">{b.emoji}</span>
                    <div>
                      <div className="recipe-title">{isAr ? b.nameAr : b.nameEn}</div>
                      <div className="recipe-tag">{isAr ? b.taglineAr : b.taglineEn}</div>
                    </div>
                  </button>
                ))}
              </div>
            </aside>
          )}
        </>
      )}

      {/* UPGRADE #1: LIVE CAD BLUEPRINT FOOTER HUD */}
      {blueprintOpen && (
        <div className="blueprint-hud">
          <div className="blueprint-meta">
            <div className="blueprint-title">
              {isAr
                ? 'مخطط تازة المعماري الحي • ٢٦.٠م × ٢٢.٠م • مقياس ١:١٠٠'
                : 'TAZA CAD ARCHITECTURAL PLAN • 26.0m × 22.0m • SCALE 1:100'}
            </div>
            <div className="blueprint-sub">
              {isAr
                ? 'اضغط على أي قسم مضيء في المخطط للانتقال مباشرة إليه'
                : 'Click any illuminated department zone on the live 3D plan to dive straight in'}
            </div>
          </div>
          <button
            className="btn-primary"
            style={{ padding: '9px 16px', fontSize: 12.5 }}
            onClick={() => engineCb.toggleBlueprint?.(false)}
          >
            {isAr ? 'إغلاق المخطط [M]' : 'Exit Plan [M]'}
          </button>
        </div>
      )}

      {/* STAGE 3: IN-STORE BOTTOM CONTROLS */}
      {phase === 'shopping' && !blueprintOpen && (
        <>
          <div className="hud-bottom-left">
            {/* Section Prev / Next Pill */}
            <div className="section-stepper">
              <button className="step-btn" onClick={() => stepSection(-1)} aria-label="Previous section">
                <ChevronLeft size={15} />
              </button>
              <span className="step-label">{isAr ? activeSecSpec.nameAr : activeSecSpec.nameEn}</span>
              <button className="step-btn" onClick={() => stepSection(1)} aria-label="Next section">
                <ChevronRight size={15} />
              </button>
            </div>

            {/* Upgrade #2: Guided Rail <-> Free-Roam Walk Mode Toggle */}
            <div className="nav-toggle">
              <button
                className={navMode === 'rail' ? 'active' : ''}
                onClick={() => engineCb.setNavMode?.('rail')}
              >
                <Compass size={13} />
                <span>{isAr ? 'جولة موجّهة' : 'Guided'}</span>
              </button>
              <button
                className={navMode === 'walk' ? 'active' : ''}
                onClick={() => engineCb.setNavMode?.('walk')}
              >
                <Footprints size={13} />
                <span>{isAr ? 'مشي حر' : 'Walk [F]'}</span>
              </button>
            </div>

            {/* Quick Inspect / Chef Bundle Popover Trigger */}
            <button
              className="util-pill"
              onClick={() => setChefMenuOpen((v) => !v)}
              title="Chef's Recipe Auto-Shop"
            >
              <ChefHat size={14} color="#d8b878" />
              <span>{isAr ? 'باقات الشيف' : 'Chef Kits'}</span>
            </button>

            {/* Launch 30s Speedrun Anytime Inside Store */}
            {!speedrun.active && (
              <button
                className="util-pill speedrun-trigger"
                onClick={() => engineCb.startSpeedrun?.()}
                title="30-Second Grocery Speedrun Challenge"
              >
                <Timer size={14} />
                <span>{isAr ? 'تحدي 30ث' : '30s Run'}</span>
              </button>
            )}

            {navMode === 'walk' && (
              <div className="walk-hint-pill">
                {isAr
                  ? 'WASD للمشي • اسحب للنظر • اضغط على الأرضية للانتقال'
                  : 'WASD move • Drag to look • Click floor to walk'}
              </div>
            )}
          </div>

          {/* Chef Kits Mini Popover in Shopping Mode */}
          {chefMenuOpen && (
            <div className="recipe-dock" style={{ bottom: 76, insetInlineStart: 22, insetInlineEnd: 'auto' }}>
              <div className="recipe-dock-head">
                <span>{isAr ? 'اختر باقة الشيف (-١٥٪)' : 'Launch Chef Auto-Shop (-15%)'}</span>
                <button className="icon-btn" style={{ width: 24, height: 24 }} onClick={() => setChefMenuOpen(false)}>
                  <X size={13} />
                </button>
              </div>
              <div className="recipe-list">
                {RECIPE_BUNDLES.map((b) => (
                  <button
                    key={b.id}
                    className="recipe-btn"
                    onClick={() => {
                      setChefMenuOpen(false);
                      engineCb.runRecipeAutopilot?.(b.id);
                    }}
                  >
                    <span className="recipe-emoji">{b.emoji}</span>
                    <div>
                      <div className="recipe-title">{isAr ? b.nameAr : b.nameEn}</div>
                      <div className="recipe-tag">{isAr ? b.taglineAr : b.taglineEn}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

        {/* Bottom-Right Cart & Checkout CTA */}
        <div className="hud-bottom-right">
          {hoveredSku && (
            <button
              className="util-pill"
              onClick={() => setInspectedSkuId(hoveredSku.id)}
              title="Inspect 3D Product"
            >
              <Info size={14} color="#d8b878" />
              <span>{isAr ? 'فحص ٣٦٠°' : '360° Inspect'}</span>
            </button>
          )}

          <button className="cart-summary-pill cart-fab" onClick={() => setCartDrawerOpen(true)}>
            <span className="cart-badge tabular">{summary.itemCount}</span>
            <div className="cart-meta">
              <span className="cart-meta-top">
                {summary.itemCount} {isAr ? 'منتجات في السلة' : summary.itemCount === 1 ? 'item' : 'items'}
              </span>
              <span className="cart-meta-total tabular">
                {summary.subtotal.toLocaleString()} {cur}
              </span>
            </div>
          </button>

          <button
            className="btn-primary checkout-cta"
            disabled={summary.itemCount === 0}
            onClick={() => engineCb.startCheckout?.()}
          >
            <span>{isAr ? 'على الكاشير' : 'To Checkout'}</span>
          </button>
        </div>
      </>
    )}

    {/* ZERO-RENDER 3D PROJECTED PRODUCT HOVER TOOLTIP */}
    <div ref={tooltipRef} className="hover-tooltip">
      {hoveredSku && (
        <div className="hover-tooltip-card">
          <div className="tooltip-name">{isAr ? hoveredSku.nameAr : hoveredSku.nameEn}</div>
          <div className="tooltip-price tabular">
            {hoveredSku.price} {cur}{' '}
            <span className="tooltip-weight">
              / {isAr ? hoveredSku.weightAr : hoveredSku.weightEn}
            </span>
          </div>
          <div className="tooltip-hint">
            {isAr ? 'اضغط للإضافة • كليك يمين للفحص ٣٦٠°' : 'Click to add • Right-click 360°'}
          </div>
        </div>
      )}
    </div>

    {/* STAGE 4: CHECKOUT LIVE COUNTER CARD */}
    {phase === 'checkout' && (
      <div className="checkout-card">
        <div className="checkout-lane-label tabular">
          {isAr
            ? `كاشير ٢ • مسح ${checkoutLive.scannedCount} / ${checkoutLive.totalCount}`
            : `LANE 02 • SCANNING ${checkoutLive.scannedCount} / ${checkoutLive.totalCount}`}
        </div>
        <div className="checkout-live-total tabular">
          {checkoutLive.liveTotal.toLocaleString()} <span>{cur}</span>
        </div>
        <div className="checkout-last-item">
          {checkoutLive.lastScannedName || (isAr ? 'جاري تفريغ السلة...' : 'Unpacking basket...')}
        </div>
        <button className="checkout-skip-btn" onClick={() => engineCb.skipCheckout?.()}>
          {isAr ? 'تخطي للفاتورة' : 'Skip to Receipt'}
        </button>
      </div>
    )}

    {/* CART DRAWER (Remove items with live 3D Basket Heightmap Reflow!) */}
    {cartDrawerOpen && (
      <div className="cart-drawer-backdrop" onClick={() => setCartDrawerOpen(false)}>
        <div className="cart-drawer" onClick={(e) => e.stopPropagation()}>
          <div className="cart-drawer-head">
            <h3>{isAr ? `سلة المشتريات (${summary.itemCount})` : `Your 3D Basket (${summary.itemCount})`}</h3>
            <button className="icon-btn" onClick={() => setCartDrawerOpen(false)}>
              <X size={16} />
            </button>
          </div>

          <div className="cart-drawer-items">
            {summary.entries.length === 0 ? (
              <div className="cart-empty-msg">
                {isAr ? 'السلة فارغة — اضغط على أي منتج على الرف!' : 'Your basket is empty — click any product on the shelves!'}
              </div>
            ) : (
              summary.entries.map(({ sku, qty }) => (
                <div key={sku.id} className="cart-item-row">
                  <div className="cart-item-info">
                    <div className="cart-item-name">{isAr ? sku.nameAr : sku.nameEn}</div>
                    <div className="cart-item-price tabular">
                      {sku.price} {cur} × {qty} = <strong>{sku.price * qty} {cur}</strong>
                    </div>
                  </div>
                  <button
                    className="icon-btn cart-inspect-btn"
                    onClick={() => {
                      setCartDrawerOpen(false);
                      setInspectedSkuId(sku.id);
                    }}
                    title="360° Inspect"
                  >
                    <Info size={14} />
                  </button>
                  <div className="qty-stepper">
                    <button onClick={() => engineCb.removeOneFromCart?.(sku.id)} aria-label="Remove">
                      <Minus size={13} />
                    </button>
                    <span className="tabular">{qty}</span>
                    <button onClick={() => engineCb.addItemFromUI?.(sku.id)} aria-label="Add">
                      <Plus size={13} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="cart-drawer-foot">
            <div className="cart-drawer-total">
              <span>{isAr ? 'الإجمالي (شامل الضريبة)' : 'Total (incl. 14% VAT)'}</span>
              <span className="tabular">
                {summary.total.toLocaleString()} {cur}
              </span>
            </div>
            <button
              className="btn-primary"
              disabled={summary.itemCount === 0}
              onClick={() => engineCb.startCheckout?.()}
            >
              {isAr ? 'الانتقال إلى الكاشير' : 'Proceed to Checkout'}
            </button>
          </div>
        </div>
      </div>
    )}

      {/* UPGRADE #3: 360° 3D PRODUCT INSPECT MODAL */}
      <InspectModal engineRef={engineRef} />

      {/* STAGE 5 + UPGRADE #5: SERRATED THERMAL RECEIPT & RETINA PNG DOWNLOAD */}
      <ReceiptOverlay />

      {/* Live Engine Telemetry Pill */}
      {phase !== 'loading' && (
        <div className="telemetry-pill tabular">
          {fps} FPS · {drawCalls} calls
        </div>
      )}
    </div>
  );
};

export default App;
