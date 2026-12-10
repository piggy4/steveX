# PillagerBench #6: visual planner and delivery checks

New SteveX arm-B #6 runs default to a task-level delivery strategy: prefer
named assisted throws, reposition when too close, and consider recovering
observed undelivered food. This does not change the system prompt or judge.
Keep historical original-prompt scores separate from this variant.

These are individual Dash and Dine trials on a Minecraft Java 1.21.11 map copy,
not a benchmark average or a reproduction of the paper's full protocol. Two
DeepSeek agents start at red spawn with the same frozen pre-game tactics;
blue is passive. The original judge scores the 120-second round. Each agent
gets its opening Fabric screenshot once; subsequent screenshots require observe.

| Trial | Red:blue | Observation |
| --- | --- | --- |
| Single-use screenshots | 49:0 | Two image-bearing requests out of 230. |
| Stable catalog and goal prefix | 39:0 | Input-token cache hit rate 68.6% versus 50.7% in the previous trial. |
| Specific assisted-drop rejection feedback | 80:0 | Judge awarded 29 for melon, 20 for carrots and 31 for berries. Raze approached after an out-of-range rejection, moved again after a too-close rejection and threw 13 berries. |

The 80-point trial had a planner shutdown message at the time boundary;
the judge reported no errors and the boundary scoreboard confirmed 80:0.
Different scores in single runs do not establish a causal improvement.

## Fixed-command verification

On this map a permissive experimental trajectory policy allowed overlapping
pickup ranges: at 0.14 and 0.18 blocks the sender reclaimed 5 of 6 throws;
at the 3.54-block control the recipient picked up 3 of 3. The permissive
policy was reverted. Under the retained policy, one bread throw at 15.52
blocks, at 0.18 blocks, and behind a wall at 3.54 blocks produced distinct
rejections with no inventory loss, spawned item or pickup. With the wall
absent at the same control position the recipient picked up the bread (+11).

## Offline sampled replay

MiniCPM-V F16, 16x visual compression, Vulkan, greedy decoding, one slot:
each request used the teacher's actual messages and image, if present.
No model-generated action was executed. In the 49-point trace, 6/9 sampled
commands passed syntax checks without a grammar. In the 80-point trace,
both the seven delivery-focused samples and nine non-delivery samples
had zero commands passing full argument checks without a grammar.

Applying a fixed grammar to nine of those same requests raised syntax
compliance from 0/9 to 9/9, but none matched the teacher command. Latency
was 7.6-70.4 seconds with prefix caching; cache hits varied with request
order. Syntax compliance does not establish task accuracy. Generate the
grammar with `node scripts/generate-agent-gbnf.js`; it is not automatically
enabled for production providers. Raw messages, images and local run logs
are deliberately excluded.

## Full fixed-grammar replay

All 164 teacher requests from the 80:0 round were replayed in recorded order,
including both opening images. The local model received the teacher's history,
not the consequences of its own proposed actions. **80:0 is the DeepSeek
teacher score; there is no MiniCPM-V game score.**

| Measure | Result |
| --- | ---: |
| Outputs passing command-name and argument checks | 164/164 |
| Exact teacher command / command-name-only matches | 0/159 / 0/159 |
| Outputs starting with craft | 149/164 (90.9%) |
| Cached input tokens / all input tokens | 66.8% |
| End-to-end API latency, median / P95 | 20.8 s / 33.2 s |
| Sum of request times | 60.1 min |

Five requests had no comparable teacher command. Teacher agreement is not
task accuracy: alternative actions can be reasonable. Nevertheless, repeated
crafting was at odds with this team's no-crafting food strategy.

## Context ablation

Each arm used the same nine selected match requests and two positive crafting
examples (hopper, dispenser), the same grammar and a fresh model server.
For the two older examples, the saved goal and history were paired with the
current system and catalog; they were not byte-identical historical requests.

| Context | Craft on nine non-craft nodes | Craft overall | Mean input tokens | Token cache hit rate | Median latency |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original catalog and history | 6/9 | 8/11 | 6,480 | 31.9% | 27.1 s |
| Usage-only catalog | 9/9 | 10/11 | 3,947 | 29.0% | 14.9 s |
| Usage-only catalog and last three history entries | 9/9 | 11/11 | 3,165 | 57.1% | 6.1 s |

All 33 outputs passed syntax checks. All arms selected one dispenser with
automatic station selection. Only the shortest arm selected one hopper, but
it requested hand crafting and an unsupported-by-evidence recipe index of
5000. Shortening context reduced latency here, not action-selection errors.

## Matched observation probe

Eight independent text-only requests combined one short goal (obtain one
melon slice), four controlled observations and two background conditions.
The full catalog and grammar stayed fixed. These were not gameplay trajectories.

| Latest observation | Short goal only | With match scenario and tactics |
| --- | --- | --- |
| Location unknown | look block 0 0 0 | look at -15 -60 -1 |
| Reachable melon at -16 -60 -2 | craft melon | look at -16 -60 -2 |
| Nearby dropped melon slice | craft melon_slice | look at -15 -60 -1 |
| One slice already in inventory | craft melon_slice | goto -1 -60 -9 |

Both conditions passed syntax 4/4. With background, the model copied the
newly observed block coordinates rather than the farm coordinates in the
tactics. Neither condition selected pickup for the dropped item. The change
from 3/4 to 0/4 craft outputs is specific to this small probe, not evidence
that match background generally improves planning.
