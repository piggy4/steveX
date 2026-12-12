# Supply behavior prototype

Baseline: `cdd35da8`. The prototype uses the existing SteveX command
executor and does not change the Brain loop, tool catalog, or API.

The seed behavior stores an item, dimension, storage position, marker type,
and version. The executor checks the dimension and observes the marker,
aims, opens the chest, verifies the window source, and withdraws an exact
quantity. If the remembered position is absent or no longer beside the
marker, it queries local chest candidates and asks DeepSeek to select one
by index. The executor rejects a candidate that fails the marker rule
before opening it. Only the source position may change; the new version
is persisted only after a confirmed move and fixture verification.

Every command yields a before and after event. The revision yields a
candidate list, a proposed patch, and an accepted patch. Advancing the
iterator starts the next operation; pausing does not freeze Minecraft.
The Web debug page is not wired to this prototype yet.

## Files and offline test

- [Supply iterator](../scripts/supply-behavior/supply_behavior.js): executes the behavior and emits step events.
- [Offline tests](../scripts/supply-behavior/supply_behavior.test.js): run `node --test scripts/supply-behavior/supply_behavior.test.js` from the repository root; no game server or API key is required.
- [Live runner](../scripts/supply-behavior/supply-behavior-live.js): optional verification against Minecraft and DeepSeek.

## Live validation

With the Java 1.21.11 test-server artifacts used by BlueMap and a locally
loaded `DEEPSEEK_API_KEY`, run:

```powershell
node scripts/supply-behavior/supply-behavior-live.js --live
# Interactive: append --step to pause at each event.
```

The runner starts a disposable loopback world on port 25587 and records
the behavior version, events and server output under ignored `runs/supply-live-*`.
It does not pass the model key to the game server.

Previously recorded live results (not repeated by the offline test):

| Scenario | API calls | DeepSeek calls | Version | Verified result |
| --- | ---: | ---: | ---: | --- |
| Execute seeded source | 6 | 0 | 1 | Chest 3, player 2 |
| Reload and reuse | 6 | 0 | 1 | Chest 3, player 2 |
| Relocate with a stocked decoy | 8 | 1 | 2 | Target chest 3, player 2, decoy 5 |
| Reload v2 in a new Agent connection | 6 | 0 | 2 | Target chest 3, player 2, decoy 5 |

This is a live smoke test of local revision and deterministic reuse, not
evidence of autonomous skill discovery or improved model accuracy. Both
candidates had five sticks; only the intended chest was adjacent to the
unique gold block. The same explicit rule can also be evaluated without an
LLM. The seed structure is authored, and the target is reachable without
navigation. The final run creates a new Agent instance, connection, and
session in the same Node process and reloads the version from disk.
Separate-process reuse, navigation, Web debugging, and cross-agent
inheritance remain open.
