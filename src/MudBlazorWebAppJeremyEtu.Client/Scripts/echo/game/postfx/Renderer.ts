import * as THREE from 'three/webgpu';

export interface ConfigurableRenderer {
    outputColorSpace: string;
    toneMapping: THREE.ToneMapping;
    toneMappingExposure: number;
    shadowMap: { enabled: boolean; type: THREE.ShadowMapType };
    setPixelRatio(value: number): void;
}

export function configureRenderer<T extends ConfigurableRenderer>(renderer: T): T {
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Neutral keeps the painted pictures' colours (they are already display-referred) while still rolling highlights off.
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    // three r186 removed PCFSoftShadowMap (it warns and falls back); PCFShadowMap + light.shadow.radius is the soft one.
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, 1.5));
    return renderer;
}
