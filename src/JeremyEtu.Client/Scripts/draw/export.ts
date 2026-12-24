// Files of the workshop: an SVG at the real size, or a PNG picture.
import { sketchFile } from './markup.ts';
import type { Sketch } from './model.ts';

const PNG_WIDTH = 2400;

function download(blob: Blob, name: string) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = name;
    link.click();
    // Safari reads the address after the click.
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

const svgBlob = (markup: string) => new Blob([markup], { type: 'image/svg+xml' });

export function saveSvg(sketch: Sketch) {
    download(svgBlob(sketchFile(sketch).markup), 'piece.svg');
}

export async function savePng(sketch: Sketch) {
    const { markup, ratio } = sketchFile(sketch);
    const canvas = document.createElement('canvas');
    // The longest side is always the same: a very tall part would exceed the limits of the canvas.
    canvas.width = Math.round(ratio >= 1 ? PNG_WIDTH : PNG_WIDTH * ratio);
    canvas.height = Math.round(ratio >= 1 ? PNG_WIDTH / ratio : PNG_WIDTH);
    const image = new Image(canvas.width, canvas.height);
    const address = URL.createObjectURL(svgBlob(markup));
    try {
        image.src = address;
        await image.decode();
        canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
    } finally {
        URL.revokeObjectURL(address);
    }
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!png) throw new Error('L’image n’a pas pu être créée.');
    download(png, 'piece.png');
}
