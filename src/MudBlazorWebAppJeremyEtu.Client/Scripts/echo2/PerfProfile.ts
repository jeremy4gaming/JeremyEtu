// Profil de performances : un seul endroit pour les budgets par appareil (netteté maximale, effets coupés), lu par le
// moteur (View.ts) et la chaîne d'image (Post.ts). Méthode reprise du profil central de la démo « threejs-conference »
// d'Anderson Mancini (MIT, voir docs/echo/credits.md) : décider une fois au démarrage selon l'appareil, puis chaque
// effet coûteux consulte le profil au lieu de deviner.
//
// Règles :
//   - téléphones et tablettes : pas de reflet d'objectif, pas de profondeur de champ, pas d'occlusion ambiante ;
//     netteté plafonnée à 1,5 (1,25 sur iPhone et iPad, dont les écrans sont très denses) ;
//   - Safari (macOS compris) : pas de profondeur de champ (flou séparable trop lent et passes supplémentaires qui
//     figent Safari WebGPU), netteté plafonnée à 1,5, pas de netteté adaptative (redimensionner pendant une
//     compilation fige Safari) ;
//   - ordinateurs : tout est permis ; la netteté adaptative baisse la finesse si les i/s s'effondrent.

/** Ce qu'il faut savoir de l'appareil (tiré de `navigator`, ou donné par les essais). */
export interface DeviceInfo {
    userAgent: string;
    /** Points de contact tactiles (iPad se présente comme un Mac : c'est ce qui le trahit). */
    maxTouchPoints: number;
}

export interface PerfProfile {
    mobile: boolean;
    appleMobile: boolean;
    safari: boolean;
    /** Netteté (rapport de pixels) au plus, quel que soit le préréglage. */
    maxPixelRatio: number;
    /** La netteté peut descendre seule si les i/s s'effondrent. */
    adaptive: boolean;
    lensFlare: boolean;
    depthOfField: boolean;
    ambientOcclusion: boolean;
}

export function isSafari(d: DeviceInfo): boolean {
    return /safari/i.test(d.userAgent) && !/chrome|chromium|crios|fxios|edg|android/i.test(d.userAgent);
}

export function isAppleMobile(d: DeviceInfo): boolean {
    return /iphone|ipad|ipod/i.test(d.userAgent) || (/macintosh/i.test(d.userAgent) && d.maxTouchPoints > 1);
}

export function isMobile(d: DeviceInfo): boolean {
    return isAppleMobile(d) || /android|mobile/i.test(d.userAgent);
}

/** Budgets d'un appareil. */
export function profileFor(d: DeviceInfo): PerfProfile {
    const mobile = isMobile(d);
    const appleMobile = isAppleMobile(d);
    const safari = isSafari(d);
    let maxPixelRatio = 3;
    if (safari || mobile) maxPixelRatio = 1.5;
    if (appleMobile) maxPixelRatio = 1.25;
    return {
        mobile,
        appleMobile,
        safari,
        maxPixelRatio,
        adaptive: !safari && !appleMobile,
        lensFlare: !mobile,
        depthOfField: !mobile && !safari,
        ambientOcclusion: !mobile,
    };
}

const nav = globalThis.navigator as Partial<Navigator> | undefined;

/** Le profil de cet appareil (décidé une fois au chargement). */
export const performanceProfile: PerfProfile = profileFor({
    userAgent: nav?.userAgent ?? '',
    maxTouchPoints: nav?.maxTouchPoints ?? 0,
});
