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
