# Frozen Vanilla Block Outlines

SteveX ships one outline table per supported game version:

| Version | File | State IDs | Exported (known-empty) | Unknown | SHA-256 |
| --- | --- | --- | --- | --- | --- |
| 1.21.11 | [block-outlines-1.21.11.json](../src/data/block-outlines-1.21.11.json) | 29,671 | 29,375 (104) | 296 | `75ed3bbb166955751468165d24d769e7c272876363a19b63dde0454442c8e3df` |
| 1.21.1 (MineCollab) | [block-outlines-1.21.1.json](../src/data/block-outlines-1.21.1.json) | 26,684 | 26,392 (99) | 292 | `14e0d0ad65fb4f569645a3945f956dec47cada1340adb41985cf858ec1a5dbab` |
| 1.19.4 (PillagerBench) | [block-outlines-1.19.4.json](../src/data/block-outlines-1.19.4.json) | 23,725 | 23,435 (93) | 290 | `e0cf6df8e9068cfd6583541f39210202eb4d43a5deb5103ec6be166daab27250` |

No Java, Fabric server, decompiled source directory, or export step is needed
to build, test, or run SteveX with the frozen data.

## Data and fallback

- Source: the original Java runtime's `BlockState.getShape().toAabbs()`, not
  collision geometry. Repeated shapes share one box list.
- A state index of `-1` means unsupported. The exporter skips states with
  position offsets and rejects queries that call the world or entity context.
  This is conservative, not proof that all exported shapes are context-free.
- The runtime picks the table whose file name and `minecraftVersion` equal
  the bot's exact game version (`bot.version`), then checks the
  state-to-block range. Versions without a table, and unsupported states,
  retain the existing collision or legacy shape fallback; known-empty
  outlines do not fall back. Adding a version only needs a new
  `src/data/block-outlines-<version>.json`.
- `look`, aiming for `dig`, and aimed right-click share the outlines. Movement
  still uses collision geometry. This table does not implement vanilla entity
  arbitration, fluid picking, or the interaction-shape face override.

## Regeneration (explicit only)

Normal build tasks do not depend on an exporter. Every version uses the same
exporter source,
`vendor/stevex-test-template-1.21.11/src/outlineExport/java/com/example/tools/ExportBlockOutlines.java`.
Check the digest and run `npm test` from the repository root before updating
an artifact. The tests validate all state ranges of every shipped table
against `minecraft-data`, plus representative shapes and the empty/unknown
distinction.

**1.21.11**: an opt-in Gradle task in the existing Fabric workspace. It
bootstraps the version-pinned Minecraft dependency with official mappings,
without a client, server world, or copied Java sources:

```powershell
cd vendor/stevex-test-template-1.21.11
.\gradlew.bat exportBlockOutlines
```

**Other obfuscated versions (1.21.1, 1.19.4)**: the offline workspace in
`tools/block-outline-exporter` downloads nothing from Mojang. It needs:

- the official bundler `server.jar` of that version, which holds the server
  classes and all of its libraries;
- Mojang's server mappings for that version, saved as
  `tools/block-outline-exporter/mappings/<version>_server_mappings.txt`.
  The mappings may not be redistributed, so the folder is git-ignored.

It remaps the server jar to Mojang names with tiny-remapper (from the Fabric
Maven), compiles the shared exporter against it and runs it. `gradlew.bat`
fails when the path contains `(`; use the `sh` wrapper from Git Bash:

```sh
cd vendor/stevex-test-template-1.21.11
sh ./gradlew -p ../../tools/block-outline-exporter exportBlockOutlines -Pminecraft_version=1.21.1
sh ./gradlew -p ../../tools/block-outline-exporter exportBlockOutlines -Pminecraft_version=1.19.4 -Pserver_jar=<1.19.4 server.jar>
```

`-Pserver_jar` defaults to `benchmarks/minecollab/server/server.jar` for
1.21.1 only. `-Pmappings` overrides the mappings path.

## Live smoke

`node scripts/crop-selection-live.js --live` covers wheat, carrots, potatoes,
sugar cane, brown mushroom, berry harvest and digging, wall rejection,
ordinary digging, button, chest and placement. It verifies game-side effects,
not exact ray and face parity with a vanilla client. Without settings it uses
the 1.21.11 BlueMap trial server; other versions take their server jar:

```sh
CROP_TEST_VERSION=1.21.1 CROP_TEST_SERVER_JAR=<1.21.1 server.jar> node scripts/crop-selection-live.js --live
```

All 15 checks passed on vanilla 1.21.11, 1.21.1 and 1.19.4 (2026-12-03).
