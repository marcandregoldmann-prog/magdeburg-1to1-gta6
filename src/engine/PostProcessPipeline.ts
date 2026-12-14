import * as THREE from 'three';
import {
  BloomEffect,
  BrightnessContrastEffect,
  EffectComposer,
  EffectPass,
  HueSaturationEffect,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import type { QualityPreset, WeatherMode } from './types';

export interface QualitySpec {
  maxAxisPx: number;
  shadowMapSize: number;
  enableBloom: boolean;
  bloomScale: number;
}

export const QUALITY_SPECS: Record<QualityPreset, QualitySpec> = {
  sharp_2k: {
    maxAxisPx: 1440,
    shadowMapSize: 2048,
    enableBloom: true,
    bloomScale: 1.0,
  },
  balanced: {
    maxAxisPx: 1080,
    shadowMapSize: 1024,
    enableBloom: true,
    bloomScale: 0.65,
  },
  performance: {
    maxAxisPx: 800,
    shadowMapSize: 1024,
    enableBloom: false,
    bloomScale: 0,
  },
};

export class PostProcessPipeline {
  readonly renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private renderPass: RenderPass;
  private bloomPass: EffectPass;
  private gradePass: EffectPass;

  private bloomEffect: BloomEffect;
  private brightnessContrast: BrightnessContrastEffect;
  private hueSat: HueSaturationEffect;
  private vignette: VignetteEffect;
  private toneMapping: ToneMappingEffect;

  private quality: QualityPreset = 'sharp_2k';
  private renderWidth = 1280;
  private renderHeight = 720;
  sceneDrawCalls = 0;
  sceneTriangles = 0;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
  ) {
    this.renderer = renderer;
    // ToneMappingEffect handles ACES Filmic inside the composer so we disable renderer toneMapping
    // to prevent double tone-mapping artifacts.
    this.renderer.toneMapping = THREE.NoToneMapping;

    const supportsHalfFloat =
      this.renderer.capabilities.isWebGL2 ||
      Boolean(this.renderer.getContext().getExtension('OES_texture_half_float'));

    this.composer = new EffectComposer(this.renderer, {
      frameBufferType: supportsHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      multisampling: 0,
    });

    this.renderPass = new RenderPass(scene, camera);
    const origRender = this.renderPass.render.bind(this.renderPass);
    this.renderPass.render = (ren, inputBuffer, outputBuffer, deltaTime, stencilTest) => {
      origRender(ren, inputBuffer, outputBuffer, deltaTime, stencilTest);
      this.sceneDrawCalls = ren.info.render.calls;
      this.sceneTriangles = ren.info.render.triangles;
    };
    this.composer.addPass(this.renderPass);

    this.bloomEffect = new BloomEffect({
      mipmapBlur: true,
      luminanceThreshold: 1.02,
      luminanceSmoothing: 0.16,
      intensity: 0.58,
      radius: 0.72,
    });

    this.toneMapping = new ToneMappingEffect({
      mode: ToneMappingMode.ACES_FILMIC,
    });

    this.brightnessContrast = new BrightnessContrastEffect({
      brightness: 0.02,
      contrast: 0.12,
    });

    this.hueSat = new HueSaturationEffect({
      hue: 0.0,
      saturation: 0.14,
    });

    this.vignette = new VignetteEffect({
      eskil: false,
      offset: 0.24,
      darkness: 0.42,
    });

    this.bloomPass = new EffectPass(camera, this.bloomEffect);
    this.gradePass = new EffectPass(
      camera,
      this.toneMapping,
      this.brightnessContrast,
      this.hueSat,
      this.vignette,
    );

    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.gradePass);
  }

  setQuality(preset: QualityPreset): { width: number; height: number; shadowMapSize: number } {
    this.quality = preset;
    const spec = QUALITY_SPECS[preset];
    this.bloomPass.enabled = spec.enableBloom;
    this.resize(window.innerWidth, window.innerHeight);
    return {
      width: this.renderWidth,
      height: this.renderHeight,
      shadowMapSize: spec.shadowMapSize,
    };
  }

  resize(cssWidth: number, cssHeight: number): { width: number; height: number } {
    const spec = QUALITY_SPECS[this.quality];
    const dpr = window.devicePixelRatio || 1;
    const rawW = Math.max(320, Math.round(cssWidth * dpr));
    const rawH = Math.max(240, Math.round(cssHeight * dpr));
    const longest = Math.max(rawW, rawH);

    // Cap longer axis to target resolution preset (1440p Sharp 2K, 1080p Balanced, 800p Performance)
    const scale = longest > spec.maxAxisPx ? spec.maxAxisPx / longest : 1.0;
    const effectiveRatio = Math.max(0.5, dpr * scale);

    this.renderer.setPixelRatio(effectiveRatio);
    this.renderer.setSize(cssWidth, cssHeight, false);
    this.composer.setSize(cssWidth, cssHeight, false);

    this.renderWidth = Math.round(cssWidth * effectiveRatio);
    this.renderHeight = Math.round(cssHeight * effectiveRatio);
    return { width: this.renderWidth, height: this.renderHeight };
  }

  getResolutionLabel(): string {
    return `${this.renderWidth}×${this.renderHeight}`;
  }

  applyWeatherGrading(weather: WeatherMode): void {
    switch (weather) {
      case 'golden_hour':
        this.bloomEffect.intensity = 0.62;
        this.bloomEffect.luminancePass.enabled = true;
        this.brightnessContrast.brightness = 0.025;
        this.brightnessContrast.contrast = 0.14;
        this.hueSat.saturation = 0.18;
        this.vignette.darkness = 0.44;
        break;
      case 'windy_changeable':
        this.bloomEffect.intensity = 0.42;
        this.brightnessContrast.brightness = 0.01;
        this.brightnessContrast.contrast = 0.11;
        this.hueSat.saturation = 0.08;
        this.vignette.darkness = 0.36;
        break;
      case 'elbe_fog':
        this.bloomEffect.intensity = 0.55;
        this.brightnessContrast.brightness = 0.03;
        this.brightnessContrast.contrast = 0.04;
        this.hueSat.saturation = -0.06;
        this.vignette.darkness = 0.48;
        break;
      case 'rain_wet':
        this.bloomEffect.intensity = 0.72;
        this.brightnessContrast.brightness = -0.02;
        this.brightnessContrast.contrast = 0.15;
        this.hueSat.saturation = 0.04;
        this.vignette.darkness = 0.52;
        break;
      case 'night':
        this.bloomEffect.intensity = 0.95;
        this.brightnessContrast.brightness = -0.01;
        this.brightnessContrast.contrast = 0.18;
        this.hueSat.saturation = 0.12;
        this.vignette.darkness = 0.56;
        break;
    }
  }

  render(dt: number): void {
    this.composer.render(dt);
  }

  dispose(): void {
    this.composer.dispose();
  }
}
