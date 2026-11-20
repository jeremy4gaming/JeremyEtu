// Ciel et profondeur atmosphérique du Bois des Sources (guide de style : teinte dominante vert-jade brumeux, brume
// colorée entre les plans) : un dôme en dégradé (zénith bleu-vert, horizon jade pâle, halo chaud autour du soleil),
// de grands nuages doux qui dérivent, deux rangées de collines lointaines noyées dans la brume.

import * as THREE from 'three';

export const SKY = {
    zenith: new THREE.Color('#3f93c9'),
    horizon: new THREE.Color('#bfe2d4'),
    glow: new THREE.Color('#fff1c9'),
    fog: new THREE.Color('#a3d0c0'),
};

/** Direction du soleil (vers lui) : haut, de face et un peu de côté par rapport au parcours (qui avance vers +x). */
export const SUN_DIRECTION = new THREE.Vector3(0.55, 0.62, -0.56).normalize();

function softTexture(size = 128): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    // Un nuage : plusieurs disques flous qui se chevauchent.
    for (let i = 0; i < 9; i += 1) {
        const x = size * (0.25 + Math.random() * 0.5);
        const y = size * (0.4 + Math.random() * 0.25);
        const r = size * (0.14 + Math.random() * 0.16);
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, 'rgba(255,255,255,0.85)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, size, size);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
}

/** Le dôme du ciel : dégradé zénith → horizon, halo chaud et disque du soleil. */
function domeMaterial(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
            zenith: { value: SKY.zenith },
            horizon: { value: SKY.horizon },
            glow: { value: SKY.glow },
            sun: { value: SUN_DIRECTION },
        },
        vertexShader: `
                varying vec3 vDir;
                void main() {
                    vDir = normalize(position);
                    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                    gl_Position = p.xyww;
                }`,
        fragmentShader: `
                uniform vec3 zenith; uniform vec3 horizon; uniform vec3 glow; uniform vec3 sun;
                varying vec3 vDir;
                void main() {
                    float h = clamp(vDir.y, -0.2, 1.0);
                    vec3 c = mix(horizon, zenith, pow(max(h, 0.0), 0.55));
                    float s = max(dot(normalize(vDir), sun), 0.0);
                    c += glow * (pow(s, 6.0) * 0.35 + pow(s, 400.0) * 1.6);
                    c = mix(c, horizon * 0.92, smoothstep(0.0, -0.2, vDir.y));
                    gl_FragColor = vec4(c, 1.0);
                }`,
    });
}

/**
 * Éclairage d'ambiance tiré du ciel (IBL) : le dôme rendu dans une carte d'environnement préfiltrée. Les matières
 * prennent la couleur du ciel par le haut et la lumière se reflète doucement (eau, roches, feuilles).
 */
export function skyEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const scene = new THREE.Scene();
    const dome = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), domeMaterial());
    scene.add(dome);
    // Un sol vert sombre sous l'horizon : la lumière renvoyée par la forêt.
    const ground = new THREE.Mesh(
        new THREE.CircleGeometry(100, 32),
        new THREE.MeshBasicMaterial({ color: '#3f5a34', side: THREE.DoubleSide })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -2;
    scene.add(ground);
    const texture = pmrem.fromScene(scene, 0.02, 0.1, 300).texture;
    dome.geometry.dispose();
    (dome.material as THREE.Material).dispose();
    ground.geometry.dispose();
    (ground.material as THREE.Material).dispose();
    pmrem.dispose();
    return texture;
}

export interface Sky {
    update(time: number, eye: THREE.Vector3): void;
    dispose(): void;
}

export function createSky(scene: THREE.Scene, centre: THREE.Vector3): Sky {
    scene.background = SKY.horizon.clone();
    scene.fog = new THREE.Fog(SKY.fog, 55, 280);
    const group = new THREE.Group();

    const dome = new THREE.Mesh(new THREE.SphereGeometry(360, 48, 24), domeMaterial());
    dome.renderOrder = -10;
    dome.frustumCulled = false;
    group.add(dome);

    // Nuages : de grands sprites doux, haut dans le ciel, qui dérivent lentement.
    const cloudTextures = [softTexture(), softTexture(), softTexture()];
    const clouds: THREE.Sprite[] = [];
    for (let i = 0; i < 16; i += 1) {
        const material = new THREE.SpriteMaterial({
            map: cloudTextures[i % 3]!,
            transparent: true,
            depthWrite: false,
            fog: false,
            opacity: 0.75,
        });
        const sprite = new THREE.Sprite(material);
        const a = (i / 16) * Math.PI * 2 + Math.random() * 0.3;
        const r = 170 + Math.random() * 90;
        sprite.position.set(Math.cos(a) * r, 55 + Math.random() * 60, Math.sin(a) * r);
        const s = 70 + Math.random() * 70;
        sprite.scale.set(s, s * 0.45, 1);
        clouds.push(sprite);
        group.add(sprite);
    }

    // Collines lointaines : deux anneaux de croupes, la plus éloignée plus pâle (brume).
    const hills = (radius: number, height: number, color: string, count: number) => {
        const geometry = new THREE.BufferGeometry();
        const positions: number[] = [];
        for (let i = 0; i < count; i += 1) {
            const a0 = (i / count) * Math.PI * 2;
            const a1 = ((i + 1) / count) * Math.PI * 2;
            const h0 = height * (0.55 + 0.45 * Math.sin(i * 1.7) * Math.sin(i * 0.43 + 1));
            const h1 = height * (0.55 + 0.45 * Math.sin((i + 1) * 1.7) * Math.sin((i + 1) * 0.43 + 1));
            const p = (a: number, y: number) => [Math.cos(a) * radius, y, Math.sin(a) * radius];
            positions.push(...p(a0, -10), ...p(a1, -10), ...p(a1, h1), ...p(a0, -10), ...p(a1, h1), ...p(a0, h0));
        }
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geometry.computeVertexNormals();
        const mesh = new THREE.Mesh(
            geometry,
            new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, fog: false, depthWrite: false })
        );
        mesh.renderOrder = -9;
        return mesh;
    };
    group.add(hills(300, 46, '#a6cbbf', 48), hills(250, 30, '#8db9a8', 64));
    group.position.copy(centre);
    scene.add(group);

    return {
        update(time, eye) {
            // Le dôme et les collines suivent la caméra (horizon à l'infini) ; les nuages dérivent.
            group.position.set(eye.x, 0, eye.z);
            clouds.forEach((c, i) => {
                const a = time * 0.004 + (i / 16) * Math.PI * 2;
                const r = Math.hypot(c.position.x, c.position.z);
                c.position.x = Math.cos(a) * r;
                c.position.z = Math.sin(a) * r;
            });
        },
        dispose() {
            scene.remove(group);
            group.traverse((o) => {
                if (o instanceof THREE.Mesh || o instanceof THREE.Sprite) {
                    o.geometry.dispose();
                    (o.material as THREE.Material).dispose();
                }
            });
            cloudTextures.forEach((t) => t.dispose());
        },
    };
}
