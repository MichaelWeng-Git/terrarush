The scenery uses these original **CC0** 3D models from Poly Haven:

| Browser asset | Original model | Used source |
| --- | --- | --- |
| `tree_small_02-game.glb` | [Tree Small 02](https://polyhaven.com/a/tree_small_02) | Official Blender LOD1, simplified branches/leaves/trunk |
| `pine_tree_01-game.glb` | [Pine Tree 01](https://polyhaven.com/a/pine_tree_01) | Official Blender variant B LOD2, simplified bark/twigs/trunk |
| `boulder_01-game.glb` | [Boulder 01](https://polyhaven.com/a/boulder_01) | Official glTF, welded and simplified to 1,800 triangles |
| `rock_07-game.glb` | [Rock 07](https://polyhaven.com/a/rock_07) | Official glTF, simplified to 450 triangles |
| `mountainside-game.glb` | [Mountainside](https://polyhaven.com/a/mountainside) | Official 1K glTF, welded and simplified to 1,699 triangles, 512 px embedded PBR textures |

Downloads are enumerated by `https://api.polyhaven.com/files/{asset_id}`.
The source files remain outside the application in a temporary working folder.
`tools/prepare-scenery.py` creates the geometry LODs; `tools/pack-scenery.py`
packs the original PBR textures into browser-native GLBs (512 px opaque maps,
1024 px leaf alpha maps). No Draco or other runtime decoder is required.

The latest December 11 forest layout contains 2,415 trees (1,928 mature trees and 487
saplings) across the starting woodland and the B/C/D/E/F/H/J regions, plus 150
existing rock pieces. `tools/build-environment-forest.mjs` creates this layout
from the current road meshes, terrain and jump corridors. Roads retain at least
5 m of clear shoulder outside each tree canopy or rock envelope; gate fronts and
jump/landing strips remain open. Scenery adds no collision obstacles.

Near trees preserve complete individual leaf components and the pine's original
branch geometry. Middle trees thin intact leaf components without collapsing or
distorting their UVs. Retained leaf clusters grow around their own centres, at
most 2.8 times, bounded by the original crown, to preserve canopy coverage across
LOD changes. Far trees use three transparent views rendered from the
complete original tree, including a top view for the rotatable map. The original
sRGB RGBA foliage atlas is embedded directly to prevent double color conversion.

Shared instance batches and screen-size LOD selection target a 650,000-triangle
main-pass budget (up to 660,000 during complementary LOD transitions).
At most six trees use near geometry and
at most eighteen use middle geometry; the full-map overview uses four draws and
139,080 triangles for the forest and existing rocks. The separate canyon
art layer uses 219,504 triangles and seven draws including distant
mountains, forest silhouettes and water. Only the original main rocks cast shadows;
foliage has no animation, transparency
sorting or shadow pass. Orthographic views choose LOD by projected size, never
by their fixed 1,000 m camera distance. Near grass/shrubs are two instanced batches
with hard limits of 2,400 grass clumps and 150 shrubs, queried through a spatial grid.

## Canyon environment, December 2026
- **Rock Face 02** — [Poly Haven](https://polyhaven.com/a/rock_face_02), CC0. The original 29,566-triangle scan is reduced to 1,100 triangles with original PBR UVs; local `rock_face_02-game.glb` is 244 KB. A runtime back cap closes the open scan to 1,240 triangles. Reused as 106 non-colliding, partially buried rock outcrops. It is not a road or ground collider.
- **Mountainside** — [Poly Haven](https://polyhaven.com/a/mountainside), CC0. Official file manifest: `https://api.polyhaven.com/files/mountainside`. The selected glTF contains 153,472 triangles; `tools/prepare-mountainside.py` reduces this to 1,699, then `tools/pack-scenery.py` packs 512 px PBR maps into a 271,440-byte GLB. Used alongside Rock Face 02 within the same 106 outcrop placements, not as a new collider.
- **Cliff Side** — [Poly Haven](https://polyhaven.com/a/cliff_side), CC0. Dario Barresi, James Ray Cock and Jenelle van Heerden. Local 2K WebP color/normal maps in `assets/materials/cliff-side/`, total 1.87 MB. Used on steep terrain and rock outcrops, with the color map reused for distant mineral variation.
- Distant mountain geometry, valley water and placement code are original procedural scene elements. Existing Pine Tree 01 atlas is reused for distant forest silhouettes. Fir Tree 01 and a waterfall are not installed.
- `geology/surface.f32` is an original offline-baked visual height field. It deforms the existing render vertices without additional terrain triangles. Original contact surfaces, road shoulders and flight/landing corridors are preserved.


## Starting woodland sample — December 12

- **Grass Medium 01** — https://polyhaven.com/a/grass_medium_01, CC0,
  Rico Cilliers / Rob Tuytel. Uses small_a (833 triangles) as the nearby
  detail layer and tiny_a (79 triangles) as the shared base clump.
- **Fern 02** — https://polyhaven.com/a/fern_02, CC0, Rico Cilliers / Rob
  Tuytel. Uses fern_02_a (784 triangles), placed in shaded woodland margins.
- `understory-game.glb` contains those three curved-leaf clumps and two shared
  1K cutout textures (1,740,276 bytes). `tools/pack-understory.py` packs the
  official 1K glTF and alpha images, without normal/ARM textures or decoders.
  Source manifests are https://api.polyhaven.com/files/grass_medium_01 and
  https://api.polyhaven.com/files/fern_02 .
- The new `*-far-biome.webp` atlases are rendered from the **shipping tree
  meshes**, with bark and foliage shaded separately. This replaces applying a
  single green tint over the trunk. `tools/bake-tree-cards.py` records the bake.
- Roots and deadwood are original static geometry using the existing Pine Tree
  01 bark scan. The connected sample escarpment is original terrain relief,
  using the same Cliff Side shader as the hillside it joins.
- The sample replaces blanket scatter with a few stable slope-foot deposits.
  New plants, roots, deadwood, rock relief and tree changes have no colliders.
  Ground cover uses at most five draws / 2,800 grass clumps / 150 low plants,
  sharing a cap between old and scanned cover. Nearby extra grass fades across
  23–38 m; distant blades disappear through 82–110 m, not a hard cutoff.
- Earlier triangle/count figures above describe earlier map revisions. Current
  tested budgets and screenshots are in `handoff/start-biome-2026-12-12.md`.


## Red desert environment — December 15

Replaces the woodland ground, trees, understory and loose rocks on Jumper
Airlines. Roads, barriers, gates, terrain heights and every collider are
unchanged. All sources are **CC0** from Poly Haven; file manifests are at
`https://api.polyhaven.com/files/{asset_id}`.

| Browser asset | Original | Authors | Used as |
| --- | --- | --- | --- |
| `desert/rocks-game.glb` · slab, slab_s, stone_a | [Stone 01](https://polyhaven.com/a/stone_01) | Dario Barresi, Rico Cilliers | flat broken plates, 640 / 200 / 36 triangles |
| · block, block_s, stone_c | [Namaqualand Boulder 03](https://polyhaven.com/a/namaqualand_boulder_03) | Jenelle van Heerden, Dario Barresi | angular blocks, 640 / 220 / 36 |
| · crag, crag_s, stone_b | [Namaqualand Boulder 04](https://polyhaven.com/a/namaqualand_boulder_04) | Jenelle van Heerden | upright fractured crags, 640 / 220 / 36 |
| · pile, pile_s | [Namaqualand Boulder 02](https://polyhaven.com/a/namaqualand_boulder_02) | Greg Zaal, Rico Cilliers | broken rock piles, 900 / 300 |
| · ledge, ledge_s | [Namaqualand Cliff 01](https://polyhaven.com/a/namaqualand_cliff_01) | Jenelle van Heerden, Rico Cilliers | low bedrock shelves, 900 / 300 |
| · outcrop | [Namaqualand Cliff 02](https://polyhaven.com/a/namaqualand_cliff_02) | Dario Barresi, Rico Cilliers | cliff-foot bedrock, 2,600 |
| · branch | [Dead Quiver Branch 01](https://polyhaven.com/a/dead_quiver_branch_01) | Greg Zaal, Jenelle van Heerden | dead wood, 260 |
| `desert/plants-game.glb` · lucida_a/c/e | [Searsia Lucida](https://polyhaven.com/a/searsia_lucida) | James Ray Cock, Jenelle van Heerden | green shrubs |
| · burchellii_m/s | [Searsia Burchellii](https://polyhaven.com/a/searsia_burchellii) | James Ray Cock, Jenelle van Heerden | low dark thickets |
| · rooibos_a/c | [Wild Rooibos Bush](https://polyhaven.com/a/wild_rooibos_bush) | James Ray Cock, Jenelle van Heerden | dry bushes |
| · quiver | [Quiver Tree 02](https://polyhaven.com/a/quiver_tree_02) | Dario Barresi, Rico Cilliers | landmark trees |

- `tools/prepare-desert.py` (Blender) welds and collapses the rocks, thins shrubs
  by removing whole leaves (kept leaves are enlarged, never collapsed), embeds
  512 px JPEG maps and renders `desert/plants-far.png`: front, side and top
  views of each untouched source plant. `desert/desert-assets.json` records sizes.
- The source atlases have no alpha channel; leaf cards sit on black, which is
  keyed out in the bake and in the runtime shrub material.
- `tools/build-desert.mjs` writes `src/desert-layout.js`: 125 rock groups,
  110 rim slabs, 10 outcrops, about 1,700 loose stones, 740 shrubs, 17 quiver
  trees and 45 pieces of dead wood. Every item keeps 5.5 m of clear shoulder
  beyond its own radius (shrubs 6 m, quiver trees 8 m), 14 m from gates, and
  stays out of all jump and landing corridors. The tool re-verifies this.
- Ground: see `assets/materials/desert/NOTICE.txt`. Cliff Side is reused on steep faces.
- Full-map overview: 18 scenery draws, about 416,000 triangles. Up to 80 shrubs
  nearest the camera use meshes (220,000-triangle cap); the rest are cards.
- No longer loaded: the pine/deciduous trees, understory, forest floor, roadside
  rock detail, Farm Soil and the woodland atlas. Their files and the previous
  source are kept (`Archive/woodland-environment-2026-12-15/`).
- Rocks use only fractured sources and keep hard edges (normals split at 32°, 24° for
  fragments); the grey scans are re-hued to iron-stained sandstone in the rock material.
  The layout adds 85 low bedrock shelves on open ground, and the ground shader adds
  stepped benches, hummocks and dune ridges as bump relief (shading only, no height change).
- `src/desert-relief.js` rebuilds the terrain's art meshes at 1 m (the collision grid is 2 m)
  and displaces them: cuesta scarps, hummocks, dunes, carved washes, slope gullies and cliff
  strata, up to about 1.5 m. About 1.25 million terrain triangles. Collision heights are
  untouched; `desert/relief-mask.bin` (written by `tools/build-desert.mjs`) holds the relief
  at zero within 5 m of a road, 12 m of a gate and in every jump and landing corridor.
- `src/desert-props.js` builds four procedural cacti at load, with no scanned source (two
  columnar, a barrel, a prickly pear; about 230 placed). The floor of the great pit also has
  crags, cacti and stones; it lies under a flight path, so pit-floor items are exempt from the
  flight-corridor rule only and keep the usual road and gate clearances.
- Cacti react to the car in `src/drive-scenery.js`: above about 25 km/h a hit knocks one flat
  for 14 s before it stands back up, a slower brush only rocks it, and a restart or respawn
  resets them all. This is visual only. They have no collider and never slow or deflect the car.
- Colour: `desertPaint` in `src/desert-surface.js` adds elevation-following mineral bands,
  ochre and maroon districts and dark varnish streaks; about a fifth of the shrubs are tinted
  straw, rust or sage.
- `tools/package-github-pages.mjs` now ships `assets/scenery/desert/`, the four ground layers
  and the two canyon rock models, and no longer ships the woodland trees, atlas or Farm Soil.
- 2026-12-17: greener planting. Quiver trees went from 16 to 84 (about 20 groves of three to seven
  on gentle ground, plus the gate landmarks); shrubs from about 710 to 1,230; only one plant in
  eight is tinted dry, the rest are a fuller green. Same Poly Haven sources, no new assets.
- 2026-12-17: bigger trees. Grove quiver trees are 5.3 to 8.5 m, gate landmarks 4.8 to 6.8 m, and
  the basin under the final jump holds 40 of the tallest (6.8 to 9.4 m) with scrub. Decoration only.
- 2026-12-17: 131 roadside quiver trees, singles and pairs 7 to 22 m from the tarmac (4.7 to 7.6 m
  tall), outside the standard shoulder and all gate and jump clearances. 247 quiver trees in all.
