# Crop selection and digging

Vanilla Minecraft Java 1.21.11, survival mode, production command executor.
Run `node scripts/crop-selection-live.js --live` with the local BlueMap trial
server artifacts available. The runner creates an isolated loopback world
on port 25588 (override with `CROP_TEST_PORT`). No model calls are made.

| Case | Server-confirmed observation |
| --- | --- |
| Aim and dig seedling wheat with the crosshair | Wheat removed, farmland preserved |
| Dig mature wheat by integer coordinates | Wheat removed, farmland preserved |
| Aim and right-click a ripe sweet berry bush | Bush remained at age 1 and dropped sweet berries |
| Aim and attempt coordinate digging through stone | Crosshair hit stone, dig returned `TARGET_OBSTRUCTED`; stone and bush preserved |
| Remove the wall and dig the bush | Bush removed, supporting dirt preserved |
| Dig ordinary dirt at the crosshair | Dirt removed, supporting block preserved |
| Dig ordinary stone by coordinates with and without a wall | Rejected through the wall; stone removed after clearing the wall |
| Right-click a floor button | Server reported the button powered |
| Right-click a chest | Native window opened with the expected coordinates and contents |
| Place cobblestone with ordinary right-click | Cobblestone placed on the intended support |

The selection override is scoped to wheat and sweet berry bushes. It is
not a complete vanilla outline database. The shared ray still requires
the requested block to be the first hit for coordinate digging. Successful
digging requires a server block update and does not guarantee item pickup.
