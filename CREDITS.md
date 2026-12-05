# Credits

## Pyro character model
`public/models/pyro.glb` is built from the character GLB provided by the project owner
(`tools/characters/src/fire_original.glb`). Changes: the fire aura mesh and emissive map were removed,
the outfit was slimmed, the model was converted to Y-up meters, and it was auto-rigged with a 22-bone
skeleton and skin weights (`tools/characters/rig_pyro.py`).

Check that the original model's license allows your use before you publish the game commercially.

## Meteora character model
`public/models/meteora.glb` is built from a GLB provided by the project owner (`tools/characters/src/meteora_original.glb`,
a fan model of Megumin from *KonoSuba*). Changes: the model was baked to Y-up meters, auto-rigged (22 bones plus staff
and cape bones), the staff was shortened by 25% and the windblown cape folded in. The character is someone else's
intellectual property and the model's license is unknown, so don't use it commercially without permission.

## Motion capture
The running stride and the jumps (`src/character/mocap/*.json`) are derived from the CMU Graphics Lab
Motion Capture Database: trials 09_02 (run), 49_05 (run and leap) and 16_03 (high jump).
The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding
from NSF EIA-0196217. `tools/anim/cmu_mocap.py` retargets the captures onto the game rig; only the derived
joint rotations ship with the game (the raw ASF/AMC files are not redistributed).

## Everything else
The terrain, vegetation, ruins, sky, water, VFX, the other animations and all audio are generated
procedurally in code.

## Shoto model
`public/models/shoto.glb` is auto-rigged by `tools/characters/rig_shoto.py` from a user-supplied model
(`tools/characters/src/shoto_original.glb`) that appears to be a fan-made model of an existing anime
character. As with Meteora: fine for a private/hobby build, but replace it with an original or properly
licensed model before any public or commercial release.

## Meteora model (v2)
`public/models/meteora.glb` is now rigged by `tools/characters/rig_megumin.py` from a user-supplied model
(`tools/characters/src/megumin_original.glb`) that appears to be a fan-made model of an existing anime
character. Fine for a private/hobby build; replace it with an original or properly licensed model before
any public or commercial release.
