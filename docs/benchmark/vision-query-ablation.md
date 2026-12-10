# Vision query ablation

`vision-assisted` hides world-search findblock, nearby and findplayer.
`findblock tags [filter]` is available in both groups and only lists tag names.
Both groups use `look angle` or `look block <blockName|#tag> [radius]` (one aim,
default radius 6, allowed 1..16). The vision group checks the selection shape
against the current view and first ray hit before turning. Only the text group
retains `look block <x> <y> <z>`; neither group has `look at`.
Use dig or right click on the crosshair in the vision group.
Goto remains coordinate navigation; known waypoints are not a whitelist.

Attack and interactentity accept names or the literal crosshair, not numeric
entity IDs. Named interactions, collect, follow, and assisted drop gate
target selection on the initial field of view and block line of sight.
Follow continues tracking the selected player out of sight while loaded.
Collect does not search for a replacement target. Manual calls keep the
unrestricted command set.

The visibility check uses a 70-degree vertical field of view at 16:9 and a
block ray to the target aim point. It estimates visibility, not pixel
recognition or visibility of every part of an entity. Validate the renderer
camera and aspect ratio in live trials before interpreting results.

The prompt keeps its existing section order and timeline. The current
command catalog takes precedence over old examples and observations.

MineCollab stores new experiments under `runs/benchmark/minecollab`.
Existing manifests under `runs/benchmark/experiments` are opened in place,
including their queues and trials. A name present in both directories must be
resolved explicitly before using that experiment.

Capture cadence is separate from command permissions. Set
`brain.captureMode` to `per-decision` for one fresh first-person frame per
planner request, or leave it at the default `on-demand`. For a MineCollab
vision experiment, set `stevex.captureMode` before creating the experiment;
the manifest freezes the setting. A failed capture does not send a model
request or reuse an old frame. `planner_capture` records renderer queue,
capture and total time; match its request ID to `llm_output` for model time.

With a compatible Fabric renderer, planner images default to RGB-only in
both capture modes. The PNG is passed in memory without depth readback or
capture-driven memory reconstruction. Web and explicit full observations
still collect and save depth and RGB. Set `brain.rgbOnly: false` on the
agent to use full observations for planner images in experiments that
require the old acquisition protocol.
