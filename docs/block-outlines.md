# Frozen Vanilla Block Outlines

SteveX ships [block-outlines-1.21.11.json](../src/data/block-outlines-1.21.11.json).
No Java, Fabric server, decompiled source directory, or export step is needed
to build, test, or run SteveX with the frozen data.

## Data and fallback

- Version: Java Edition **1.21.11**. Source: the original Java runtime's
  `BlockState.getShape().toAabbs()`, not collision geometry.
- 29,671 state IDs; 29,375 exported, including 104 known-empty outlines;
  296 unknown. Repeated shapes share one box list.
- SHA-256: `75ed3bbb166955751468165d24d769e7c272876363a19b63dde0454442c8e3df`.
- A state index of `-1` means unsupported. The exporter skips states with
  position offsets and rejects queries that call the world or entity context.
  This is conservative, not proof that all exported shapes are context-free.
- The runtime checks the exact game version and state-to-block range.
  Unsupported data retains the existing collision or legacy shape fallback;
  known-empty outlines do not fall back.
- `look`, aiming for `dig`, and aimed right-click share the outlines. Movement
  still uses collision geometry. This table does not implement vanilla entity
  arbitration, fluid picking, or the interaction-shape face override.
- 1.19.4 and other versions continue to use the existing code.

## Regeneration (explicit only)

The exporter is an opt-in Gradle task in the existing 1.21.11 Fabric
workspace. It bootstraps the version-pinned Minecraft dependency with
official mappings, without a client, server world, or copied Java sources.
Run from the repository root when maintaining the data:

```powershell
cd vendor/stevex-test-template-1.21.11
.\gradlew.bat exportBlockOutlines
```

Normal build tasks do not depend on the exporter. Check the digest and run
`npm test` from the repository root before updating the artifact. The tests
validate all state ranges against `minecraft-data`, plus representative
shapes and the empty/unknown distinction.

## Live smoke

`node scripts/crop-selection-live.js --live` passed on vanilla 1.21.11:
wheat, carrots, berry harvest and digging, wall rejection, ordinary digging,
button, chest and placement. This verifies game-side effects, not exact
ray and face parity with a vanilla client.
