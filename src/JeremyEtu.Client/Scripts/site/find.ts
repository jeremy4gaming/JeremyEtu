/** An element that the server writes in the page. Without it, the script and the page no longer go together. */
export function find<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
    const found = root.querySelector<T>(selector);
    if (!found) throw new Error(`Missing from the page: ${selector}`);
    return found;
}
