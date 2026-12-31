import * as THREE from 'three';
import { PACKAGED_SKUS, type ProductSku } from '../../data/catalog';

const ATLAS_SIZE = 2048;
const ORM_SIZE = 1024;
const COLS = 4;
const ROWS = 4;
const TILE_PX = ATLAS_SIZE / COLS; // 512
const ORM_TILE_PX = ORM_SIZE / COLS; // 256
const GUTTER = 8;
const INNER = TILE_PX - GUTTER * 2; // 496

export interface PackagingAtlasBundle {
  albedoTextures: THREE.CanvasTexture[]; // [atlas0 (0..15), atlas1 (16..31)]
  ormTextures: THREE.CanvasTexture[];
  getUvRect: (atlasIndex: number) => [number, number, number, number]; // [uOff, vOff, uScale, vScale]
  getAtlasGroup: (atlasIndex: number) => number; // 0 or 1
  dispose: () => void;
}

/**
 * Generates crisp 512x512 retail packaging graphics + synchronized ORM (AO/Roughness/Metalness) maps
 * into 2 power-of-two 2048x2048 atlases (32 slots covering all packaged SKUs) with unified flipY = false
 * and 8px gutter edge-bleed extrusion (zero mipmap seam artifacts!).
 */
export function buildPackagingAtlases(maxAnisotropy: number): PackagingAtlasBundle {
  const numAtlases = 2;
  const albedoTextures: THREE.CanvasTexture[] = [];
  const ormTextures: THREE.CanvasTexture[] = [];

  for (let g = 0; g < numAtlases; g++) {
    const aCanvas = document.createElement('canvas');
    aCanvas.width = ATLAS_SIZE;
    aCanvas.height = ATLAS_SIZE;
    const aCtx = aCanvas.getContext('2d')!;
    aCtx.fillStyle = '#f8fafc';
    aCtx.fillRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);

    const oCanvas = document.createElement('canvas');
    oCanvas.width = ORM_SIZE;
    oCanvas.height = ORM_SIZE;
    const oCtx = oCanvas.getContext('2d')!;
    // Default neutral ORM: R=255 (AO=1), G=140 (roughness~0.55), B=0 (metalness=0)
    oCtx.fillStyle = 'rgb(255, 140, 0)';
    oCtx.fillRect(0, 0, ORM_SIZE, ORM_SIZE);

    const groupSkus = PACKAGED_SKUS.filter(
      (s) => s.atlasIndex !== undefined && Math.floor(s.atlasIndex / 16) === g
    );

    for (const sku of groupSkus) {
      const localIdx = (sku.atlasIndex ?? 0) % 16;
      const col = localIdx % COLS;
      const row = Math.floor(localIdx / COLS);

      drawSkuAlbedoTile(aCtx, col * TILE_PX, row * TILE_PX, sku);
      drawSkuOrmTile(oCtx, col * ORM_TILE_PX, row * ORM_TILE_PX, sku);
    }

    const aTex = new THREE.CanvasTexture(aCanvas);
    aTex.colorSpace = THREE.SRGBColorSpace;
    aTex.flipY = false;
    aTex.anisotropy = Math.min(8, maxAnisotropy);
    aTex.minFilter = THREE.LinearMipmapLinearFilter;
    aTex.needsUpdate = true;

    const oTex = new THREE.CanvasTexture(oCanvas);
    oTex.colorSpace = THREE.NoColorSpace;
    oTex.flipY = false;
    oTex.anisotropy = Math.min(4, maxAnisotropy);
    oTex.needsUpdate = true;

    albedoTextures.push(aTex);
    ormTextures.push(oTex);
  }

  const getUvRect = (atlasIndex: number): [number, number, number, number] => {
    const localIdx = atlasIndex % 16;
    const col = localIdx % COLS;
    const row = Math.floor(localIdx / COLS);
    const uOff = (col * TILE_PX + GUTTER) / ATLAS_SIZE;
    const vOff = (row * TILE_PX + GUTTER) / ATLAS_SIZE;
    const span = INNER / ATLAS_SIZE;
    return [uOff, vOff, span, span];
  };

  return {
    albedoTextures,
    ormTextures,
    getUvRect,
    getAtlasGroup: (idx: number) => Math.floor(idx / 16),
    dispose: () => {
      albedoTextures.forEach((t) => t.dispose());
      ormTextures.forEach((t) => t.dispose());
    },
  };
}

