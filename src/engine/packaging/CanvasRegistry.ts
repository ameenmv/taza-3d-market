import * as THREE from 'three';
import type { Language } from '../../store/useMarketStore';

export interface RegisteredCanvasTexture {
  texture: THREE.CanvasTexture;
  draw: (lang: Language) => void;
}

/**
 * Upgrade #4 Engine Backbone: Bilingual Live 3D CanvasTexture Registry
 * Every 3D storefront sign, aisle header, hanging yellow promo banner, shelf price strip,
 * and 3D POS customer display registers here so switching EN <-> AR updates ALL 3D textures instantaneously!
 */
export class BilingualCanvasRegistry {
  private entries: RegisteredCanvasTexture[] = [];
  private currentLang: Language = 'en';

  public register(
    width: number,
    height: number,
    draw: (ctx: CanvasRenderingContext2D, w: number, h: number, lang: Language) => void,
    options?: { anisotropy?: number; mipmaps?: boolean; flipY?: boolean }
  ): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.flipY = options?.flipY ?? true;
    if (options?.mipmaps === false) {
      texture.generateMipmaps = false;
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
    } else {
      texture.anisotropy = options?.anisotropy ?? 4;
    }

    const redraw = (lang: Language) => {
      ctx.save();
      ctx.clearRect(0, 0, width, height);
      draw(ctx, width, height, lang);
      ctx.restore();
      texture.needsUpdate = true;
    };

    redraw(this.currentLang);
    this.entries.push({ texture, draw: redraw });
    return texture;
  }

  public setLanguage(lang: Language): void {
    this.currentLang = lang;
    for (const entry of this.entries) {
      entry.draw(lang);
    }
  }

  public dispose(): void {
    for (const entry of this.entries) {
      entry.texture.dispose();
    }
    this.entries = [];
  }
}
