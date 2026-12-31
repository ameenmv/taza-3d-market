declare module 'n8ao' {
  import type * as THREE from 'three';
  import type { Pass } from 'three/addons/postprocessing/Pass.js';

  export interface N8AOConfiguration {
    aoSamples: number;
    aoRadius: number;
    aoTones: number;
    denoiseSamples: number;
    denoiseRadius: number;
    distanceFalloff: number;
    intensity: number;
    denoiseIterations: number;
    renderMode: 0 | 1 | 2 | 3 | 4;
    biasOffset: number;
    biasMultiplier: number;
    color: THREE.Color;
    gammaCorrection: boolean;
    screenSpaceRadius: boolean;
    halfRes: boolean;
    depthAwareUpsampling: boolean;
    colorMultiply: boolean;
    transparencyAware: boolean;
    accumulate: boolean;
    neuralDenoise: boolean;
    depthMips: boolean;
  }

  export class N8AOPass extends Pass {
    public configuration: N8AOConfiguration;
    public autosetGamma: boolean;
    constructor(scene: THREE.Scene, camera: THREE.Camera, width?: number, height?: number);
    public setQualityMode(
      mode: 'Performance' | 'Low' | 'Medium' | 'High' | 'Ultra'
    ): void;
    public setDisplayMode(mode: 'Combined' | 'AO' | 'No AO' | 'Split' | 'Split AO'): void;
    public setSize(width: number, height: number): void;
    public dispose(): void;
  }
}