function drawSkuAlbedoTile(ctx: CanvasRenderingContext2D, ox: number, oy: number, sku: ProductSku): void {
  const [bg, accent, ink] = sku.palette;

  // Fill entire cell including 8px gutter with primary color (anti-mipmap bleed!)
  ctx.fillStyle = bg;
  ctx.fillRect(ox, oy, TILE_PX, TILE_PX);

  const x = ox + GUTTER;
  const y = oy + GUTTER;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, INNER, INNER);
  ctx.clip();

  if (sku.template === 'T_BOX') {
    // Sub-regions inside 496x496:
    // Front [0..296, 0..384], Back [296..412, 0..384], Spines [412..496, 0..384], Top/Bot [0..496, 384..496]
    drawFrontDesign(ctx, x, y, 296, 384, sku);
    drawBackNutrition(ctx, x + 296, y, 116, 384, sku);
    // Side spines
    ctx.fillStyle = accent;
    ctx.fillRect(x + 412, y, 84, 384);
    ctx.save();
    ctx.translate(x + 454, y + 192);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = bg === '#FFFFFF' ? '#0F172A' : '#FFFFFF';
    ctx.font = '800 26px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(sku.brand, 0, 8);
    ctx.restore();
    // Top/Bottom flaps
    ctx.fillStyle = bg;
    ctx.fillRect(x, y + 384, INNER, 112);
    ctx.fillStyle = accent;
    ctx.fillRect(x, y + 384, INNER, 18);
    ctx.fillStyle = ink;
    ctx.font = '700 24px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${sku.brand} • ${sku.weightEn}`, x + 150, y + 452);
  } else if (sku.template === 'T_WRAP') {
    // Metallic top/bottom rims [0..80] & [416..496], 360 label [80..416]
    ctx.fillStyle = sku.finish === 'metallic' ? '#D4D8DF' : accent;
    ctx.fillRect(x, y, INNER, 80);
    ctx.fillRect(x, y + 416, INNER, 80);
    // Center front label at u=0.18..0.82
    drawFrontDesign(ctx, x + 64, y + 80, 368, 336, sku);
    // Side wrap nutrition/barcode strips
    drawMiniBarcode(ctx, x + 8, y + 260, 48, 120);
    drawMiniBarcode(ctx, x + 438, y + 260, 48, 120);
  } else if (sku.template === 'T_BOTTLE') {
    // Cap swatch [0..496, 0..120], Bottle body swatch [416..496, 120..440], Front label [0..280, 120..440]
    ctx.fillStyle = accent;
    ctx.fillRect(x, y, INNER, 120);
    // Bottle liquid/plastic body swatch on right
    ctx.fillStyle = bg;
    ctx.fillRect(x + 280, y + 120, 216, 376);
    // Crisp die-cut white/cream front label
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(x, y + 120, 280, 320);
    drawFrontDesign(ctx, x + 10, y + 130, 260, 300, sku);
    drawBackNutrition(ctx, x + 286, y + 135, 118, 290, sku);
  } else {
    // T_POUCH: crimp top [0..64], front [0..312, 64..432], back [312..496, 64..432], bottom [432..496]
    ctx.fillStyle = accent;
    ctx.fillRect(x, y, INNER, 64);
    ctx.fillRect(x, y + 432, INNER, 64);
    // Crimp vertical ridges
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    for (let cx = x + 6; cx < x + INNER; cx += 12) {
      ctx.fillRect(cx, y + 4, 4, 52);
      ctx.fillRect(cx, y + 438, 4, 52);
    }
    drawFrontDesign(ctx, x, y + 64, 312, 368, sku);
    drawBackNutrition(ctx, x + 312, y + 64, 184, 368, sku);
  }

  ctx.restore();
}

