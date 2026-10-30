// Hosted Auto/WASM roots are supplied by Blazor's prerendered component markers.
// Only the standalone index.html needs explicit #app and HeadOutlet roots.
export function isStandalone() {
    return document.getElementById('app') !== null;
}
