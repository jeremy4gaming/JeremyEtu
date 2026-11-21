# Echo v2 — Règles de rendu Three.js WebGPU (fin 2026)

Règles communes à tout le code d'Echo v2 (`src/MudBlazorWebAppJeremyEtu.Client/Scripts/echo2/`). Three.js r187,
`WebGPURenderer` (repli WebGL 2 automatique). Base : commit `03b2244`. Direction artistique : **forêt réaliste**
(matières PBR, lumière physique), lisible comme un jeu de plateforme ; tout est original.

## 1. Moteur
- Importer `three/webgpu` (jamais `three`) et `three/tsl`. Le moteur est créé une seule fois dans `View.ts`
  (`powerPreference: 'high-performance'`, pas d'anticrénelage matériel : SMAA en post-traitement). Rien n'est dessiné
  avant `renderer.init()` ; ce qui a besoin du GPU (PMREM, précompilation) attend la promesse `gpu`.
- Perte du GPU : `shared/GpuLoss.ts`. Fin de partie : tout `dispose()` (géométries, matériaux, textures, cibles).

## 2. Shaders : 100 % TSL
- **Aucun GLSL** : ni `ShaderMaterial`, ni `onBeforeCompile`, ni chaînes de shader. Matériaux `*NodeMaterial` avec
  `colorNode`, `normalNode` (espace vue : `transformNormalToView`), `roughnessNode`, `positionNode`, `emissiveNode`,
  `opacityNode`, `backdropNode` (réfraction) ; fonctions réutilisables avec `Fn`.
- Les matériaux standard (`MeshStandardMaterial`…) sont convertis automatiquement : préférer directement
  `MeshStandardNodeMaterial` / `MeshPhysicalNodeMaterial` dès qu'on ajoute un nœud.
- Réalisme : PBR (couleur, normales, rugosité), lumière d'ambiance du ciel HDR (`scene.environment`), translucidité
  des feuilles (rétroéclairage), transmission pour l'eau et les cristaux, vernis (`clearcoat`) **seulement** sur Brin et
  les objets de jeu, jamais sur la nature.
- Exemples à suivre : `WaterMaterials.ts`, `Pbr.ts`, `Grass.ts`, `Sprites.ts`, `Post.ts`.

## 3. Particules et animation secondaire
- Pas de `THREE.Points` (WebGPU les dessine à 1 pixel) : `spriteCloud()` de `Sprites.ts` (sprites instanciés), ou
  calcul GPU (`compute()`, `instancedArray()`, `storage()`) pour les grands nombres (> quelques milliers).
- Végétation : animée dans le `positionNode` (vent, passage de Brin : voir `Grass.ts`).

## 4. Boucle d'image sans allocation
- Dans tout `update()` / `draw()` appelé à chaque image : **aucun** `new Vector3()`, `new Quaternion()`, tableau ou
  fermeture créés ; réutiliser des temporaires de module. Écrire les tampons en place (`array[i] = …`, `needsUpdate`).
- Instancier (`InstancedMesh`, `Sprite.count`) ou fusionner : un appel de dessin par matière et par sorte d'objet.

## 5. Ressources
- Modèles : glTF ; Poly Haven CC0 seulement s'ils sont légers (≲ 50 000 triangles, instanciés). Chargement via le
  module commun `Assets.ts` (GLTFLoader + MeshoptDecoder + KTX2Loader, cache, libération).
- Textures : KTX2 (Basis) ; sinon JPG 1k ; `colorSpace` sRGB pour les couleurs seulement. Après l'ajout d'un modèle ou
  d'une texture : `node tools/compress_assets.mjs` (versions `*.opt.glb` / `*.ktx2` et `assets/echo2/compressed.json`,
  lus par `Assets.ts` ; l'original sert de repli).

## 6. Qualité et performances (cibles fixées par l'utilisateur le 21/11/2026)
- Priorité absolue : **le plus beau jeu possible** et un **monde riche, varié, grandiose** (effet « waouh »).
- Préréglages `low | medium | high | ultra` (`setQuality`) : tout effet coûteux y est rattaché.
  - **ultra** : aucune contrainte d'i/s ; qualité maximale (textures 4K, géométrie et ombres maximales, tous les effets).
  - **high** : ≥ 30 i/s moyens sur MacBook ; textures 4K ou 2K selon la mémoire.
  - **medium** : ≥ 60 i/s ; textures 2K.
  - **low** : ≥ 120 i/s ; textures 1K, effets coupés.
- Ressources par palier de qualité (4K / 2K / 1K, KTX2 ; géométrie en LOD générés, imposteurs au loin) chargées selon le préréglage.
- Les i/s d'un onglet en arrière-plan sont bridés : mesurer onglet visible, dans les mêmes conditions.

## 7. Jeu et collisions
- La simulation (`Sim.ts`, `World.ts`, `Collide.ts`…) reste pure (aucun Three.js), déterministe et testée sous Node.
- Tout objet solide à l'écran a une collision qui suit sa forme (boîtes alignées) ; plantes souples traversables.

## 8. Qualité du code
- Français pour les textes et commentaires ; en-tête explicatif par fichier. `npm run lint` sans avertissement
  (complexité ≤ 15, ≤ 500 lignes par fichier), `npm run typecheck`, `npm run test:echo2`, `npm run build`.
