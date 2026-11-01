import * as THREE from 'three';

export const _m4 = new THREE.Matrix4();
export const _q = new THREE.Quaternion();
export const _e = new THREE.Euler();
export const _s = new THREE.Vector3();
export const _p = new THREE.Vector3();
export const place = (
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
    sx = 1,
    sy = sx,
    sz = sx
): THREE.Matrix4 => _m4.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
export const _geoCache: Map<string, THREE.BufferGeometry> = new Map();
export const sharedGeo = (key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry => {
    let geometry = _geoCache.get(key);
    if (!geometry) {
        geometry = make();
        _geoCache.set(key, geometry);
    }
    return geometry;
};
