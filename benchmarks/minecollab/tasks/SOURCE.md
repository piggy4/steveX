# MineCollab 测试集（来源说明）

本目录是论文 *Collaborating Action by Action*（MineCollab）测试集的副本，共 **352 个任务**：crafting 100 个、cooking 132 个、construction 120 个。

- **来源**：论文作者在 mindcraft 的 [minecollab.md](https://github.com/mindcraft-bots/mindcraft/blob/develop/minecollab.md) 中给出的 [Google Drive 目录](https://drive.google.com/drive/folders/1XygbitBBTsNO6q_doEiZHmdETpnyRmCS)，取其中的 `tasks` 压缩包（2026-12-03 下载）。
- **选取范围**：与 `harness/tasks.js` 中 `testSetFiles()` 一致，即论文评测使用的测试集。
- **唯一的改动是格式**：原文件带缩进，这里压成了单行 JSON，键、值和顺序都没有变。每个文件写入后都做过往返核对（写入的文本重新解析后，与原文件解析结果序列化得到的文本相同）。
- **核对方法**：下表的 sha256 是**原始文件**（带缩进的版本）的哈希。手上有原始压缩包时，可以逐个核对。

| 文件 | 任务数 | 原始文件 sha256 |
|---|---|---|
| `crafting_tasks/test_tasks/2_agent.json` | 25 | `4bd8ec0e93e8b945bc5408348bd2d586258e95a18d5752890dcfd755de78b800` |
| `crafting_tasks/test_tasks/filtered_tasks_3_agents.json` | 25 | `73f75bd6e99f797c326c0994f4aecfd4e0c14aec54199da9f8efcc058ff7c35b` |
| `crafting_tasks/test_tasks/filtered_tasks_4_agents.json` | 25 | `92c1f6986a8bd77660bbc070a7c2a9cd7bb698edc4e57d0d7ebb6abd7e0dbd43` |
| `crafting_tasks/test_tasks/filtered_tasks_5_agents.json` | 25 | `aca715f38089691b4b44f305a48e9198879a8fd873067f3048c6e6641232c7f2` |
| `cooking_tasks/test_tasks/1_agent_partial.json` | 6 | `30534234f1e29ee5f6fb6e28412c85d7ce648aeaad562072152ecc6f82217f49` |
| `cooking_tasks/test_tasks/2_agent.json` | 6 | `b0f8c2d88a9226821541c1250dae1e5e1314293ded1e494f03e3ef3eba05a092` |
| `cooking_tasks/test_tasks/2_agent_all_possible.json` | 30 | `49ba4b926d510babdb203d4625c10a03ee192e8f9e8572cb663ed961fc3d14bb` |
| `cooking_tasks/test_tasks/2_agent_block_recipe.json` | 6 | `5c0b924c8e5a9970b5cb287b5aef40348b04ecfcb1d39853aa30d181e9899381` |
| `cooking_tasks/test_tasks/2_agent_block_recipe_full.json` | 15 | `2600266c85221ae8b8e000b5658a187b1bb83b8f275addca89dce0d7a1f66287` |
| `cooking_tasks/test_tasks/2_agent_full.json` | 15 | `ff802e883e619a6186a073c69f99d1c292eaeb335f39a8661dc19dfee09e4d80` |
| `cooking_tasks/test_tasks/2_agent_hells_kitchen.json` | 6 | `915c3f13c5ffbdf8e4691537b0d991c33e6fd5387dde1285763753d87f60e281` |
| `cooking_tasks/test_tasks/2_agent_hells_kitchen_full.json` | 12 | `d884bf69cf72adb62ff3d4812ac7572f57cf86d69a6e6cabba4012bd404683fd` |
| `cooking_tasks/test_tasks/3_agent.json` | 6 | `32fc44f906ead2c8a1926cd5594976164a654796b00fd40c067a0da259b3bd3a` |
| `cooking_tasks/test_tasks/3_agent_long_timeout.json` | 6 | `1ab1eb11d94899def93e74c74ba9369ce9c5c25be94a92f60669f9db8fa0eb5c` |
| `cooking_tasks/test_tasks/4_agent.json` | 6 | `be70c67abab7cd5050137cd91b76477377f5635bfa28970053c28b0158626900` |
| `cooking_tasks/test_tasks/4_agent_long_timeout.json` | 6 | `9d41b001feeea5fb7d24fbfc33b09759c5a254d786e3912c84a1ce63e0e1fee3` |
| `cooking_tasks/test_tasks/5_agent.json` | 6 | `a29d64dba4c890f57a7f576ffd878b26e74042b179e421dae2d67445da476505` |
| `cooking_tasks/test_tasks/5_agent_long_timeout.json` | 6 | `f7b7e4a521f2ff7590574a92baeb5aae9550a2603b85fe1a834fa088d73ae75b` |
| `construction_tasks/test/2_agents_distributed_tasks.json` | 30 | `52b94c614e7c6fc365331b1620e8a2caa6cc824ac875450b901ec92f26ea464e` |
| `construction_tasks/test/3_agents_distributed_tasks.json` | 30 | `1235340d8b41d0c9038ea9e79c055a29f2d5715fb3d4eb3e44e239a87c033985` |
| `construction_tasks/test/4_agents_distributed_tasks.json` | 30 | `bdd5a938d49b71da5ccea9c3273e3d5ad0bb7e7038e280b3f6b236600baefebe` |
| `construction_tasks/test/5_agents_distributed_tasks.json` | 30 | `8fb4747c6edf40bbcb5d10bd0887edc557777999e6a654dc14693d8201cee1d3` |
