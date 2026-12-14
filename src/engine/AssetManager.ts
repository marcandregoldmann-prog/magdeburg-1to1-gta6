import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { ASSET_MANIFEST, type TextureSetManifest } from '../config/assets';

export interface LoadedPbrTextures {
  map: THREE.Texture | null;
  normalMap: THREE.Texture | null;
  roughnessMap: THREE.Texture | null;
}

export class AssetManager {
  readonly gltfLoader: GLTFLoader;
  readonly dracoLoader: DRACOLoader;
  readonly ktx2Loader: KTX2Loader;
  readonly hdrLoader: HDRLoader;
  readonly textureLoader: THREE.TextureLoader;

  private maxAnisotropy = 4;
  private textureCache = new Map<string, Promise<LoadedPbrTextures>>();
  private hdriCache = new Map<string, Promise<THREE.DataTexture | null>>();

  constructor(renderer: THREE.WebGLRenderer) {
    this.maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    this.dracoLoader = new DRACOLoader();
    this.dracoLoader.setDecoderPath(ASSET_MANIFEST.decoders.draco);

    this.ktx2Loader = new KTX2Loader();
    this.ktx2Loader.setTranscoderPath(ASSET_MANIFEST.decoders.basis);
    this.ktx2Loader.detectSupport(renderer);

    this.gltfLoader = new GLTFLoader();
    this.gltfLoader.setDRACOLoader(this.dracoLoader);
    this.gltfLoader.setKTX2Loader(this.ktx2Loader);

    this.hdrLoader = new HDRLoader();
    this.textureLoader = new THREE.TextureLoader();
  }

  private configureTexture(tex: THREE.Texture, isColor: boolean, repeatX = 1, repeatY = 1): THREE.Texture {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = this.maxAnisotropy;
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  private async loadSingleTex(url: string, isColor: boolean, repeatX = 1, repeatY = 1): Promise<THREE.Texture | null> {
    try {
      const tex = await this.textureLoader.loadAsync(url);
      return this.configureTexture(tex, isColor, repeatX, repeatY);
    } catch {
      return null;
    }
  }

  loadPbrSet(
    key: keyof typeof ASSET_MANIFEST.textures,
    repeatX = 1,
    repeatY = 1,
  ): Promise<LoadedPbrTextures> {
    const cacheKey = `${key}:${repeatX}:${repeatY}`;
    const existing = this.textureCache.get(cacheKey);
    if (existing) return existing;

    const manifest: TextureSetManifest = ASSET_MANIFEST.textures[key];
    const promise = (async () => {
      const [map, normalMap, roughnessMap] = await Promise.all([
        this.loadSingleTex(manifest.map, true, repeatX, repeatY),
        this.loadSingleTex(manifest.normalMap, false, repeatX, repeatY),
        this.loadSingleTex(manifest.roughnessMap, false, repeatX, repeatY),
      ]);
      return { map, normalMap, roughnessMap };
    })();

    this.textureCache.set(cacheKey, promise);
    return promise;
  }

  loadHdri(url: string): Promise<THREE.DataTexture | null> {
    const existing = this.hdriCache.get(url);
    if (existing) return existing;

    const promise = (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const buf = await res.arrayBuffer();
        const parsed = this.hdrLoader.parse(buf);
        const tex = new THREE.DataTexture(
          parsed.data,
          parsed.width,
          parsed.height,
          THREE.RGBAFormat,
          parsed.type,
        );
        tex.mapping = THREE.EquirectangularReflectionMapping;
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.needsUpdate = true;
        return tex;
      } catch {
        return null;
      }
    })();

    this.hdriCache.set(url, promise);
    return promise;
  }

  async loadOptionalGlb(url: string): Promise<GLTF | null> {
    try {
      const head = await fetch(url, { method: 'HEAD' });
      if (!head.ok) return null;
      return await this.gltfLoader.loadAsync(url);
    } catch {
      return null;
    }
  }

  dispose(): void {
    this.dracoLoader.dispose();
    this.ktx2Loader.dispose();
  }
}
