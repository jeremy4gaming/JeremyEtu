document.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const button = target?.closest(".app-menu-button");
    const overlay = target?.closest<HTMLElement>(".mud-drawer-overlay");
    if (!button && !overlay) return;

    const drawer = document.querySelector(".app-drawer");
    if (!drawer) return;

    const isOpening = Boolean(button) && drawer.classList.contains("mud-drawer--closed");
    drawer.classList.toggle("mud-drawer--open", isOpening);
    drawer.classList.toggle("mud-drawer--closed", !isOpening);
    drawer.classList.remove("mud-drawer--initial");

    const layout = drawer.closest(".mud-layout");
    if (window.matchMedia("(min-width: 960px)").matches) {
        layout?.classList.toggle("mud-drawer-open-responsive-md-left", isOpening);
    }

    document.querySelector(".app-menu-button")?.setAttribute("aria-expanded", String(isOpening));
    if (overlay && !isOpening) overlay.hidden = true;
}, { capture: true });
