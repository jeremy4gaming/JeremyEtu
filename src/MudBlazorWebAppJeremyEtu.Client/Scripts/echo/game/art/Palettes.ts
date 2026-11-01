export interface WorldPalette {
    sky: string;
    mist: string;
    dark: string;
    bark: string;
    green: string;
    leaf: string;
    light: string;
    ground: string;
    edge: string;
}

export const WORLD_PALETTES: Readonly<Record<string, WorldPalette>> = Object.freeze({
    galerie: {
        sky: '#172b2c',
        mist: '#59715b',
        dark: '#1e302b',
        bark: '#61442d',
        green: '#708c42',
        leaf: '#a7b66a',
        light: '#ffe5a0',
        ground: '#503d2b',
        edge: '#b1bc70',
    },
    jardins: {
        sky: '#174c64',
        mist: '#4da6a0',
        dark: '#133d40',
        bark: '#4c7652',
        green: '#3c7958',
        leaf: '#a7c65d',
        light: '#ffe49b',
        ground: '#245448',
        edge: '#a6ca67',
    },
    marees: {
        sky: '#28657a',
        mist: '#8db9a4',
        dark: '#254b4c',
        bark: '#865334',
        green: '#498774',
        leaf: '#c1ca82',
        light: '#ffd8a0',
        ground: '#685139',
        edge: '#bece8c',
    },
    orage: {
        sky: '#1b294b',
        mist: '#777aa0',
        dark: '#292b48',
        bark: '#536787',
        green: '#5b8f98',
        leaf: '#a3d5c3',
        light: '#ffdf9d',
        ground: '#405471',
        edge: '#bddad1',
    },
});
