import { create } from 'zustand';
import type { SectionId } from '../data/blueprint';
import { STORE } from '../data/blueprint';
import { RECIPE_BUNDLES, SKU_BY_ID, type ProductSku } from '../data/catalog';

export type AppPhase = 'loading' | 'dollhouse' | 'entering' | 'shopping' | 'checkout' | 'receipt';
export type NavMode = 'rail' | 'walk';
export type LightingMood = 'daylight' | 'golden' | 'night';
export type QualityTier = 'high' | 'medium' | 'low';
export type Language = 'en' | 'ar';

export interface CartEntry {
  sku: ProductSku;
  qty: number;
}

export interface CheckoutLiveState {
  scannedCount: number;
  totalCount: number;
  liveTotal: number;
  lastScannedName: string;
}

export interface SpeedrunState {
  active: boolean;
  won: boolean;
  failed: boolean;
  timeLeft: number;
  elapsed: number;
  targetSkuIds: string[];
  collectedSkuIds: string[];
}

export interface EngineCallbacks {
  enterStore?: () => void;
  returnToDollhouse?: () => void;
  goToSection?: (id: SectionId) => void;
  setNavMode?: (mode: NavMode) => void;
  toggleBlueprint?: (enabled: boolean) => void;
  setLightingMood?: (mood: LightingMood) => void;
  setQualityTier?: (tier: QualityTier) => void;
  setLanguage?: (lang: Language) => void;
  setMuted?: (muted: boolean) => void;
  addItemFromUI?: (skuId: string) => void;
  removeOneFromCart?: (skuId: string) => void;
  startCheckout?: () => void;
  skipCheckout?: () => void;
  resetAndShopAgain?: () => void;
  runRecipeAutopilot?: (bundleId: string) => void;
  cancelAutopilot?: () => void;
  startSpeedrun?: () => void;
  cancelSpeedrun?: () => void;
}

export const SPEEDRUN_TARGETS = ['prod_avocado', 'bak_croissant', 'dairy_milk', 'drk_sparkling'];

const INITIAL_SPEEDRUN: SpeedrunState = {
  active: false,
  won: false,
  failed: false,
  timeLeft: 30,
  elapsed: 0,
  targetSkuIds: SPEEDRUN_TARGETS,
  collectedSkuIds: [],
};

interface MarketState {
  phase: AppPhase;
  loadingProgress: number;
  loadingLabel: string;
  activeSection: SectionId;
  navMode: NavMode;
  blueprintOpen: boolean;
  lightingMood: LightingMood;
  qualityTier: QualityTier;
  lang: Language;
  muted: boolean;
  cart: Record<string, number>;
  activeBundleId: string | null;
  autopilotRunning: boolean;
  hoveredSkuId: string | null;
  inspectedSkuId: string | null;
  cartDrawerOpen: boolean;
  checkoutLive: CheckoutLiveState;
  speedrun: SpeedrunState;
  customerHandle: string;
  fps: number;
  drawCalls: number;
  engine: EngineCallbacks;

  setEngineCallbacks: (cb: EngineCallbacks) => void;
  setLoading: (progress: number, label: string) => void;
  setPhase: (phase: AppPhase) => void;
  setActiveSection: (id: SectionId) => void;
  setNavMode: (mode: NavMode) => void;
  setBlueprintOpen: (open: boolean) => void;
  setLightingMood: (mood: LightingMood) => void;
  setQualityTier: (tier: QualityTier) => void;
  setLang: (lang: Language) => void;
  setMuted: (muted: boolean) => void;
  addCartItem: (skuId: string) => void;
  removeCartItem: (skuId: string) => void;
  clearCart: () => void;
  setActiveBundle: (bundleId: string | null) => void;
  setAutopilotRunning: (running: boolean) => void;
  setHoveredSkuId: (id: string | null) => void;
  setInspectedSkuId: (id: string | null) => void;
  setCartDrawerOpen: (open: boolean) => void;
  setCheckoutLive: (partial: Partial<CheckoutLiveState>) => void;
  setSpeedrun: (partial: Partial<SpeedrunState>) => void;
  resetSpeedrun: () => void;
  setCustomerHandle: (handle: string) => void;
  setTelemetry: (fps: number, drawCalls: number) => void;
}

