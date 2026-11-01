import type { ThreeLib } from '../../Scripts/journey/Particles.ts';

// Mock THREE de la couche météo (WeatherFx) : compteurs de constructions et
// géométrie minimale, sans dépendance à three.js.
export function weatherThree() {
    const created = { geometries: 0, meshes: 0 };
    class Vec {
        x: number;
        y: number;
        z: number;
        constructor(x = 0, y = 0, z = 0) {
            this.x = x;
            this.y = y;
            this.z = z;
        }
        set(x: number, y: number, z: number) {
            this.x = x;
            this.y = y;
            this.z = z;
            return this;
        }
    }
    class Color {
        r: number;
        g: number;
        b: number;
        constructor() {
            this.r = this.g = this.b = 1;
        }
        copy(c: Color) {
            this.r = c.r;
            this.g = c.g;
            this.b = c.b;
            return this;
        }
        lerp(c: Color, t: number) {
            this.r += (c.r - this.r) * t;
            this.g += (c.g - this.g) * t;
            this.b += (c.b - this.b) * t;
            return this;
        }
    }
    class BufferAttribute {
        array: Float32Array;
        itemSize: number;
        count: number;
        constructor(array: Float32Array, size: number) {
            this.array = array;
            this.itemSize = size;
            this.count = array.length / size;
        }
    }
    class BufferGeometry {
        attributes: Record<string, BufferAttribute>;
        index: BufferAttribute | null;
        drawRange: { start: number; count: number };
        disposed?: boolean;
        constructor() {
            created.geometries++;
            this.attributes = {};
            this.index = null;
            this.drawRange = { start: 0, count: Infinity };
        }
        setAttribute(name: string, attribute: BufferAttribute) {
            this.attributes[name] = attribute;
        }
        setIndex(index: BufferAttribute) {
            this.index = index;
        }
        setDrawRange(start: number, count: number) {
            this.drawRange.start = start;
            this.drawRange.count = count;
        }
        dispose() {
            this.disposed = true;
        }
    }
    class MeshBasicNodeMaterial {
        constructor(p: object) {
            Object.assign(this, p);
        }
        dispose() {}
    }
    class WeatherMesh {
        geometry: BufferGeometry;
        material: MeshBasicNodeMaterial;
        position: Vec;
        visible: boolean;
        parent: unknown;
        constructor(weatherGeometry: BufferGeometry, weatherMaterial: MeshBasicNodeMaterial) {
            created.meshes++;
            this.geometry = weatherGeometry;
            this.material = weatherMaterial;
            this.position = new Vec();
            this.visible = true;
            this.parent = null;
        }
        dispatchEvent() {}
    }
    const threeMock = {
        BufferGeometry,
        BufferAttribute,
        MeshBasicNodeMaterial,
        Mesh: WeatherMesh,
        Vector2: Vec,
        Vector3: Vec,
        Color,
        DoubleSide: 2,
    } as unknown as ThreeLib;
    return { threeMock, created, Color };
}

// ---------------------------------------------------------------------------
// Horizons 3.0 V4 (VfxAgent): burst pool, Flow ribbon, direct-write rider dust
// and the pure VFX rules (tier budgets, storm depth ordering, engulf, poses).
export function v4Three() {
    const created = { geometries: 0, meshes: 0, attributes: 0, materials: 0, instanced: 0 };
    class Vec {
        x: number;
        y: number;
        z: number;
        constructor(x = 0, y = 0, z = 0) {
            this.x = x;
            this.y = y;
            this.z = z;
        }
        set(x: number, y: number, z: number) {
            this.x = x;
            this.y = y;
            this.z = z;
            return this;
        }
        setScalar(s: number) {
            return this.set(s, s, s);
        }
    }
    class Color {
        r: number;
        g: number;
        b: number;
        constructor(r = 1, g = 1, b = 1) {
            this.r = r;
            this.g = g;
            this.b = b;
        }
    }
    class BufferAttribute {
        array: Float32Array;
        itemSize: number;
        count: number;
        version: number;
        usage: number | null;
        constructor(array: Float32Array, size: number) {
            created.attributes++;
            this.array = array;
            this.itemSize = size;
            this.count = array.length / size;
            this.version = 0;
            this.usage = null;
        }
        set needsUpdate(v: boolean) {
            if (v) this.version++;
        }
        setUsage(u: number) {
            this.usage = u;
            return this;
        }
    }
    class BufferGeometry {
        attributes: Record<string, BufferAttribute>;
        index: BufferAttribute | null;
        drawRange: { start: number; count: number };
        disposed?: boolean;
        constructor() {
            created.geometries++;
            this.attributes = {};
            this.index = null;
            this.drawRange = { start: 0, count: Infinity };
        }
        setAttribute(name: string, attribute: BufferAttribute) {
            this.attributes[name] = attribute;
        }
        setIndex(index: BufferAttribute) {
            this.index = index;
        }
        setDrawRange(start: number, count: number) {
            this.drawRange.start = start;
            this.drawRange.count = count;
        }
        dispose() {
            this.disposed = true;
        }
    }
    class PlaneGeometry extends BufferGeometry {}
    class MeshBasicNodeMaterial {
        disposed?: boolean;
        constructor(p: object) {
            created.materials++;
            Object.assign(this, p);
        }
        dispose() {
            this.disposed = true;
        }
    }
    class V4Mesh {
        geometry: BufferGeometry;
        material: MeshBasicNodeMaterial;
        position: Vec;
        visible: boolean;
        parent: unknown;
        events: number;
        constructor(meshGeometry: BufferGeometry, meshMaterial: MeshBasicNodeMaterial) {
            created.meshes++;
            this.geometry = meshGeometry;
            this.material = meshMaterial;
            this.position = new Vec();
            this.visible = true;
            this.parent = null;
            this.events = 0;
        }
        dispatchEvent() {
            this.events++;
        }
    }
    class V4Instanced extends V4Mesh {
        count: number;
        instanceMatrix: BufferAttribute;
        constructor(meshGeometry: BufferGeometry, meshMaterial: MeshBasicNodeMaterial, count: number) {
            super(meshGeometry, meshMaterial);
            created.instanced++;
            this.count = count;
            this.instanceMatrix = new BufferAttribute(new Float32Array(count * 16), 16);
        }
    }
    return {
        created,
        THREE: {
            BufferGeometry,
            BufferAttribute,
            PlaneGeometry,
            MeshBasicNodeMaterial,
            Mesh: V4Mesh,
            InstancedMesh: V4Instanced,
            Color,
            Vector3: Vec,
            DoubleSide: 2,
            AdditiveBlending: 2,
            DynamicDrawUsage: 35048,
        } as unknown as ThreeLib,
    };
}
