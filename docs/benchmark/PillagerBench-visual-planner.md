# PillagerBench #6: visual planner and delivery checks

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