function drawFrontDesign(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  sku: ProductSku
): void {
  const [bg, accent, ink] = sku.palette;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  // Base fill
  ctx.fillStyle = bg;
  ctx.fillRect(x, y, w, h);

  // 8 Distinct Graphic Retail Templates
  const style = sku.layoutStyle;
  if (style === 0) {
    // Diagonal hero sash
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(x, y + h * 0.56);
    ctx.lineTo(x + w, y + h * 0.36);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    ctx.fill();
  } else if (style === 1) {
    // Heritage arch crest
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.roundRect(x + 14, y + 14, w - 28, h - 28, [w * 0.4, w * 0.4, 12, 12]);
    ctx.fill();
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(x + 22, y + 22, w - 44, h - 44, [w * 0.36, w * 0.36, 8, 8]);
    ctx.fill();
  } else if (style === 2) {
    // Bold Color-Block Split
    ctx.fillStyle = accent;
    ctx.fillRect(x, y, w, h * 0.34);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(x, y + h * 0.34, w, 8);
  } else if (style === 3) {
    // Circular window + pasta/grain pattern
    ctx.fillStyle = accent;
    ctx.fillRect(x, y + h * 0.72, w, h * 0.28);
    ctx.fillStyle = '#FEF3C7';
    ctx.beginPath();
    ctx.arc(x + w * 0.5, y + h * 0.55, w * 0.30, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 6;
    ctx.stroke();
  } else if (style === 4) {
    // Sunburst radial rays
    ctx.save();
    ctx.translate(x + w * 0.5, y + h * 0.52);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    for (let i = 0; i < 12; i++) {
      ctx.rotate(Math.PI / 6);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-18, -h);
      ctx.lineTo(18, -h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = accent;
    ctx.fillRect(x, y + h * 0.78, w, h * 0.22);
  } else if (style === 5) {
    // Organic framed kraft band
    ctx.fillStyle = accent;
    ctx.fillRect(x, y + h * 0.38, w, h * 0.36);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 3;
    ctx.strokeRect(x + 12, y + 12, w - 24, h - 24);
  } else if (style === 6) {
    // Modern vertical stripes
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    for (let sx = x + 16; sx < x + w; sx += 34) {
      ctx.fillRect(sx, y, 14, h);
    }
    ctx.fillStyle = accent;
    ctx.fillRect(x, y + h * 0.14, w, h * 0.22);
  } else {
    // Retro Gingham Band
    ctx.fillStyle = accent;
    ctx.fillRect(x, y, w, 42);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    for (let gx = x; gx < x + w; gx += 24) {
      ctx.fillRect(gx, y, 12, 21);
      ctx.fillRect(gx + 12, y + 21, 12, 21);
    }
  }

  // Brand pill header
  const pillW = Math.min(w - 28, 210);
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.roundRect(x + (w - pillW) / 2, y + 22, pillW, 42, 21);
  ctx.fill();
  ctx.fillStyle = bg === '#FFFFFF' ? '#0F172A' : bg;
  ctx.font = '900 22px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(sku.brand, x + w * 0.5, y + 44);

  // Vector Illustration Emblem in center
  drawBrandMotif(ctx, x + w * 0.5, y + h * 0.50, Math.min(w, h) * 0.22, sku);

  // Crisp Product Title
  const titleBg = 'rgba(15, 23, 42, 0.72)';
  ctx.fillStyle = titleBg;
  ctx.beginPath();
  ctx.roundRect(x + 14, y + h * 0.67, w - 28, 66, 12);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 20px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  const words = sku.nameEn.split(' ');
  const line1 = words.slice(0, 2).join(' ');
  const line2 = words.slice(2).join(' ');
  ctx.fillText(line1, x + w * 0.5, y + h * 0.67 + (line2 ? 23 : 35));
  if (line2) {
    ctx.fillStyle = '#FDE047';
    ctx.font = '700 17px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(line2, x + w * 0.5, y + h * 0.67 + 47);
  }

  // Weight & Promo Pill at bottom
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.roundRect(x + 18, y + h - 38, 86, 26, 13);
  ctx.fill();
  ctx.fillStyle = '#0F172A';
  ctx.font = '800 15px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(sku.weightEn, x + 61, y + h - 24);

  // Quality badge
  ctx.fillStyle = '#FFC400';
  ctx.beginPath();
  ctx.arc(x + w - 34, y + h - 28, 20, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#18181B';
  ctx.font = '900 11px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('100%', x + w - 34, y + h - 27);

  ctx.restore();
}

function drawBrandMotif(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  sku: ProductSku
): void {
  ctx.save();
  ctx.translate(cx, cy);

  // Clean medallion backing
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.05, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = sku.palette[1];
  ctx.lineWidth = 4;
  ctx.stroke();

  const mainCol = sku.palette[0] === '#FFFFFF' ? sku.palette[1] : sku.palette[0];
  ctx.fillStyle = mainCol;
  ctx.strokeStyle = mainCol;

  switch (sku.iconType) {
    case 'tomato':
    case 'berry':
      ctx.beginPath();
      ctx.arc(0, 4, r * 0.62, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#16A34A';
      ctx.beginPath();
      ctx.ellipse(0, -r * 0.56, r * 0.34, r * 0.14, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'citrus':
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.68, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 3;
      for (let i = 0; i < 6; i++) {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos((i * Math.PI) / 3) * r * 0.62, Math.sin((i * Math.PI) / 3) * r * 0.62);
        ctx.stroke();
      }
      break;
    case 'wheat':
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, r * 0.65);
      ctx.lineTo(0, -r * 0.65);
      ctx.stroke();
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.ellipse(-r * 0.22, i * r * 0.22, r * 0.22, r * 0.1, -0.5, 0, Math.PI * 2);
        ctx.ellipse(r * 0.22, i * r * 0.22, r * 0.22, r * 0.1, 0.5, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    case 'coffee':
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.44, r * 0.64, 0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FEF3C7';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-r * 0.12, -r * 0.46);
      ctx.quadraticCurveTo(r * 0.14, 0, -r * 0.08, r * 0.46);
      ctx.stroke();
      break;
    case 'milk':
      ctx.fillStyle = '#0284C7';
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.68);
      ctx.quadraticCurveTo(r * 0.62, r * 0.1, 0, r * 0.68);
      ctx.quadraticCurveTo(-r * 0.62, r * 0.1, 0, -r * 0.68);
      ctx.fill();
      break;
    case 'honey':
      for (const [hx, hy] of [[-0.28, -0.18], [0.28, -0.18], [0, 0.26]]) {
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (k * Math.PI) / 3;
          const px = hx * r + Math.cos(a) * r * 0.28;
          const py = hy * r + Math.sin(a) * r * 0.28;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      }
      break;
    case 'olive':
    case 'leaf':
      ctx.fillStyle = '#15803D';
      ctx.beginPath();
      ctx.ellipse(-r * 0.18, 0, r * 0.45, r * 0.22, -0.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(r * 0.22, 0.08 * r, r * 0.42, r * 0.20, 0.6, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'corn':
      ctx.fillStyle = '#EAB308';
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.34, r * 0.64, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#16A34A';
      ctx.beginPath();
      ctx.ellipse(-r * 0.32, r * 0.26, r * 0.18, r * 0.42, -0.4, 0, Math.PI * 2);
      ctx.ellipse(r * 0.32, r * 0.26, r * 0.18, r * 0.42, 0.4, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'pasta':
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      for (const dy of [-0.32, 0, 0.32]) {
        ctx.beginPath();
        ctx.moveTo(-r * 0.48, dy * r - r * 0.14);
        ctx.lineTo(r * 0.48, dy * r + r * 0.14);
        ctx.stroke();
      }
      break;
    case 'bubble':
      for (const [bx, by, br] of [[-0.22, 0.18, 0.34], [0.28, -0.15, 0.25], [0.02, -0.35, 0.18]]) {
        ctx.beginPath();
        ctx.arc(bx * r, by * r, br * r, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    default:
      // 4-point star sparkle
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const rad = i % 2 === 0 ? r * 0.68 : r * 0.24;
        const a = (i * Math.PI) / 4;
        if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
        else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      ctx.closePath();
      ctx.fill();
      break;
  }

  ctx.restore();
}

function drawBackNutrition(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  sku: ProductSku
): void {
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(x + 6, y + 14, w - 12, h - 28);
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 10, y + 18, w - 20, h * 0.56);

  ctx.fillStyle = '#0F172A';
  ctx.font = '800 11px "IBM Plex Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('NUTRITION', x + 15, y + 36);
  ctx.fillRect(x + 14, y + 42, w - 28, 3);

  const rows = [
    `KCAL  ${sku.nutrition.kcal}`,
    `PROT  ${sku.nutrition.protein}`,
    `CARB  ${sku.nutrition.carbs}`,
    `FAT   ${sku.nutrition.fat}`,
  ];
  ctx.font = '600 10px "IBM Plex Mono", monospace';
  rows.forEach((line, idx) => {
    const ry = y + 62 + idx * 24;
    ctx.fillText(line, x + 15, ry);
    ctx.fillStyle = '#CBD5E1';
    ctx.fillRect(x + 14, ry + 6, w - 28, 1);
    ctx.fillStyle = '#0F172A';
  });

  // Mini EAN-13 barcode at bottom of back panel
  drawMiniBarcode(ctx, x + 14, y + h - 92, w - 28, 62);
}

function drawMiniBarcode(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#0F172A';
  const bars = 20;
  const step = (w - 8) / bars;
  for (let i = 0; i < bars; i++) {
    const bw = (i * 7 + 3) % 3 === 0 ? step * 0.65 : step * 0.35;
    ctx.fillRect(x + 4 + i * step, y + 5, Math.max(1, bw), h - 10);
  }
}

function drawSkuOrmTile(ctx: CanvasRenderingContext2D, ox: number, oy: number, sku: ProductSku): void {
  // R = AO (255 = full lit, darkened subtly near bottom heel!), G = Roughness, B = Metalness
  let rough = 122;
  let metal = 0;
  if (sku.finish === 'matte') {
    rough = 226; // Authentic matte kraft / flour / oat paper (0.89)
    metal = 0;
  } else if (sku.finish === 'satin') {
    rough = 108; // Crisp laminated retail cardboard (0.42)
    metal = 0;
  } else if (sku.finish === 'glossy') {
    rough = 34;  // Glass jars / squeeze plastic / glossy tubs (0.13 specular highlights!)
    metal = 0;
  } else if (sku.finish === 'metallic') {
    rough = 82;
    metal = 148;
  }

  ctx.fillStyle = `rgb(255, ${rough}, ${metal})`;
  ctx.fillRect(ox, oy, ORM_TILE_PX, ORM_TILE_PX);

  // Metallic brushed aluminum/tin rims on T_WRAP cans + crisp satin paper wrap label!
  if (sku.template === 'T_WRAP' && sku.finish === 'metallic') {
    ctx.fillStyle = 'rgb(255, 62, 232)';
    ctx.fillRect(ox, oy, ORM_TILE_PX, 44);
    ctx.fillRect(ox, oy + ORM_TILE_PX - 44, ORM_TILE_PX, 44);
    // Satin printed label wrap with subtle metallic sheen
    ctx.fillStyle = 'rgb(255, 98, 22)';
    ctx.fillRect(ox, oy + 44, ORM_TILE_PX, ORM_TILE_PX - 88);
  }
  // Glossy glass/plastic bottle body vs matte-satin paper front label on T_BOTTLE
  if (sku.template === 'T_BOTTLE') {
    ctx.fillStyle = 'rgb(255, 28, 12)';
    ctx.fillRect(ox, oy, ORM_TILE_PX, ORM_TILE_PX);
    // Satin paper front label stands out tactiley against glossy glass/plastic!
    ctx.fillStyle = 'rgb(255, 134, 0)';
    ctx.fillRect(ox + 4, oy + 62, 140, 160);
    // Metallic brushed lug cap for glass jars
    if (sku.archetype === 'glass_jar') {
      ctx.fillStyle = 'rgb(255, 64, 210)';
      ctx.fillRect(ox, oy, ORM_TILE_PX, 60);
    }
  }

  // Subtle baked bottom-heel contact AO darkening inside R channel for realistic shelf grounding!
  const heelY = sku.template === 'T_BOX' ? oy + 178 : oy + ORM_TILE_PX - 26;
  const aoGrad = ctx.createLinearGradient(0, heelY, 0, heelY + 22);
  aoGrad.addColorStop(0, 'rgba(0, 0, 0, 0.0)');
  aoGrad.addColorStop(1, 'rgba(130, 0, 0, 0.42)');
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = aoGrad;
  ctx.fillRect(ox, heelY, ORM_TILE_PX, 22);
  ctx.globalCompositeOperation = 'source-over';
}
