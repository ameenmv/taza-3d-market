export type SectionId =
  | 'produce'
  | 'bakery'
  | 'meat'
  | 'dairy'
  | 'grocery'
  | 'sweets'
  | 'drinks'
  | 'home';

export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface SectionSpec {
  id: SectionId;
  index: number;
  nameEn: string;
  nameAr: string;
  subtitleEn: string;
  subtitleAr: string;
  accentHex: string;
  /** World coordinate for Dollhouse/Blueprint pin */
  pinPos: [number, number, number];
  /** Ideal rail camera vantage */
  camPos: [number, number, number];
  /** Ideal rail camera look target */
  lookTarget: [number, number, number];
  /** Nearest waypoint graph node */
  waypointNode: string;
  /** Accent PointLight target position & tint */
  lightPos: [number, number, number];
  lightColor: number;
  lightIntensity: number;
  /** Blueprint clickable rectangle [minX, maxX, minZ, maxZ] */
  zoneBounds: [number, number, number, number];
}

export interface WaypointNode {
  id: string;
  pos: [number, number, number];
  neighbors: string[];
}

export interface ColliderBox2D {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface PromoBannerSpec {
  pos: [number, number, number];
  rotY: number;
  titleEn: string;
  titleAr: string;
  price: number;
  badgeEn: string;
  badgeAr: string;
}

export const STORE = {
  width: 26,
  depth: 22,
  height: 4.6,
  halfW: 13,
  halfD: 11,
  doorZ: 11.0,
  entranceX: -5.8,
  exitX: 7.8,
  brandPrimary: '#E31837',
  brandGold: '#FFC400',
  vatRate: 0.14, // 14% Egypt VAT
} as const;

export const DOLLHOUSE_CAMERA = {
  pos: [-6.4, 22.0, 36.8] as [number, number, number],
  target: [-1.8, 0.2, 1.8] as [number, number, number],
  fov: 35,
};

export const BLUEPRINT_CAMERA = {
  pos: [0.0, 42.0, 15.0] as [number, number, number],
  target: [0.0, 0.0, 0.6] as [number, number, number],
  fov: 35,
};

export const CHECKOUT_CONFIG = {
  lanesX: [-1.4, 1.6, 4.6, 7.6, 10.6] as readonly number[],
  heroLaneIndex: 1, // Lane #2 at x = 1.6
  laneZ: 7.6,
  camPos: [-0.75, 1.92, 5.45] as [number, number, number],
  lookTarget: [1.75, 1.02, 8.25] as [number, number, number],
  waypointNode: 'checkout_hub',
  basketDeckPos: [1.6, 0.92, 6.45] as [number, number, number],
  beltStart: [1.6, 0.92, 6.85] as [number, number, number],
  scannerPos: [1.6, 0.92, 8.18] as [number, number, number],
  beltEnd: [1.6, 0.92, 8.58] as [number, number, number],
  bagPositions: [
    [1.48, 0.90, 9.02] as [number, number, number],
    [1.82, 0.90, 9.02] as [number, number, number],
  ],
};

export const SECTIONS: SectionSpec[] = [
  {
    id: 'produce',
    index: 0,
    nameEn: 'Fresh Produce',
    nameAr: 'خضار وفاكهة',
    subtitleEn: 'Farm-picked fruits & crisp greens',
    subtitleAr: 'فواكه وخضروات طازجة يومياً',
    accentHex: '#22A06B',
    pinPos: [-9.2, 2.3, 2.2],
    camPos: [-5.3, 1.72, 5.2],
    lookTarget: [-9.8, 1.05, 1.6],
    waypointNode: 'front_left',
    lightPos: [-8.8, 3.2, 2.2],
    lightColor: 0xfff8e4,
    lightIntensity: 85,
    zoneBounds: [-12.6, -6.2, -3.5, 7.2],
  },
  {
    id: 'bakery',
    index: 1,
    nameEn: 'Artisan Bakery',
    nameAr: 'المخبوزات',
    subtitleEn: 'Warm croissants & sourdough loaves',
    subtitleAr: 'كرواسون ومخبوزات ساخنة من الفرن',
    accentHex: '#D97706',
    pinPos: [-9.2, 2.5, -9.2],
    camPos: [-8.4, 1.60, -6.4],
    lookTarget: [-9.2, 1.25, -10.2],
    waypointNode: 'back_left',
    lightPos: [-9.0, 3.1, -8.8],
    lightColor: 0xffd39a,
    lightIntensity: 100,
    zoneBounds: [-12.6, -5.8, -10.8, -6.0],
  },
  {
    id: 'meat',
    index: 2,
    nameEn: 'Meat & Deli',
    nameAr: 'لحوم ومشويات',
    subtitleEn: 'Rotisserie, prime cuts & cold deli',
    subtitleAr: 'فراخ مشوية ولحوم بلدي ومصنعات',
    accentHex: '#E31837',
    pinPos: [-0.2, 2.5, -9.0],
    camPos: [0.45, 1.74, -5.35],
    lookTarget: [-0.2, 0.94, -9.15],
    waypointNode: 'back_center',
    lightPos: [-0.2, 3.1, -8.4],
    lightColor: 0xffe2d9,
    lightIntensity: 90,
    zoneBounds: [-4.6, 4.2, -10.8, -7.2],
  },
  {
    id: 'dairy',
    index: 3,
    nameEn: 'Dairy & Eggs',
    nameAr: 'ألبان وبيض',
    subtitleEn: 'Chilled farm milk, yogurt & juices',
    subtitleAr: 'حليب مزارع وأجبان وزبادي وعصائر',
    accentHex: '#0EA5E9',
    pinPos: [8.6, 2.5, -9.2],
    camPos: [8.0, 1.58, -6.35],
    lookTarget: [8.6, 1.28, -10.2],
    waypointNode: 'back_right',
    lightPos: [8.6, 3.1, -8.8],
    lightColor: 0xd8f1ff,
    lightIntensity: 95,
    zoneBounds: [5.0, 12.6, -10.8, -7.2],
  },
  {
    id: 'grocery',
    index: 4,
    nameEn: 'Pantry & Grocery',
    nameAr: 'البقالة',
    subtitleEn: 'Flour, pasta, sauces & canned staples',
    subtitleAr: 'دقيق ومكرونة وصلصات ومعلبات أساسية',
    accentHex: '#E31837',
    pinPos: [-2.0, 2.5, -0.5],
    camPos: [-2.15, 1.54, 1.15],
    lookTarget: [-0.25, 1.26, -0.85],
    waypointNode: 'aisle_1_mid',
    lightPos: [-1.8, 3.2, -0.4],
    lightColor: 0xfffdf6,
    lightIntensity: 85,
    zoneBounds: [-4.3, 0.3, -4.8, 3.8],
  },
  {
    id: 'sweets',
    index: 5,
    nameEn: 'Coffee & Sweets',
    nameAr: 'قهوة وحلويات',
    subtitleEn: 'Cereals, dark roast, honey & treats',
    subtitleAr: 'رقائق فطار وقهوة مختصة وعسل وحلويات',
    accentHex: '#9333EA',
    pinPos: [1.7, 2.5, -0.5],
    camPos: [1.45, 1.54, 1.25],
    lookTarget: [3.55, 1.26, -0.75],
    waypointNode: 'aisle_2_mid',
    lightPos: [1.9, 3.2, -0.4],
    lightColor: 0xfff5eb,
    lightIntensity: 85,
    zoneBounds: [0.3, 4.1, -4.8, 3.8],
  },
  {
    id: 'drinks',
    index: 6,
    nameEn: 'Beverages',
    nameAr: 'المشروبات',
    subtitleEn: 'Cold brew, fresh juices & sparkling',
    subtitleAr: 'عصائر طبيعية ومشروبات باردة وفوارة',
    accentHex: '#0284C7',
    pinPos: [5.5, 2.5, -0.5],
    camPos: [5.25, 1.54, 1.15],
    lookTarget: [7.35, 1.26, -0.85],
    waypointNode: 'aisle_3_mid',
    lightPos: [5.6, 3.2, -0.4],
    lightColor: 0xe6f7ff,
    lightIntensity: 85,
    zoneBounds: [4.1, 7.9, -4.8, 3.8],
  },
  {
    id: 'home',
    index: 7,
    nameEn: 'Home & Care',
    nameAr: 'البيت والعناية',
    subtitleEn: 'Laundry care, soaps & essentials',
    subtitleAr: 'منظفات الغسيل والمنزل والعناية اليومية',
    accentHex: '#10B981',
    pinPos: [10.6, 2.5, -0.5],
    camPos: [9.35, 1.54, 1.15],
    lookTarget: [11.95, 1.26, -0.85],
    waypointNode: 'aisle_4_mid',
    lightPos: [10.2, 3.2, -0.4],
    lightColor: 0xeefcf8,
    lightIntensity: 85,
    zoneBounds: [8.3, 12.6, -4.8, 3.8],
  },
];

export const SECTION_BY_ID: Record<SectionId, SectionSpec> = Object.fromEntries(
  SECTIONS.map((s) => [s.id, s])
) as Record<SectionId, SectionSpec>;

/** Hanging yellow promotional price banners matching the iconic Korzinka ceiling feel */
export const PROMO_BANNERS: PromoBannerSpec[] = [
  {
    pos: [-6.8, 3.45, 2.5],
    rotY: 0.25,
    titleEn: 'Fresh Harvest',
    titleAr: 'فواكه طازجة',
    price: 55,
    badgeEn: 'HOT DEAL',
    badgeAr: 'عرض اليوم',
  },
  {
    pos: [-1.8, 3.45, -1.6],
    rotY: 0.0,
    titleEn: 'Taza Olive Oil',
    titleAr: 'زيت زيتون بكر',
    price: 245,
    badgeEn: 'BEST PRICE',
    badgeAr: 'أفضل سعر',
  },
  {
    pos: [1.9, 3.45, 0.8],
    rotY: 0.0,
    titleEn: 'Dark Roast 250g',
    titleAr: 'قهوة مختصة',
    price: 185,
    badgeEn: '-20% OFF',
    badgeAr: 'خصم ٢٠٪',
  },
  {
    pos: [5.6, 3.45, -1.4],
    rotY: 0.0,
    titleEn: 'Fresh Citrus 1L',
    titleAr: 'عصير برتقال',
    price: 68,
    badgeEn: 'FRESH',
    badgeAr: 'طازج',
  },
  {
    pos: [-0.2, 3.45, -6.8],
    rotY: 0.0,
    titleEn: 'Rotisserie Grill',
    titleAr: 'فرخة مشوية',
    price: 220,
    badgeEn: 'HOT GRILL',
    badgeAr: 'ساخن الآن',
  },
];

/** Open-corridor navigation graph so Guided Rail transitions NEVER clip through gondolas */
export const WAYPOINT_GRAPH: Record<string, WaypointNode> = {
  entrance_inside: {
    id: 'entrance_inside',
    pos: [-5.8, 1.65, 8.2],
    neighbors: ['front_left', 'front_corridor_1'],
  },
  front_left: {
    id: 'front_left',
    pos: [-5.6, 1.65, 4.9],
    neighbors: ['entrance_inside', 'front_corridor_1', 'mid_left'],
  },
  mid_left: {
    id: 'mid_left',
    pos: [-5.6, 1.65, -2.0],
    neighbors: ['front_left', 'back_left', 'back_corridor_1'],
  },
  back_left: {
    id: 'back_left',
    pos: [-7.8, 1.62, -6.2],
    neighbors: ['mid_left', 'back_corridor_1'],
  },
  back_corridor_1: {
    id: 'back_corridor_1',
    pos: [-2.0, 1.62, -6.0],
    neighbors: ['back_left', 'mid_left', 'back_center', 'aisle_1_mid'],
  },
  back_center: {
    id: 'back_center',
    pos: [0.55, 1.62, -6.0],
    neighbors: ['back_corridor_1', 'back_corridor_2', 'aisle_2_mid'],
  },
  back_corridor_2: {
    id: 'back_corridor_2',
    pos: [5.4, 1.62, -6.0],
    neighbors: ['back_center', 'back_right', 'aisle_3_mid'],
  },
  back_right: {
    id: 'back_right',
    pos: [8.4, 1.60, -6.2],
    neighbors: ['back_corridor_2', 'aisle_4_mid'],
  },
  front_corridor_1: {
    id: 'front_corridor_1',
    pos: [-2.0, 1.60, 4.85],
    neighbors: ['entrance_inside', 'front_left', 'aisle_1_mid', 'checkout_hub'],
  },
  checkout_hub: {
    id: 'checkout_hub',
    pos: [0.5, 1.72, 5.1],
    neighbors: ['front_corridor_1', 'front_corridor_2', 'aisle_2_mid'],
  },
  front_corridor_2: {
    id: 'front_corridor_2',
    pos: [5.4, 1.60, 4.85],
    neighbors: ['checkout_hub', 'front_corridor_3', 'aisle_3_mid'],
  },
  front_corridor_3: {
    id: 'front_corridor_3',
    pos: [9.4, 1.60, 4.85],
    neighbors: ['front_corridor_2', 'aisle_4_mid'],
  },
  aisle_1_mid: {
    id: 'aisle_1_mid',
    pos: [-2.0, 1.56, 0.2],
    neighbors: ['front_corridor_1', 'back_corridor_1'],
  },
  aisle_2_mid: {
    id: 'aisle_2_mid',
    pos: [1.65, 1.56, 0.2],
    neighbors: ['checkout_hub', 'back_center'],
  },
  aisle_3_mid: {
    id: 'aisle_3_mid',
    pos: [5.4, 1.56, 0.2],
    neighbors: ['front_corridor_2', 'back_corridor_2'],
  },
  aisle_4_mid: {
    id: 'aisle_4_mid',
    pos: [9.4, 1.56, 0.2],
    neighbors: ['front_corridor_3', 'back_right'],
  },
};

/** Shortest open-aisle path between two waypoint node IDs */
export function findWaypointPath(startId: string, goalId: string): [number, number, number][] {
  if (startId === goalId) {
    const n = WAYPOINT_GRAPH[goalId];
    return n ? [n.pos] : [];
  }
  const queue: string[][] = [[startId]];
  const visited = new Set<string>([startId]);
  while (queue.length > 0) {
    const path = queue.shift()!;
    const last = path[path.length - 1];
    const node = WAYPOINT_GRAPH[last];
    if (!node) continue;
    for (const next of node.neighbors) {
      if (next === goalId) {
        return [...path, next].map((id) => WAYPOINT_GRAPH[id].pos);
      }
      if (!visited.has(next)) {
        visited.add(next);
        queue.push([...path, next]);
      }
    }
  }
  const end = WAYPOINT_GRAPH[goalId];
  return end ? [end.pos] : [];
}

/** Static 2D AABB colliders for Free-Roam Walk mode (player slides smoothly along aisles!) */
export const WALK_COLLIDERS: ColliderBox2D[] = [
  // Produce islands
  { id: 'produce_island_1', minX: -9.8, maxX: -7.4, minZ: -1.1, maxZ: 2.1 },
  { id: 'produce_island_2', minX: -9.8, maxX: -7.4, minZ: 2.8, maxZ: 6.0 },
  // Left produce wall rack
  { id: 'produce_wall', minX: -13.0, maxX: -11.4, minZ: -3.2, maxZ: 6.6 },
  // Back bakery
  { id: 'bakery_wall', minX: -12.6, maxX: -5.8, minZ: -11.0, maxZ: -9.3 },
  // Back meat/deli counter
  { id: 'meat_counter', minX: -4.3, maxX: 3.9, minZ: -11.0, maxZ: -8.1 },
  // Back dairy chiller
  { id: 'dairy_wall', minX: 5.0, maxX: 12.6, minZ: -11.0, maxZ: -9.2 },
  // 4 Center Gondolas (x = -3.8, -0.2, +3.6, +7.4)
  { id: 'gondola_0', minX: -4.45, maxX: -3.15, minZ: -4.45, maxZ: 3.45 },
  { id: 'gondola_1', minX: -0.85, maxX: 0.45, minZ: -4.45, maxZ: 3.45 },
  { id: 'gondola_2', minX: 2.95, maxX: 4.25, minZ: -4.45, maxZ: 3.45 },
  { id: 'gondola_3', minX: 6.75, maxX: 8.05, minZ: -4.45, maxZ: 3.45 },
  // Right wall Home & Care gondola
  { id: 'home_wall', minX: 11.4, maxX: 13.0, minZ: -4.5, maxZ: 3.6 },
  // 5 Checkout lanes
  { id: 'checkout_0', minX: -2.15, maxX: -0.45, minZ: 6.2, maxZ: 9.4 },
  { id: 'checkout_1', minX: 0.85, maxX: 2.55, minZ: 6.2, maxZ: 9.4 },
  { id: 'checkout_2', minX: 3.85, maxX: 5.55, minZ: 6.2, maxZ: 9.4 },
  { id: 'checkout_3', minX: 6.85, maxX: 8.55, minZ: 6.2, maxZ: 9.4 },
  { id: 'checkout_4', minX: 9.85, maxX: 11.55, minZ: 6.2, maxZ: 9.4 },
];

export const STORE_WALK_BOUNDS = {
  minX: -11.3,
  maxX: 11.2,
  minZ: -8.0,
  maxZ: 10.2,
};
