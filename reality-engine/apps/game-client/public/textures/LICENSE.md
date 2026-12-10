# Textures

All photo textures in this folder are from [Poly Haven](https://polyhaven.com) and are
licensed **CC0** (public domain, https://polyhaven.com/license). They were downloaded
and prepared by `tools/textures/fetch_textures.py` (1k maps, MD5-checked; tintable
albedos partly desaturated and normalized, see the script).

| Folder | Poly Haven asset |
|---|---|
| `plaster` | plastered_wall_02 |
| `roof` | roof_tiles |
| `wood` | old_planks_02 |
| `stone` | stone_wall |
| `bark-conifer` | pine_bark |
| `bark-broadleaf` | bark_brown_02 |
| `rock` | rock_boulder_dry |
| `ground` | forest_ground_04 |

Maps per folder: `albedo.jpg` (sRGB), `normal.jpg` (OpenGL convention), `arm.jpg`
(red = ambient occlusion, green = roughness, blue = metalness).

The tree foliage is not a photo texture: it is drawn at startup from a fixed seed
(`apps/game-client/src/scene/foliageTexture.ts`).
