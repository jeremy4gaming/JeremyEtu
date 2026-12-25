// A drawing as data. The server needs it as text, to write it in the page; the browser needs it as elements, because
// the page refuses HTML made from text (Trusted Types).
import { hundredth } from '../../shared/math.ts';

export interface Shape {
    readonly tag: string;
    readonly attributes: Readonly<Record<string, string | number>>;
    readonly children: readonly (Shape | string)[];
}

export const shape = (
    tag: string,
    attributes: Shape['attributes'] = {},
    ...children: readonly (Shape | string)[]
): Shape => ({ tag, attributes, children });

export function toMarkup(part: Shape | string): string {
    if (typeof part === 'string') return part;
    const { tag, attributes, children } = part;
    const list = Object.entries(attributes).map(([name, value]) => ` ${name}="${value}"`);
    return `<${tag}${list.join('')}>${children.map(toMarkup).join('')}</${tag}>`;
}

/** Everything inside an `svg` belongs to SVG, the rest to HTML. */
export function toElement({ tag, attributes, children }: Shape, inside = false): Element {
    const drawing = inside || tag === 'svg';
    const element = drawing ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
    element.append(...children.map((part) => (typeof part === 'string' ? part : toElement(part, drawing))));
    return element;
}

/** Two decimals: a tenth of a pixel. */
export const n = (value: number) => String(hundredth(value) || 0);
