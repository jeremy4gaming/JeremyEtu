export function hash(index: number, salt: number = 0) {
    let value = (Math.imul(index | 0, 0x9e3779b1) ^ Math.imul(salt | 0, 0x85ebca6b)) >>> 0;
    value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
    value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
    return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
}

// FNV-1a of a string: fixed seeds (Voyage chapters) from their ids.
export function seedFromString(text: unknown) {
    let value = 2166136261;
    const source = typeof text === 'string' ? text : '';
    for (let index = 0; index < source.length; index++) value = Math.imul(value ^ source.charCodeAt(index), 16777619);
    return value >>> 0;
}