export const useMarketStore = create<MarketState>((set) => ({
  phase: 'loading',
  loadingProgress: 0,
  loadingLabel: 'Booting 3D Engine...',
  activeSection: 'produce',
  navMode: 'rail',
  blueprintOpen: false,
  lightingMood: 'daylight',
  qualityTier: 'medium',
  lang: 'en',
  muted: false,
  cart: {},
  activeBundleId: null,
  autopilotRunning: false,
  hoveredSkuId: null,
  inspectedSkuId: null,
  cartDrawerOpen: false,
  checkoutLive: {
    scannedCount: 0,
    totalCount: 0,
    liveTotal: 0,
    lastScannedName: '',
  },
  speedrun: { ...INITIAL_SPEEDRUN },
  customerHandle: '',
  fps: 60,
  drawCalls: 0,
  engine: {},

  setEngineCallbacks: (engine) => set({ engine }),
  setLoading: (loadingProgress, loadingLabel) => set({ loadingProgress, loadingLabel }),
  setPhase: (phase) => set({ phase }),
  setActiveSection: (activeSection) => set({ activeSection }),
  setNavMode: (navMode) => set({ navMode }),
  setBlueprintOpen: (blueprintOpen) => set({ blueprintOpen }),
  setLightingMood: (lightingMood) => set({ lightingMood }),
  setQualityTier: (qualityTier) => set({ qualityTier }),
  setLang: (lang) => set({ lang }),
  setMuted: (muted) => set({ muted }),
  addCartItem: (skuId) =>
    set((s) => ({
      cart: { ...s.cart, [skuId]: (s.cart[skuId] ?? 0) + 1 },
    })),
  removeCartItem: (skuId) =>
    set((s) => {
      const next = { ...s.cart };
      const cur = next[skuId] ?? 0;
      if (cur <= 1) delete next[skuId];
      else next[skuId] = cur - 1;
      return { cart: next };
    }),
  clearCart: () =>
    set({
      cart: {},
      activeBundleId: null,
      checkoutLive: { scannedCount: 0, totalCount: 0, liveTotal: 0, lastScannedName: '' },
    }),
  setActiveBundle: (activeBundleId) => set({ activeBundleId }),
  setAutopilotRunning: (autopilotRunning) => set({ autopilotRunning }),
  setHoveredSkuId: (hoveredSkuId) => set({ hoveredSkuId }),
  setInspectedSkuId: (inspectedSkuId) => set({ inspectedSkuId }),
  setCartDrawerOpen: (cartDrawerOpen) => set({ cartDrawerOpen }),
  setCheckoutLive: (partial) =>
    set((s) => ({ checkoutLive: { ...s.checkoutLive, ...partial } })),
  setSpeedrun: (partial) =>
    set((s) => ({ speedrun: { ...s.speedrun, ...partial } })),
  resetSpeedrun: () => set({ speedrun: { ...INITIAL_SPEEDRUN } }),
  setCustomerHandle: (customerHandle) => set({ customerHandle }),
  setTelemetry: (fps, drawCalls) => set({ fps, drawCalls }),
}));

export function computeCartSummary(cart: Record<string, number>, activeBundleId: string | null) {
  const entries: CartEntry[] = [];
  let itemCount = 0;
  let subtotal = 0;
  for (const [id, qty] of Object.entries(cart)) {
    const sku = SKU_BY_ID[id];
    if (!sku || qty <= 0) continue;
    entries.push({ sku, qty });
    itemCount += qty;
    subtotal += sku.price * qty;
  }
  const bundle = activeBundleId ? RECIPE_BUNDLES.find((b) => b.id === activeBundleId) : null;
  const discount = bundle ? Math.round((subtotal * bundle.discountPercent) / 100) : 0;
  const afterDiscount = Math.max(0, subtotal - discount);
  const vat = Math.round(afterDiscount * STORE.vatRate);
  const total = afterDiscount + vat;
  return { entries, itemCount, subtotal, discount, vat, total, bundle };
}
