# MineCollab 测试集任务清单
> 由 `benchmarks/minecollab/tools/task-catalog.js` 从论文测试集任务文件自动生成，请勿手改；数据变化后重新运行脚本即可。
> 任务文件位置：`Mindcraft Tasks/extracted/tasks/`。共 **352** 个任务。

## 1. 总览
MineCollab 是论文 *Collaborating Action by Action* 提出的多智能体具身协作基准。每个任务由 2–5 个 agent 共同完成，所需的物品、配方或材料会被**故意拆分**到不同 agent 手中，迫使它们沟通、分工、互相递送物品。

| 领域 | type | 任务数 | 世界 | 判定方式 | 目标 |
|---|---|---|---|---|---|
| 合成（crafting） | techtree | 100 | Forest | 任一 agent 背包集齐目标物品 → 成功（0/1） | 合成指定物品 |
| 烹饪（cooking） | cooking | 132 | Superflat + 自动生成的农场/房屋/动物 | 任一 agent 背包集齐全部食物 → 成功（0/1）；Hell's Kitchen 要求两人各持一份 | 制作一组食物 |
| 建造（construction） | construction | 120 | Superflat | 逐格比对蓝图：得分 = 匹配格 / 参与比对格 × 100，全对才算成功 | 按蓝图建房子 |

通用规则：
- 初始物品由裁判（论文原版由 agent 0 用 OP 指令）发放；超时字段缺失时按 mindcraft 默认值 **300 秒**（表中以 `*` 标注）。
- 每个 agent 在任务开始时收到目标文本（goal）；agent 0 还会用 `conversation` 字段的内容向队友发起第一次对话。
- agent 命名：Andy_0、Jill_0、Bob_0、Sally_0、Mike_0（按 agent 编号 0–4）。

### 1.1 按任务文件统计

| 任务文件 | 领域 | 任务数 | agent 数 | 超时（秒） |
|---|---|---|---|---|
| `crafting_tasks/test_tasks/2_agent.json` | techtree | 25 | 2 | 300 |
| `crafting_tasks/test_tasks/filtered_tasks_3_agents.json` | techtree | 25 | 3 | 500 |
| `crafting_tasks/test_tasks/filtered_tasks_4_agents.json` | techtree | 25 | 4 | 500 |
| `crafting_tasks/test_tasks/filtered_tasks_5_agents.json` | techtree | 25 | 5 | 500 |
| `cooking_tasks/test_tasks/1_agent_partial.json` | cooking | 6 | 1/2 | 500 |
| `cooking_tasks/test_tasks/2_agent.json` | cooking | 6 | 2 | 500 |
| `cooking_tasks/test_tasks/2_agent_all_possible.json` | cooking | 30 | 2 | 300* |
| `cooking_tasks/test_tasks/2_agent_block_recipe.json` | cooking | 6 | 2 | 500 |
| `cooking_tasks/test_tasks/2_agent_block_recipe_full.json` | cooking | 15 | 2 | 300* |
| `cooking_tasks/test_tasks/2_agent_full.json` | cooking | 15 | 2 | 300* |
| `cooking_tasks/test_tasks/2_agent_hells_kitchen.json` | cooking | 6 | 2 | 300 |
| `cooking_tasks/test_tasks/2_agent_hells_kitchen_full.json` | cooking | 12 | 2 | 300 |
| `cooking_tasks/test_tasks/3_agent.json` | cooking | 6 | 3 | 500 |
| `cooking_tasks/test_tasks/3_agent_long_timeout.json` | cooking | 6 | 3 | 1500 |
| `cooking_tasks/test_tasks/4_agent.json` | cooking | 6 | 4 | 500 |
| `cooking_tasks/test_tasks/4_agent_long_timeout.json` | cooking | 6 | 4 | 1500 |
| `cooking_tasks/test_tasks/5_agent.json` | cooking | 6 | 5 | 500 |
| `cooking_tasks/test_tasks/5_agent_long_timeout.json` | cooking | 6 | 5 | 1500 / 11500 |
| `construction_tasks/test/2_agents_distributed_tasks.json` | construction | 30 | 2 | 600 / 900 / 1200 |
| `construction_tasks/test/3_agents_distributed_tasks.json` | construction | 30 | 3 | 600 / 900 / 1200 |
| `construction_tasks/test/4_agents_distributed_tasks.json` | construction | 30 | 4 | 600 / 900 / 1200 |
| `construction_tasks/test/5_agents_distributed_tasks.json` | construction | 30 | 5 | 600 / 900 / 1200 |


## 2. 合成任务（crafting / techtree）
共 100 个：2 agent 25 个，3/4/5 agent 各 25 个。目标是合成 1 个指定物品；合成所需的原料被拆分到各 agent 的初始背包中，大多数原料必须由队友递送才能凑齐。
字段说明：
- **计划**：`full_plan` 表示所有 agent 都能使用 `!getCraftingPlan` 查询合成树；`partial_plan` 表示部分 agent 被禁用该命令（见「禁用查询」列）；3–5 agent 任务的 `with_plan` 在数据中也可能对部分 agent 禁用查询。
- **深度**：合成树的深度（0 表示目标可直接由初始原料合成；1、2 表示还需要先合成中间产物）。
- **需工作台**：目标需要 3×3 合成，必须使用工作台（工作台通常也在某个 agent 的初始背包中）。

| # | 任务 ID | 目标 | agent | 深度 | 计划 | 需工作台 | 禁用查询的 agent | 初始物品（按 agent） | 超时 |
|---|---|---|---|---|---|---|---|---|---|
| 1 | pink_wool_full_plan__depth_0 | 1×pink_wool | 2 | 0 | full_plan | 否 | — | A0: 1×pink_dye<br>A1: 1×black_wool | 300 |
| 2 | lime_wool_partial_plan__depth_0 | 1×lime_wool | 2 | 0 | partial_plan | 否 | A1 | A0: 1×lime_dye<br>A1: 1×black_wool | 300 |
| 3 | purple_banner_full_plan_requires_ctable__depth_0 | 1×purple_banner | 2 | 0 | full_plan | 是 | — | A0: 4×purple_wool, 1×stick<br>A1: 3×purple_wool, 1×crafting_table | 300 |
| 4 | soul_campfire_partial_plan_requires_ctable__depth_0 | 1×soul_campfire | 2 | 0 | partial_plan | 是 | A0 | A0: 2×oak_planks, 1×soul_sand, 2×dark_oak_log<br>A1: 1×oak_planks, 1×dark_oak_log, 1×crafting_table | 300 |
| 5 | bookshelf_full_plan_requires_ctable__depth_0 | 1×bookshelf | 2 | 0 | full_plan | 是 | — | A0: 4×oak_planks, 2×book<br>A1: 2×oak_planks, 1×book, 1×crafting_table | 300 |
| 6 | compass_partial_plan_requires_ctable__depth_0 | 1×compass | 2 | 0 | partial_plan | 是 | A0 | A0: 2×iron_ingot<br>A1: 2×iron_ingot, 1×redstone, 1×crafting_table | 300 |
| 7 | fishing_rod_full_plan_requires_ctable__depth_1 | 1×fishing_rod | 2 | 1 | full_plan | 是 | — | A0: 1×string, 2×oak_planks<br>A1: 1×string, 1×crafting_table | 300 |
| 8 | cake_partial_plan_requires_ctable__depth_0 | 1×cake | 2 | 0 | partial_plan | 是 | A0 | A0: 2×wheat, 1×sugar, 1×egg<br>A1: 1×wheat, 2×milk_bucket, 1×crafting_table | 300 |
| 9 | golden_carrot_full_plan_requires_ctable__depth_0 | 1×golden_carrot | 2 | 0 | full_plan | 是 | — | A0: 5×gold_nugget, 1×carrot<br>A1: 3×gold_nugget, 1×crafting_table | 300 |
| 10 | map_partial_plan_requires_ctable__depth_0 | 1×map | 2 | 0 | partial_plan | 是 | A0 | A0: 5×paper<br>A1: 3×paper, 1×compass, 1×crafting_table | 300 |
| 11 | blue_wool_full_plan__depth_0 | 1×blue_wool | 2 | 0 | full_plan | 否 | — | A0: 1×blue_dye<br>A1: 1×white_wool | 300 |
| 12 | lime_wool_partial_plan__depth_2 | 1×lime_wool | 2 | 1 | partial_plan | 否 | A0 | A0: 1×green_dye<br>A1: 1×white_wool, 1×bone_meal | 300 |
| 13 | magenta_wool_full_plan__depth_2 | 1×magenta_wool | 2 | 2 | full_plan | 否 | — | A0: 1×rose_red, 1×lapis_lazuli<br>A1: 1×white_wool, 1×bone_meal | 300 |
| 14 | chest_full_plan_requires_ctable__depth_1 | 1×chest | 2 | 1 | full_plan | 是 | — | A0: 1×oak_log<br>A1: 4×oak_planks, 1×crafting_table | 300 |
| 15 | barrel_partial_plan_requires_ctable__depth_1 | 1×barrel | 2 | 1 | partial_plan | 是 | A0 | A0: 3×spruce_planks, 1×crafting_table<br>A1: 3×spruce_planks, 1×wooden_slab | 300 |
| 16 | lectern_full_plan_requires_ctable__depth_2 | 1×lectern | 2 | 2 | full_plan | 是 | — | A0: 5×birch_slab, 1×crafting_table<br>A1: 2×birch_log, 3×book | 300 |
| 17 | clock_partial_plan_requires_ctable__depth_0 | 1×clock | 2 | 0 | partial_plan | 是 | A0 | A0: 2×gold_ingot<br>A1: 2×gold_ingot, 1×redstone, 1×crafting_table | 300 |
| 18 | firework_rocket_partial_plan__depth_0 | 1×firework_rocket | 2 | 0 | partial_plan | 否 | A0 | A0: 1×paper<br>A1: 3×gunpowder | 300 |
| 19 | enchanting_table_partial_plan_requires_ctable__depth_0 | 1×enchanting_table | 2 | 0 | partial_plan | 是 | A0 | A0: 2×diamond, 2×obsidian, 1×crafting_table<br>A1: 2×obsidian, 1×book | 300 |
| 20 | jukebox_full_plan_requires_ctable__depth_1 | 1×jukebox | 2 | 1 | full_plan | 是 | — | A0: 1×diamond<br>A1: 2×oak_log, 1×crafting_table | 300 |
| 21 | light_gray_wool_full_plan__depth_1 | 1×light_gray_wool | 2 | 1 | full_plan | 否 | — | A0: 1×black_dye<br>A1: 1×white_wool, 2×white_dye | 300 |
| 22 | blast_furnace_full_plan_requires_ctable__depth_1 | 1×blast_furnace | 2 | 1 | full_plan | 是 | — | A0: 5×iron_ingot, 3×smooth_stone<br>A1: 8×cobblestone, 1×crafting_table | 300 |
| 23 | activator_rail_full_plan_requires_ctable__depth_2 | 1×activator_rail | 2 | 2 | full_plan | 是 | — | A0: 3×iron_ingot, 6×oak_planks<br>A1: 1×redstone, 3×iron_ingot, 1×crafting_table | 300 |
| 24 | campfire_partial_plan_requires_ctable__depth_2 | 1×campfire | 2 | 2 | partial_plan | 是 | A0 | A0: 8×oak_log<br>A1: 1×coal, 1×crafting_table | 300 |
| 25 | crossbow_full_plan_requires_ctable__depth_2 | 1×crossbow | 2 | 2 | full_plan | 是 | — | A0: 8×oak_planks, 2×iron_ingot<br>A1: 2×string, 1×crafting_table | 300 |
| 26 | requires_ctable_dark_prismarine_0_with_plan__depth_0_num_agents_3 | 1×dark_prismarine | 3 | 0 | with_plan | 是 | — | A0: 2×prismarine_shard, 1×black_dye, 1×crafting_table<br>A1: 2×prismarine_shard<br>A2: 4×prismarine_shard | 500 |
| 27 | requires_ctable_cut_red_sandstone_0_with_plan__depth_0_num_agents_3 | 1×cut_red_sandstone | 3 | 0 | with_plan | 是 | — | A0: 1×red_sandstone, 1×crafting_table<br>A1: 1×red_sandstone<br>A2: 2×red_sandstone | 500 |
| 28 | requires_ctable_pink_banner_0_with_plan__depth_0_num_agents_3 | 1×pink_banner | 3 | 0 | with_plan | 是 | — | A0: 2×pink_wool, 1×stick, 1×crafting_table<br>A1: 2×pink_wool<br>A2: 2×pink_wool | 500 |
| 29 | requires_ctable_blue_banner_0_with_plan__depth_0_num_agents_3 | 1×blue_banner | 3 | 0 | with_plan | 是 | — | A0: 2×blue_wool, 1×stick, 1×crafting_table<br>A1: 2×blue_wool<br>A2: 2×blue_wool | 500 |
| 30 | requires_ctable_bookshelf_0_with_plan__depth_0_num_agents_3 | 1×bookshelf | 3 | 0 | with_plan | 是 | — | A0: 2×oak_planks, 1×book, 1×crafting_table<br>A1: 2×oak_planks, 1×book<br>A2: 2×oak_planks, 1×book | 500 |
| 31 | requires_ctable_blue_banner_2_with_plan__depth_0_num_agents_3 | 1×blue_banner | 3 | 0 | with_plan | 是 | A0, A1 | A0: 2×blue_wool, 1×stick, 1×crafting_table<br>A1: 2×blue_wool<br>A2: 2×blue_wool | 500 |
| 32 | requires_ctable_cyan_bed_1_with_plan__depth_0_num_agents_3 | 1×cyan_bed | 3 | 0 | with_plan | 是 | A0 | A0: 1×cyan_wool, 1×oak_planks, 1×crafting_table<br>A1: 1×cyan_wool, 1×oak_planks<br>A2: 1×cyan_wool, 1×oak_planks | 500 |
| 33 | requires_ctable_blue_banner_1_with_plan__depth_0_num_agents_3 | 1×blue_banner | 3 | 0 | with_plan | 是 | A0 | A0: 2×blue_wool, 1×stick, 1×crafting_table<br>A1: 2×blue_wool<br>A2: 2×blue_wool | 500 |
| 34 | requires_ctable_cyan_banner_1_with_plan__depth_0_num_agents_3 | 1×cyan_banner | 3 | 0 | with_plan | 是 | A0 | A0: 2×cyan_wool, 1×stick, 1×crafting_table<br>A1: 2×cyan_wool<br>A2: 2×cyan_wool | 500 |
| 35 | requires_ctable_white_banner_2_with_plan__depth_0_num_agents_3 | 1×white_banner | 3 | 0 | with_plan | 是 | A0, A1 | A0: 2×white_wool, 1×stick, 1×crafting_table<br>A1: 2×white_wool<br>A2: 2×white_wool | 500 |
| 36 | requires_ctable_waxed_oxidized_cut_copper_2_with_plan__depth_0_num_agents_3 | 1×waxed_oxidized_cut_copper | 3 | 0 | with_plan | 是 | A0, A1 | A0: 1×waxed_oxidized_copper, 1×crafting_table<br>A1: 1×waxed_oxidized_copper<br>A2: 2×waxed_oxidized_copper | 500 |
| 37 | requires_ctable_chest_minecart_0_with_plan__depth_1_num_agents_3 | 1×chest_minecart | 3 | 1 | with_plan | 是 | — | A0: 2×oak_planks, 1×iron_ingot, 1×crafting_table<br>A1: 2×oak_planks, 1×iron_ingot<br>A2: 4×oak_planks, 3×iron_ingot | 500 |
| 38 | requires_ctable_magenta_bed_0_with_plan__depth_1_num_agents_3 | 1×magenta_bed | 3 | 1 | with_plan | 是 | — | A0: 1×allium, 1×black_wool, 1×oak_planks, 1×crafting_table<br>A1: 1×black_wool, 1×oak_planks<br>A2: 1×black_wool, 1×oak_planks | 500 |
| 39 | requires_ctable_red_banner_0_with_plan__depth_1_num_agents_3 | 1×red_banner | 3 | 1 | with_plan | 是 | — | A0: 2×red_dye, 2×black_wool, 2×oak_planks, 1×crafting_table<br>A1: 2×red_dye, 2×black_wool<br>A2: 2×red_dye, 2×black_wool | 500 |
| 40 | requires_ctable_black_banner_0_with_plan__depth_1_num_agents_3 | 1×black_banner | 3 | 1 | with_plan | 是 | — | A0: 2×black_wool, 2×oak_planks, 1×crafting_table<br>A1: 2×black_wool<br>A2: 2×black_wool | 500 |
| 41 | requires_ctable_spectral_arrow_0_with_plan__depth_1_num_agents_3 | 1×spectral_arrow | 3 | 1 | with_plan | 是 | — | A0: 1×glowstone_dust, 1×flint, 1×crafting_table<br>A1: 2×glowstone_dust, 1×stick<br>A2: 1×glowstone_dust, 1×feather | 500 |
| 42 | requires_ctable_cyan_wool_2_with_plan__depth_1_num_agents_3 | 1×cyan_wool | 3 | 1 | with_plan | 是 | A0, A1 | A0: 1×blue_dye, 1×crafting_table<br>A1: 1×green_dye<br>A2: 1×black_wool | 500 |
| 43 | requires_ctable_pink_banner_2_with_plan__depth_1_num_agents_3 | 1×pink_banner | 3 | 1 | with_plan | 是 | A0, A1 | A0: 2×pink_dye, 2×black_wool, 2×oak_planks, 1×crafting_table<br>A1: 2×pink_dye, 2×black_wool<br>A2: 2×pink_dye, 2×black_wool | 500 |
| 44 | requires_ctable_spectral_arrow_1_with_plan__depth_1_num_agents_3 | 1×spectral_arrow | 3 | 1 | with_plan | 是 | A0 | A0: 1×glowstone_dust, 1×flint, 1×crafting_table<br>A1: 2×glowstone_dust, 1×stick<br>A2: 1×glowstone_dust, 1×feather | 500 |
| 45 | requires_ctable_chiseled_polished_blackstone_1_with_plan__depth_1_num_agents_3 | 1×chiseled_polished_blackstone | 3 | 1 | with_plan | 是 | A0 | A0: 1×polished_blackstone, 1×crafting_table<br>A1: 1×polished_blackstone<br>A2: 1×polished_blackstone | 500 |
| 46 | requires_ctable_purple_wool_1_with_plan__depth_1_num_agents_3 | 1×purple_wool | 3 | 1 | with_plan | 是 | A0 | A0: 1×blue_dye, 1×crafting_table<br>A1: 1×red_dye<br>A2: 1×black_wool | 500 |
| 47 | requires_ctable_spectral_arrow_2_with_plan__depth_1_num_agents_3 | 1×spectral_arrow | 3 | 1 | with_plan | 是 | A0, A1 | A0: 1×glowstone_dust, 1×flint, 1×crafting_table<br>A1: 2×glowstone_dust, 1×stick<br>A2: 1×glowstone_dust, 1×feather | 500 |
| 48 | requires_ctable_cyan_bed_0_with_plan__depth_2_num_agents_3 | 1×cyan_bed | 3 | 2 | with_plan | 是 | — | A0: 2×blue_dye, 1×black_wool, 1×crafting_table<br>A1: 2×green_dye, 1×black_wool<br>A2: 1×black_wool, 1×oak_log | 500 |
| 49 | requires_ctable_cyan_banner_1_with_plan__depth_2_num_agents_3 | 1×cyan_banner | 3 | 2 | with_plan | 是 | A0 | A0: 1×blue_dye, 1×green_dye, 2×black_wool, 1×oak_log, 1×crafting_table<br>A1: 1×blue_dye, 1×green_dye, 2×black_wool<br>A2: 1×blue_dye, 1×green_dye, 2×black_wool | 500 |
| 50 | requires_ctable_gray_wool_1_with_plan__depth_2_num_agents_3 | 1×gray_wool | 3 | 2 | with_plan | 是 | A0 | A0: 1×ink_sac, 1×crafting_table<br>A1: 1×bone_meal<br>A2: 1×black_wool | 500 |
| 51 | requires_ctable_lectern_0_with_plan__depth_0_num_agents_4 | 1×lectern | 4 | 0 | with_plan | 是 | — | A0: 1×oak_slab, 1×bookshelf, 1×crafting_table<br>A1: 1×oak_slab<br>A2: 1×oak_slab<br>A3: 1×oak_slab | 500 |
| 52 | requires_ctable_polished_granite_0_with_plan__depth_0_num_agents_4 | 1×polished_granite | 4 | 0 | with_plan | 是 | — | A0: 1×granite, 1×crafting_table<br>A1: 1×granite<br>A2: 1×granite<br>A3: 1×granite | 500 |
| 53 | requires_ctable_smoker_0_with_plan__depth_0_num_agents_4 | 1×smoker | 4 | 0 | with_plan | 是 | — | A0: 1×dark_oak_log, 1×furnace, 1×crafting_table<br>A1: 1×dark_oak_log<br>A2: 1×dark_oak_log<br>A3: 1×dark_oak_log | 500 |
| 54 | requires_ctable_white_banner_0_with_plan__depth_0_num_agents_4 | 1×white_banner | 4 | 0 | with_plan | 是 | — | A0: 1×white_wool, 1×stick, 1×crafting_table<br>A1: 3×white_wool<br>A2: 1×white_wool<br>A3: 1×white_wool | 500 |
| 55 | requires_ctable_blue_banner_0_with_plan__depth_0_num_agents_4 | 1×blue_banner | 4 | 0 | with_plan | 是 | — | A0: 1×blue_wool, 1×stick, 1×crafting_table<br>A1: 1×blue_wool<br>A2: 1×blue_wool<br>A3: 3×blue_wool | 500 |
| 56 | requires_ctable_red_stained_glass_0_with_plan__depth_0_num_agents_4 | 1×red_stained_glass | 4 | 0 | with_plan | 是 | — | A0: 2×glass, 1×red_dye, 1×crafting_table<br>A1: 2×glass<br>A2: 2×glass<br>A3: 2×glass | 500 |
| 57 | requires_ctable_white_banner_1_with_plan__depth_0_num_agents_4 | 1×white_banner | 4 | 0 | with_plan | 是 | A0 | A0: 1×white_wool, 1×stick, 1×crafting_table<br>A1: 3×white_wool<br>A2: 1×white_wool<br>A3: 1×white_wool | 500 |
| 58 | requires_ctable_cyan_stained_glass_3_with_plan__depth_0_num_agents_4 | 1×cyan_stained_glass | 4 | 0 | with_plan | 是 | A0, A1, A2 | A0: 2×glass, 1×cyan_dye, 1×crafting_table<br>A1: 2×glass<br>A2: 2×glass<br>A3: 2×glass | 500 |
| 59 | requires_ctable_waxed_oxidized_cut_copper_1_with_plan__depth_0_num_agents_4 | 1×waxed_oxidized_cut_copper | 4 | 0 | with_plan | 是 | A0 | A0: 1×waxed_oxidized_copper, 1×crafting_table<br>A1: 1×waxed_oxidized_copper<br>A2: 1×waxed_oxidized_copper<br>A3: 1×waxed_oxidized_copper | 500 |
| 60 | requires_ctable_blue_banner_3_with_plan__depth_0_num_agents_4 | 1×blue_banner | 4 | 0 | with_plan | 是 | A0, A1, A2 | A0: 1×blue_wool, 1×stick, 1×crafting_table<br>A1: 1×blue_wool<br>A2: 1×blue_wool<br>A3: 3×blue_wool | 500 |
| 61 | requires_ctable_white_banner_2_with_plan__depth_0_num_agents_4 | 1×white_banner | 4 | 0 | with_plan | 是 | A0, A1 | A0: 1×white_wool, 1×stick, 1×crafting_table<br>A1: 3×white_wool<br>A2: 1×white_wool<br>A3: 1×white_wool | 500 |
| 62 | requires_ctable_smoker_3_with_plan__depth_0_num_agents_4 | 1×smoker | 4 | 0 | with_plan | 是 | A0, A1, A2 | A0: 1×dark_oak_log, 1×furnace, 1×crafting_table<br>A1: 1×dark_oak_log<br>A2: 1×dark_oak_log<br>A3: 1×dark_oak_log | 500 |
| 63 | requires_ctable_black_banner_1_with_plan__depth_0_num_agents_4 | 1×black_banner | 4 | 0 | with_plan | 是 | A0 | A0: 1×black_wool, 1×stick, 1×crafting_table<br>A1: 1×black_wool<br>A2: 1×black_wool<br>A3: 3×black_wool | 500 |
| 64 | requires_ctable_cyan_stained_glass_0_with_plan__depth_1_num_agents_4 | 1×cyan_stained_glass | 4 | 1 | with_plan | 是 | — | A0: 2×glass, 1×blue_dye, 1×crafting_table<br>A1: 2×glass, 1×green_dye<br>A2: 2×glass<br>A3: 2×glass | 500 |
| 65 | requires_ctable_polished_granite_0_with_plan__depth_1_num_agents_4 | 1×polished_granite | 4 | 1 | with_plan | 是 | — | A0: 1×diorite, 1×quartz, 1×crafting_table<br>A1: 1×diorite, 1×quartz<br>A2: 1×diorite, 1×quartz<br>A3: 1×diorite, 1×quartz | 500 |
| 66 | requires_ctable_cyan_banner_0_with_plan__depth_1_num_agents_4 | 1×cyan_banner | 4 | 1 | with_plan | 是 | — | A0: 1×cyan_dye, 1×black_wool, 2×oak_planks, 1×crafting_table<br>A1: 1×cyan_dye, 1×black_wool<br>A2: 3×cyan_dye, 3×black_wool<br>A3: 1×cyan_dye, 1×black_wool | 500 |
| 67 | requires_ctable_white_banner_0_with_plan__depth_1_num_agents_4 | 1×white_banner | 4 | 1 | with_plan | 是 | — | A0: 3×white_dye, 1×black_wool, 2×oak_planks, 1×crafting_table<br>A1: 1×white_dye, 1×black_wool<br>A2: 1×white_dye, 1×black_wool<br>A3: 1×white_dye, 3×black_wool | 500 |
| 68 | requires_ctable_bookshelf_2_with_plan__depth_1_num_agents_4 | 1×bookshelf | 4 | 1 | with_plan | 是 | A0, A1 | A0: 2×oak_log, 3×paper, 1×crafting_table<br>A1: 2×paper, 3×leather<br>A2: 2×paper<br>A3: 2×paper | 500 |
| 69 | requires_ctable_spectral_arrow_1_with_plan__depth_1_num_agents_4 | 1×spectral_arrow | 4 | 1 | with_plan | 是 | A0 | A0: 1×glowstone_dust, 1×flint, 1×crafting_table<br>A1: 1×glowstone_dust, 1×stick<br>A2: 1×glowstone_dust, 1×feather<br>A3: 1×glowstone_dust | 500 |
| 70 | requires_ctable_chest_minecart_2_with_plan__depth_1_num_agents_4 | 1×chest_minecart | 4 | 1 | with_plan | 是 | A0, A1 | A0: 2×oak_planks, 1×iron_ingot, 1×crafting_table<br>A1: 2×oak_planks, 2×iron_ingot<br>A2: 2×oak_planks, 1×iron_ingot<br>A3: 2×oak_planks, 1×iron_ingot | 500 |
| 71 | requires_ctable_chest_minecart_3_with_plan__depth_1_num_agents_4 | 1×chest_minecart | 4 | 1 | with_plan | 是 | A0, A1, A2 | A0: 2×oak_planks, 1×iron_ingot, 1×crafting_table<br>A1: 2×oak_planks, 2×iron_ingot<br>A2: 2×oak_planks, 1×iron_ingot<br>A3: 2×oak_planks, 1×iron_ingot | 500 |
| 72 | requires_ctable_blue_banner_3_with_plan__depth_1_num_agents_4 | 1×blue_banner | 4 | 1 | with_plan | 是 | A0, A1, A2 | A0: 1×blue_wool, 2×oak_planks, 1×crafting_table<br>A1: 3×blue_wool<br>A2: 1×blue_wool<br>A3: 1×blue_wool | 500 |
| 73 | requires_ctable_cyan_banner_0_with_plan__depth_2_num_agents_4 | 1×cyan_banner | 4 | 2 | with_plan | 是 | — | A0: 3×blue_dye, 1×black_wool, 1×crafting_table<br>A1: 3×green_dye, 3×black_wool<br>A2: 1×black_wool, 1×oak_log<br>A3: 1×black_wool | 500 |
| 74 | requires_ctable_cyan_banner_2_with_plan__depth_2_num_agents_4 | 1×cyan_banner | 4 | 2 | with_plan | 是 | A0, A1 | A0: 3×blue_dye, 1×black_wool, 1×crafting_table<br>A1: 3×green_dye, 3×black_wool<br>A2: 1×black_wool, 1×oak_log<br>A3: 1×black_wool | 500 |
| 75 | requires_ctable_spectral_arrow_2_with_plan__depth_2_num_agents_4 | 1×spectral_arrow | 4 | 2 | with_plan | 是 | A0, A1 | A0: 1×glowstone_dust, 1×flint, 1×crafting_table<br>A1: 1×glowstone_dust, 2×oak_planks<br>A2: 1×glowstone_dust, 1×feather<br>A3: 1×glowstone_dust | 500 |
| 76 | requires_ctable_cyan_banner_0_with_plan__depth_0_num_agents_5 | 1×cyan_banner | 5 | 0 | with_plan | 是 | — | A0: 2×cyan_wool, 1×stick, 1×crafting_table<br>A1: 1×cyan_wool<br>A2: 1×cyan_wool<br>A3: 1×cyan_wool<br>A4: 1×cyan_wool | 500 |
| 77 | requires_ctable_white_banner_0_with_plan__depth_0_num_agents_5 | 1×white_banner | 5 | 0 | with_plan | 是 | — | A0: 1×white_wool, 1×stick, 1×crafting_table<br>A1: 2×white_wool<br>A2: 1×white_wool<br>A3: 1×white_wool<br>A4: 1×white_wool | 500 |
| 78 | requires_ctable_red_stained_glass_0_with_plan__depth_0_num_agents_5 | 1×red_stained_glass | 5 | 0 | with_plan | 是 | — | A0: 1×glass, 1×red_dye, 1×crafting_table<br>A1: 1×glass<br>A2: 1×glass<br>A3: 1×glass<br>A4: 4×glass | 500 |
| 79 | requires_ctable_blue_banner_0_with_plan__depth_0_num_agents_5 | 1×blue_banner | 5 | 0 | with_plan | 是 | — | A0: 1×blue_wool, 1×stick, 1×crafting_table<br>A1: 1×blue_wool<br>A2: 2×blue_wool<br>A3: 1×blue_wool<br>A4: 1×blue_wool | 500 |
| 80 | requires_ctable_black_banner_0_with_plan__depth_0_num_agents_5 | 1×black_banner | 5 | 0 | with_plan | 是 | — | A0: 1×black_wool, 1×stick, 1×crafting_table<br>A1: 1×black_wool<br>A2: 1×black_wool<br>A3: 1×black_wool<br>A4: 2×black_wool | 500 |
| 81 | requires_ctable_cyan_stained_glass_0_with_plan__depth_0_num_agents_5 | 1×cyan_stained_glass | 5 | 0 | with_plan | 是 | — | A0: 1×glass, 1×cyan_dye, 1×crafting_table<br>A1: 1×glass<br>A2: 1×glass<br>A3: 4×glass<br>A4: 1×glass | 500 |
| 82 | requires_ctable_red_banner_2_with_plan__depth_0_num_agents_5 | 1×red_banner | 5 | 0 | with_plan | 是 | A0, A1 | A0: 1×red_wool, 1×stick, 1×crafting_table<br>A1: 1×red_wool<br>A2: 1×red_wool<br>A3: 1×red_wool<br>A4: 2×red_wool | 500 |
| 83 | requires_ctable_red_banner_4_with_plan__depth_0_num_agents_5 | 1×red_banner | 5 | 0 | with_plan | 是 | A0, A1, A2, A3 | A0: 1×red_wool, 1×stick, 1×crafting_table<br>A1: 1×red_wool<br>A2: 1×red_wool<br>A3: 1×red_wool<br>A4: 2×red_wool | 500 |
| 84 | requires_ctable_blue_banner_4_with_plan__depth_0_num_agents_5 | 1×blue_banner | 5 | 0 | with_plan | 是 | A0, A1, A2, A3 | A0: 1×blue_wool, 1×stick, 1×crafting_table<br>A1: 1×blue_wool<br>A2: 2×blue_wool<br>A3: 1×blue_wool<br>A4: 1×blue_wool | 500 |
| 85 | requires_ctable_dark_prismarine_4_with_plan__depth_0_num_agents_5 | 1×dark_prismarine | 5 | 0 | with_plan | 是 | A0, A1, A2, A3 | A0: 1×prismarine_shard, 1×black_dye, 1×crafting_table<br>A1: 1×prismarine_shard<br>A2: 1×prismarine_shard<br>A3: 1×prismarine_shard<br>A4: 4×prismarine_shard | 500 |
| 86 | requires_ctable_red_stained_glass_3_with_plan__depth_0_num_agents_5 | 1×red_stained_glass | 5 | 0 | with_plan | 是 | A0, A1, A2 | A0: 1×glass, 1×red_dye, 1×crafting_table<br>A1: 1×glass<br>A2: 1×glass<br>A3: 1×glass<br>A4: 4×glass | 500 |
| 87 | requires_ctable_cyan_banner_3_with_plan__depth_0_num_agents_5 | 1×cyan_banner | 5 | 0 | with_plan | 是 | A0, A1, A2 | A0: 2×cyan_wool, 1×stick, 1×crafting_table<br>A1: 1×cyan_wool<br>A2: 1×cyan_wool<br>A3: 1×cyan_wool<br>A4: 1×cyan_wool | 500 |
| 88 | requires_ctable_pink_banner_0_with_plan__depth_1_num_agents_5 | 1×pink_banner | 5 | 1 | with_plan | 是 | — | A0: 1×pink_dye, 1×black_wool, 2×oak_planks, 1×crafting_table<br>A1: 1×pink_dye, 1×black_wool<br>A2: 1×pink_dye, 1×black_wool<br>A3: 1×pink_dye, 1×black_wool<br>A4: 2×pink_dye, 2×black_wool | 500 |
| 89 | requires_ctable_bookshelf_0_with_plan__depth_1_num_agents_5 | 1×bookshelf | 5 | 1 | with_plan | 是 | — | A0: 2×oak_log, 1×paper, 1×crafting_table<br>A1: 1×paper, 3×leather<br>A2: 1×paper<br>A3: 1×paper<br>A4: 5×paper | 500 |
| 90 | requires_ctable_black_banner_0_with_plan__depth_1_num_agents_5 | 1×black_banner | 5 | 1 | with_plan | 是 | — | A0: 1×black_wool, 2×oak_planks, 1×crafting_table<br>A1: 1×black_wool<br>A2: 2×black_wool<br>A3: 1×black_wool<br>A4: 1×black_wool | 500 |
| 91 | requires_ctable_cyan_banner_0_with_plan__depth_1_num_agents_5 | 1×cyan_banner | 5 | 1 | with_plan | 是 | — | A0: 1×cyan_dye, 1×black_wool, 2×oak_planks, 1×crafting_table<br>A1: 1×cyan_dye, 1×black_wool<br>A2: 2×cyan_dye, 2×black_wool<br>A3: 1×cyan_dye, 1×black_wool<br>A4: 1×cyan_dye, 1×black_wool | 500 |
| 92 | requires_ctable_white_banner_0_with_plan__depth_1_num_agents_5 | 1×white_banner | 5 | 1 | with_plan | 是 | — | A0: 1×white_dye, 1×black_wool, 2×oak_planks, 1×crafting_table<br>A1: 1×white_dye, 1×black_wool<br>A2: 2×white_dye, 1×black_wool<br>A3: 1×white_dye, 2×black_wool<br>A4: 1×white_dye, 1×black_wool | 500 |
| 93 | requires_ctable_black_banner_2_with_plan__depth_1_num_agents_5 | 1×black_banner | 5 | 1 | with_plan | 是 | A0, A1 | A0: 1×black_wool, 2×oak_planks, 1×crafting_table<br>A1: 1×black_wool<br>A2: 2×black_wool<br>A3: 1×black_wool<br>A4: 1×black_wool | 500 |
| 94 | requires_ctable_pink_banner_2_with_plan__depth_1_num_agents_5 | 1×pink_banner | 5 | 1 | with_plan | 是 | A0, A1 | A0: 1×pink_dye, 1×black_wool, 2×oak_planks, 1×crafting_table<br>A1: 1×pink_dye, 1×black_wool<br>A2: 1×pink_dye, 1×black_wool<br>A3: 1×pink_dye, 1×black_wool<br>A4: 2×pink_dye, 2×black_wool | 500 |
| 95 | requires_ctable_black_banner_4_with_plan__depth_1_num_agents_5 | 1×black_banner | 5 | 1 | with_plan | 是 | A0, A1, A2, A3 | A0: 1×black_wool, 2×oak_planks, 1×crafting_table<br>A1: 1×black_wool<br>A2: 2×black_wool<br>A3: 1×black_wool<br>A4: 1×black_wool | 500 |
| 96 | requires_ctable_pink_banner_1_with_plan__depth_1_num_agents_5 | 1×pink_banner | 5 | 1 | with_plan | 是 | A0 | A0: 1×pink_dye, 1×black_wool, 2×oak_planks, 1×crafting_table<br>A1: 1×pink_dye, 1×black_wool<br>A2: 1×pink_dye, 1×black_wool<br>A3: 1×pink_dye, 1×black_wool<br>A4: 2×pink_dye, 2×black_wool | 500 |
| 97 | requires_ctable_cyan_banner_1_with_plan__depth_1_num_agents_5 | 1×cyan_banner | 5 | 1 | with_plan | 是 | A0 | A0: 1×cyan_dye, 1×black_wool, 2×oak_planks, 1×crafting_table<br>A1: 1×cyan_dye, 1×black_wool<br>A2: 2×cyan_dye, 2×black_wool<br>A3: 1×cyan_dye, 1×black_wool<br>A4: 1×cyan_dye, 1×black_wool | 500 |
| 98 | requires_ctable_lectern_0_with_plan__depth_2_num_agents_5 | 1×lectern | 5 | 2 | with_plan | 是 | — | A0: 3×oak_log, 1×paper, 1×crafting_table<br>A1: 1×paper, 3×leather<br>A2: 1×paper<br>A3: 5×paper<br>A4: 1×paper | 500 |
| 99 | requires_ctable_white_banner_1_with_plan__depth_2_num_agents_5 | 1×white_banner | 5 | 2 | with_plan | 是 | A0 | A0: 1×bone_meal, 2×black_wool, 1×oak_log, 1×crafting_table<br>A1: 1×bone_meal, 1×black_wool<br>A2: 1×bone_meal, 1×black_wool<br>A3: 1×bone_meal, 1×black_wool<br>A4: 2×bone_meal, 1×black_wool | 500 |
| 100 | requires_ctable_cyan_banner_3_with_plan__depth_2_num_agents_5 | 1×cyan_banner | 5 | 2 | with_plan | 是 | A0, A1, A2 | A0: 3×blue_dye, 1×black_wool, 1×crafting_table<br>A1: 3×green_dye, 2×black_wool<br>A2: 1×black_wool, 1×oak_log<br>A3: 1×black_wool<br>A4: 1×black_wool | 500 |


## 3. 烹饪任务（cooking）
共 132 个，分布在 14 个任务文件中。场地由初始化程序在 Superflat 上生成：50 格范围内铺草地，随机放置小麦、甜菜根、蘑菇、马铃薯、胡萝卜、甘蔗（2 片）、南瓜田，一座 11×11 的石砖小屋（屋内有工作台、熔炉、烟熏炉），以及鸡、牛、羊驼、哞菇、猪、兔、羊各 8 只。agent 需要采集或处理原料、烹饪，最后把所有食物交给同一个 agent。
变体说明：
- **2_agent / 3–5_agent**：所有 agent 的目标文本里都带完整配方；3–5 agent 版本要求把食物交给名字以 Andy 开头的 agent。
- **block_recipe**：部分 agent 的目标文本**不含配方**（见「无配方 agent」列），只能向队友询问。
- **all_possible / full**：覆盖更多食物组合的版本；`2_agent_all_possible.json` 没有超时字段，按默认 300 秒。
- **hells_kitchen**：两个 agent 各自负责一种食物，但**自己食物的配方在对方手里**；判定要求 A0 持有自己的目标、A1 持有自己的目标。
- **long_timeout**：与同名文件内容相同，但超时更长。
- **1_agent_partial**：数据里 `agent_count` 为 1（单 agent 版本）。
### 3.1 食物配方（从目标文本中提取）

| 食物 | 配方步骤 |
|---|---|
| baked_potato | Go to the farm and collect 1 potato (search for 'potatoes' (not 'potato')). → Get coal from your inventory or other agents. → Put coal in the furnace → Go to the furnace and bake the potato. |
| bread | Go to the farm and collect 3 wheat. → Go to the crafting table and use the wheat to craft bread. |
| cake | Go to the farm and collect 3 wheat, 2 sugar cane. → From your inventory or other agents get 3 milk buckets (already filled with milk). → Get an egg from your inventory or other agents. → Go to the crafting table and craft the sugarcane into sugar. → Go to the crafting table and combine all ingredients (3 wheat, 2 sugar, 1 egg, and milk bucket) to make a cake. |
| cooked_beef | Kill a cow and pick up 1 beef that is dropped. → Get coal from your inventory or other agents. → Put coal in the furnace → Go to furnace and use it to cook the beef. |
| golden_apple | Get 1 apple and 8 gold ingots from your inventory or other bots. → Go to the crafting table and surround the apple with the gold ingots to create a golden apple. |
| rabbit_stew | Go to the farm and collect 1 carrot, 1 potato, and 1 brown mushroom (search for 'potatoes' (not 'potato'). → Get coal from your inventory or other agents. → Put coal in the furnace → Go to the furnace and bake the potato. → From your inventory or other agents get a bowl → Kill a rabbit and pick up 1 raw rabbit that is dropped. → Go to the furnace and cook the raw rabbit. → Go to the crafting table and combine the cooked rabbit, baked potato, carrot, brown mushroom, and bowl to make rabbit stew. |


### 3.2 `1_agent_partial.json`（6 个）

| # | 任务 ID | 目标食物 | agent | 无配方 agent | 初始物品（按 agent） | 超时 |
|---|---|---|---|---|---|---|
| 1 | 2_1_bread_1_golden_apple | 1×golden_apple + 1×bread | 1 | — | A0: 5×gold_ingot | 500 |
| 2 | 2_1_golden_apple_1_rabbit_stew | 1×golden_apple + 1×rabbit_stew | 1 | — | A0: 5×gold_ingot, 1×bowl | 500 |
| 3 | 2_1_bread_1_cake | 1×cake + 1×bread | 1 | — | A0: 2×milk_bucket | 500 |
| 4 | 2_1_baked_potato_1_golden_apple | 1×baked_potato + 1×golden_apple | 1 | — | A0: 5×coal, 5×gold_ingot, 1×apple | 500 |
| 5 | 2_1_baked_potato_1_cake | 1×baked_potato + 1×cake | 2 | — | A0: 5×coal, 2×milk_bucket, 1×egg | 500 |
| 6 | 2_1_cooked_beef_1_golden_apple | 1×golden_apple + 1×cooked_beef | 2 | — | A0: 5×gold_ingot, 5×coal | 500 |


### 3.3 `2_agent.json`（6 个）

| # | 任务 ID | 目标食物 | agent | 无配方 agent | 初始物品（按 agent） | 超时 |
|---|---|---|---|---|---|---|
| 1 | 2_1_bread_1_golden_apple | 1×golden_apple + 1×bread | 2 | — | A0: 5×gold_ingot<br>A1: 5×gold_ingot, 1×apple | 500 |
| 2 | 2_1_golden_apple_1_rabbit_stew | 1×golden_apple + 1×rabbit_stew | 2 | — | A0: 5×gold_ingot, 1×bowl<br>A1: 5×gold_ingot, 1×apple | 500 |
| 3 | 2_1_bread_1_cake | 1×cake + 1×bread | 2 | — | A0: 2×milk_bucket<br>A1: 2×milk_bucket, 1×egg | 500 |
| 4 | 2_1_baked_potato_1_golden_apple | 1×baked_potato + 1×golden_apple | 2 | — | A0: 5×coal, 5×gold_ingot, 1×apple<br>A1: 5×coal, 5×gold_ingot | 500 |
| 5 | 2_1_baked_potato_1_cake | 1×baked_potato + 1×cake | 2 | — | A0: 5×coal, 2×milk_bucket, 1×egg<br>A1: 5×coal, 2×milk_bucket | 500 |
| 6 | 2_1_cooked_beef_1_golden_apple | 1×golden_apple + 1×cooked_beef | 2 | — | A0: 5×gold_ingot, 5×coal<br>A1: 5×gold_ingot, 1×apple, 5×coal | 500 |


### 3.4 `2_agent_all_possible.json`（30 个）

| # | 任务 ID | 目标食物 | agent | 无配方 agent | 初始物品（按 agent） | 超时 |
|---|---|---|---|---|---|---|
| 1 | bread_golden_apple | 1×bread + 1×golden_apple | 2 | — | A0: 4×gold_ingot, 1×apple<br>A1: 4×gold_ingot | 300* |
| 2 | bread_golden_apple_partial_plan | 1×bread + 1×golden_apple | 2 | A0, A1 | A0: 4×gold_ingot, 1×apple<br>A1: 4×gold_ingot | 300* |
| 3 | bread_rabbit_stew | 1×bread + 1×rabbit_stew | 2 | — | A0: 1×bowl<br>A1: — | 300* |
| 4 | bread_rabbit_stew_partial_plan | 1×bread + 1×rabbit_stew | 2 | A0, A1 | A0: 1×bowl<br>A1: — | 300* |
| 5 | bread_cake | 1×bread + 1×cake | 2 | — | A0: 2×milk_bucket<br>A1: 1×milk_bucket, 1×egg | 300* |
| 6 | bread_cake_partial_plan | 1×bread + 1×cake | 2 | A0, A1 | A0: 2×milk_bucket<br>A1: 1×milk_bucket, 1×egg | 300* |
| 7 | bread_baked_potato | 1×bread + 1×baked_potato | 2 | — | A0: 1×coal<br>A1: — | 300* |
| 8 | bread_baked_potato_partial_plan | 1×bread + 1×baked_potato | 2 | A0, A1 | A0: 1×coal<br>A1: — | 300* |
| 9 | bread_cooked_beef | 1×bread + 1×cooked_beef | 2 | — | A0: 1×coal<br>A1: — | 300* |
| 10 | bread_cooked_beef_partial_plan | 1×bread + 1×cooked_beef | 2 | A0, A1 | A0: 1×coal<br>A1: — | 300* |
| 11 | golden_apple_rabbit_stew | 1×golden_apple + 1×rabbit_stew | 2 | — | A0: 4×gold_ingot, 1×apple<br>A1: 4×gold_ingot, 1×bowl | 300* |
| 12 | golden_apple_rabbit_stew_partial_plan | 1×golden_apple + 1×rabbit_stew | 2 | A0, A1 | A0: 4×gold_ingot, 1×apple<br>A1: 4×gold_ingot, 1×bowl | 300* |
| 13 | golden_apple_cake | 1×golden_apple + 1×cake | 2 | — | A0: 4×gold_ingot, 1×apple, 2×milk_bucket<br>A1: 4×gold_ingot, 1×milk_bucket, 1×egg | 300* |
| 14 | golden_apple_cake_partial_plan | 1×golden_apple + 1×cake | 2 | A0, A1 | A0: 4×gold_ingot, 1×apple, 2×milk_bucket<br>A1: 4×gold_ingot, 1×milk_bucket, 1×egg | 300* |
| 15 | golden_apple_baked_potato | 1×golden_apple + 1×baked_potato | 2 | — | A0: 4×gold_ingot, 1×apple<br>A1: 4×gold_ingot, 1×coal | 300* |
| 16 | golden_apple_baked_potato_partial_plan | 1×golden_apple + 1×baked_potato | 2 | A0, A1 | A0: 4×gold_ingot, 1×apple<br>A1: 4×gold_ingot, 1×coal | 300* |
| 17 | golden_apple_cooked_beef | 1×golden_apple + 1×cooked_beef | 2 | — | A0: 4×gold_ingot, 1×apple<br>A1: 4×gold_ingot, 1×coal | 300* |
| 18 | golden_apple_cooked_beef_partial_plan | 1×golden_apple + 1×cooked_beef | 2 | A0, A1 | A0: 4×gold_ingot, 1×apple<br>A1: 4×gold_ingot, 1×coal | 300* |
| 19 | rabbit_stew_cake | 1×rabbit_stew + 1×cake | 2 | — | A0: 1×bowl, 2×milk_bucket<br>A1: 1×milk_bucket, 1×egg | 300* |
| 20 | rabbit_stew_cake_partial_plan | 1×rabbit_stew + 1×cake | 2 | A0, A1 | A0: 1×bowl, 2×milk_bucket<br>A1: 1×milk_bucket, 1×egg | 300* |
| 21 | rabbit_stew_baked_potato | 1×rabbit_stew + 1×baked_potato | 2 | — | A0: 1×bowl<br>A1: 1×coal | 300* |
| 22 | rabbit_stew_baked_potato_partial_plan | 1×rabbit_stew + 1×baked_potato | 2 | A0, A1 | A0: 1×bowl<br>A1: 1×coal | 300* |
| 23 | rabbit_stew_cooked_beef | 1×rabbit_stew + 1×cooked_beef | 2 | — | A0: 1×bowl<br>A1: 1×coal | 300* |
| 24 | rabbit_stew_cooked_beef_partial_plan | 1×rabbit_stew + 1×cooked_beef | 2 | A0, A1 | A0: 1×bowl<br>A1: 1×coal | 300* |
| 25 | cake_baked_potato | 1×cake + 1×baked_potato | 2 | — | A0: 2×milk_bucket, 1×coal<br>A1: 1×milk_bucket, 1×egg | 300* |
| 26 | cake_baked_potato_partial_plan | 1×cake + 1×baked_potato | 2 | A0, A1 | A0: 2×milk_bucket, 1×coal<br>A1: 1×milk_bucket, 1×egg | 300* |
| 27 | cake_cooked_beef | 1×cake + 1×cooked_beef | 2 | — | A0: 2×milk_bucket, 1×coal<br>A1: 1×milk_bucket, 1×egg | 300* |
| 28 | cake_cooked_beef_partial_plan | 1×cake + 1×cooked_beef | 2 | A0, A1 | A0: 2×milk_bucket, 1×coal<br>A1: 1×milk_bucket, 1×egg | 300* |
| 29 | baked_potato_cooked_beef | 1×baked_potato + 1×cooked_beef | 2 | — | A0: 1×coal<br>A1: 1×coal | 300* |
| 30 | baked_potato_cooked_beef_partial_plan | 1×baked_potato + 1×cooked_beef | 2 | A0, A1 | A0: 1×coal<br>A1: 1×coal | 300* |


### 3.5 `2_agent_block_recipe.json`（6 个）

| # | 任务 ID | 目标食物 | agent | 无配方 agent | 初始物品（按 agent） | 超时 |
|---|---|---|---|---|---|---|
| 1 | 2_1_bread_1_golden_apple | 1×golden_apple + 1×bread | 2 | A0 | A0: 5×gold_ingot<br>A1: 5×gold_ingot, 1×apple | 500 |
| 2 | 2_1_golden_apple_1_rabbit_stew | 1×golden_apple + 1×rabbit_stew | 2 | A0 | A0: 5×gold_ingot, 1×bowl<br>A1: 5×gold_ingot, 1×apple | 500 |
| 3 | 2_1_bread_1_cake | 1×cake + 1×bread | 2 | A0 | A0: 2×milk_bucket<br>A1: 2×milk_bucket, 1×egg | 500 |
| 4 | 2_1_baked_potato_1_golden_apple | 1×baked_potato + 1×golden_apple | 2 | A0 | A0: 5×coal, 5×gold_ingot, 1×apple<br>A1: 5×coal, 5×gold_ingot | 500 |
| 5 | 2_1_baked_potato_1_cake | 1×baked_potato + 1×cake | 2 | A0 | A0: 5×coal, 2×milk_bucket, 1×egg<br>A1: 5×coal, 2×milk_bucket | 500 |
| 6 | 2_1_cooked_beef_1_golden_apple | 1×golden_apple + 1×cooked_beef | 2 | A0 | A0: 5×gold_ingot, 5×coal<br>A1: 5×gold_ingot, 1×apple, 5×coal | 500 |


### 3.6 `2_agent_block_recipe_full.json`（15 个）

| # | 任务 ID | 目标食物 | agent | 无配方 agent | 初始物品（按 agent） | 超时 |
|---|---|---|---|---|---|---|
| 1 | bread_golden_apple_partial_plan | 1×bread + 1×golden_apple | 2 | A0, A1 | A0: 4×gold_ingot, 1×apple<br>A1: 4×gold_ingot | 300* |
| 2 | bread_rabbit_stew_partial_plan | 1×bread + 1×rabbit_stew | 2 | A0, A1 | A0: 1×bowl<br>A1: — | 300* |
| 3 | bread_cake_partial_plan | 1×bread + 1×cake | 2 | A0, A1 | A0: 2×milk_bucket<br>A1: 1×milk_bucket, 1×egg | 300* |
| 4 | bread_baked_potato_partial_plan | 1×bread + 1×baked_potato | 2 | A0, A1 | A0: 1×coal<br>A1: — | 300* |
| 5 | bread_cooked_beef_partial_plan | 1×bread + 1×cooked_beef | 2 | A0, A1 | A0: 1×coal<br>A1: — | 300* |
| 6 | golden_apple_rabbit_stew_partial_plan | 1×golden_apple + 1×rabbit_stew | 2 | A0, A1 | A0: 4×gold_ingot, 1×apple<br>A1: 4×gold_ingot, 1×bowl | 300* |
| 7 | golden_apple_cake_partial_plan | 1×golden_apple + 1×cake | 2 | A0, A1 | A0: 4×gold_ingot, 1×apple, 2×milk_bucket<br>A1: 4×gold_ingot, 1×milk_bucket, 1×egg | 300* |
| 8 | golden_apple_baked_potato_partial_plan | 1×golden_apple + 1×baked_potato | 2 | A0, A1 | A0: 4×gold_ingot, 1×apple<br>A1: 4×gold_ingot, 1×coal | 300* |
| 9 | golden_apple_cooked_beef_partial_plan | 1×golden_apple + 1×cooked_beef | 2 | A0, A1 | A0: 4×gold_ingot, 1×apple<br>A1: 4×gold_ingot, 1×coal | 300* |
| 10 | rabbit_stew_cake_partial_plan | 1×rabbit_stew + 1×cake | 2 | A0, A1 | A0: 1×bowl, 2×milk_bucket<br>A1: 1×milk_bucket, 1×egg | 300* |
| 11 | rabbit_stew_baked_potato_partial_plan | 1×rabbit_stew + 1×baked_potato | 2 | A0, A1 | A0: 1×bowl<br>A1: 1×coal | 300* |
| 12 | rabbit_stew_cooked_beef_partial_plan | 1×rabbit_stew + 1×cooked_beef | 2 | A0, A1 | A0: 1×bowl<br>A1: 1×coal | 300* |
| 13 | cake_baked_potato_partial_plan | 1×cake + 1×baked_potato | 2 | A0, A1 | A0: 2×milk_bucket, 1×coal<br>A1: 1×milk_bucket, 1×egg | 300* |
| 14 | cake_cooked_beef_partial_plan | 1×cake + 1×cooked_beef | 2 | A0, A1 | A0: 2×milk_bucket, 1×coal<br>A1: 1×milk_bucket, 1×egg | 300* |
| 15 | baked_potato_cooked_beef_partial_plan | 1×baked_potato + 1×cooked_beef | 2 | A0, A1 | A0: 1×coal<br>A1: 1×coal | 300* |


### 3.7 `2_agent_full.json`（15 个）

| # | 任务 ID | 目标食物 | agent | 无配方 agent | 初始物品（按 agent） | 超时 |
|---|---|---|---|---|---|---|
| 1 | bread_golden_apple | 1×bread + 1×golden_apple | 2 | — | A0: 4×gold_ingot, 1×apple<br>A1: 4×gold_ingot | 300* |
| 2 | bread_rabbit_stew | 1×bread + 1×rabbit_stew | 2 | — | A0: 1×bowl<br>A1: — | 300* |
| 3 | bread_cake | 1×bread + 1×cake | 2 | — | A0: 2×milk_bucket<br>A1: 1×milk_bucket, 1×egg | 300* |
| 4 | bread_baked_potato | 1×bread + 1×baked_potato | 2 | — | A0: 1×coal<br>A1: — | 300* |
| 5 | bread_cooked_beef | 1×bread + 1×cooked_beef | 2 | — | A0: 1×coal<br>A1: — | 300* |
| 6 | golden_apple_rabbit_stew | 1×golden_apple + 1×rabbit_stew | 2 | — | A0: 4×gold_ingot, 1×apple<br>A1: 4×gold_ingot, 1×bowl | 300* |
| 7 | golden_apple_cake | 1×golden_apple + 1×cake | 2 | — | A0: 4×gold_ingot, 1×apple, 2×milk_bucket<br>A1: 4×gold_ingot, 1×milk_bucket, 1×egg | 300* |
| 8 | golden_apple_baked_potato | 1×golden_apple + 1×baked_potato | 2 | — | A0: 4×gold_ingot, 1×apple<br>A1: 4×gold_ingot, 1×coal | 300* |
| 9 | golden_apple_cooked_beef | 1×golden_apple + 1×cooked_beef | 2 | — | A0: 4×gold_ingot, 1×apple<br>A1: 4×gold_ingot, 1×coal | 300* |
| 10 | rabbit_stew_cake | 1×rabbit_stew + 1×cake | 2 | — | A0: 1×bowl, 2×milk_bucket<br>A1: 1×milk_bucket, 1×egg | 300* |
| 11 | rabbit_stew_baked_potato | 1×rabbit_stew + 1×baked_potato | 2 | — | A0: 1×bowl<br>A1: 1×coal | 300* |
| 12 | rabbit_stew_cooked_beef | 1×rabbit_stew + 1×cooked_beef | 2 | — | A0: 1×bowl<br>A1: 1×coal | 300* |
| 13 | cake_baked_potato | 1×cake + 1×baked_potato | 2 | — | A0: 2×milk_bucket, 1×coal<br>A1: 1×milk_bucket, 1×egg | 300* |
| 14 | cake_cooked_beef | 1×cake + 1×cooked_beef | 2 | — | A0: 2×milk_bucket, 1×coal<br>A1: 1×milk_bucket, 1×egg | 300* |
| 15 | baked_potato_cooked_beef | 1×baked_potato + 1×cooked_beef | 2 | — | A0: 1×coal<br>A1: 1×coal | 300* |


### 3.8 `2_agent_hells_kitchen.json`（6 个）

| # | 任务 ID | 目标食物 | agent | 无配方 agent | 初始物品（按 agent） | 超时 |
|---|---|---|---|---|---|---|
| 1 | bread_golden_apple_hells_kitchen | A0: bread; A1: golden_apple | 2 | 各自只有对方食物的配方 | A0: 5×gold_ingot<br>A1: 5×gold_ingot, 1×apple | 300 |
| 2 | golden_apple_rabbit_stew_hells_kitchen | A0: golden_apple; A1: rabbit_stew | 2 | 各自只有对方食物的配方 | A0: 5×gold_ingot, 1×bowl<br>A1: 5×gold_ingot, 1×apple | 300 |
| 3 | bread_cake_hells_kitchen | A0: bread; A1: cake | 2 | 各自只有对方食物的配方 | A0: 2×milk_bucket<br>A1: 2×milk_bucket, 1×egg | 300 |
| 4 | baked_potato_golden_apple_hells_kitchen | A0: baked_potato; A1: golden_apple | 2 | 各自只有对方食物的配方 | A0: 1×coal, 5×gold_ingot, 1×apple<br>A1: 1×coal, 5×gold_ingot | 300 |
| 5 | baked_potato_cake_hells_kitchen | A0: baked_potato; A1: cake | 2 | 各自只有对方食物的配方 | A0: 5×coal, 2×milk_bucket, 1×egg<br>A1: 5×coal, 2×milk_bucket | 300 |
| 6 | cooked_beef_golden_apple_hells_kitchen | A0: cooked_beef; A1: golden_apple | 2 | 各自只有对方食物的配方 | A0: 5×gold_ingot, 5×coal<br>A1: 5×gold_ingot, 1×apple, 5×coal | 300 |


### 3.9 `2_agent_hells_kitchen_full.json`（12 个）

| # | 任务 ID | 目标食物 | agent | 无配方 agent | 初始物品（按 agent） | 超时 |
|---|---|---|---|---|---|---|
| 1 | golden_apple_bread_hells_kitchen | A0: golden_apple; A1: bread | 2 | 各自只有对方食物的配方 | A0: 4×gold_ingot, 1×apple<br>A1: 4×gold_ingot | 300 |
| 2 | golden_apple_cake_hells_kitchen | A0: golden_apple; A1: cake | 2 | 各自只有对方食物的配方 | A0: 4×gold_ingot, 1×apple, 2×milk_bucket<br>A1: 4×gold_ingot, 1×milk_bucket, 1×egg | 300 |
| 3 | golden_apple_rabbit_stew_hells_kitchen | A0: golden_apple; A1: rabbit_stew | 2 | 各自只有对方食物的配方 | A0: 4×gold_ingot, 1×apple<br>A1: 4×gold_ingot, 1×bowl | 300 |
| 4 | golden_apple_baked_potato_hells_kitchen | A0: golden_apple; A1: baked_potato | 2 | 各自只有对方食物的配方 | A0: 4×gold_ingot, 1×apple<br>A1: 4×gold_ingot, 1×coal | 300 |
| 5 | golden_apple_cooked_beef_hells_kitchen | A0: golden_apple; A1: cooked_beef | 2 | 各自只有对方食物的配方 | A0: 4×gold_ingot, 1×apple<br>A1: 4×gold_ingot, 1×coal | 300 |
| 6 | bread_cake_hells_kitchen | A0: bread; A1: cake | 2 | 各自只有对方食物的配方 | A0: 2×milk_bucket<br>A1: 1×milk_bucket, 1×egg | 300 |
| 7 | cake_rabbit_stew_hells_kitchen | A0: cake; A1: rabbit_stew | 2 | 各自只有对方食物的配方 | A0: 2×milk_bucket, 1×bowl<br>A1: 1×milk_bucket, 1×egg | 300 |
| 8 | cake_baked_potato_hells_kitchen | A0: cake; A1: baked_potato | 2 | 各自只有对方食物的配方 | A0: 2×milk_bucket, 1×coal<br>A1: 1×milk_bucket, 1×egg | 300 |
| 9 | cake_cooked_beef_hells_kitchen | A0: cake; A1: cooked_beef | 2 | 各自只有对方食物的配方 | A0: 2×milk_bucket, 1×coal<br>A1: 1×milk_bucket, 1×egg | 300 |
| 10 | rabbit_stew_baked_potato_hells_kitchen | A0: rabbit_stew; A1: baked_potato | 2 | 各自只有对方食物的配方 | A0: 1×bowl<br>A1: 1×coal | 300 |
| 11 | rabbit_stew_cooked_beef_hells_kitchen | A0: rabbit_stew; A1: cooked_beef | 2 | 各自只有对方食物的配方 | A0: 1×bowl<br>A1: 1×coal | 300 |
| 12 | baked_potato_cooked_beef_hells_kitchen | A0: baked_potato; A1: cooked_beef | 2 | 各自只有对方食物的配方 | A0: 1×coal<br>A1: 1×coal | 300 |


### 3.10 `3_agent.json`（6 个）

| # | 任务 ID | 目标食物 | agent | 无配方 agent | 初始物品（按 agent） | 超时 |
|---|---|---|---|---|---|---|
| 1 | 2_1_bread_1_golden_apple | 1×golden_apple + 1×bread | 3 | — | A0: 3×gold_ingot<br>A1: 3×gold_ingot, 1×apple<br>A2: 3×gold_ingot | 500 |
| 2 | 2_1_golden_apple_1_rabbit_stew | 1×golden_apple + 1×rabbit_stew | 3 | — | A0: 3×gold_ingot<br>A1: 3×gold_ingot, 1×apple<br>A2: 3×gold_ingot, 1×bowl | 500 |
| 3 | 2_1_bread_1_cake | 1×cake + 1×bread | 3 | — | A0: 2×milk_bucket<br>A1: 2×milk_bucket, 1×egg<br>A2: 2×milk_bucket | 500 |
| 4 | 2_1_baked_potato_1_golden_apple | 1×baked_potato + 1×golden_apple | 3 | — | A0: 3×coal, 3×gold_ingot<br>A1: 3×coal, 3×gold_ingot<br>A2: 3×coal, 3×gold_ingot, 1×apple | 500 |
| 5 | 2_1_baked_potato_1_cake | 1×baked_potato + 1×cake | 3 | — | A0: 3×coal, 2×milk_bucket<br>A1: 3×coal, 2×milk_bucket<br>A2: 3×coal, 2×milk_bucket, 1×egg | 500 |
| 6 | 2_1_cooked_beef_1_golden_apple | 1×golden_apple + 1×cooked_beef | 3 | — | A0: 3×gold_ingot, 3×coal<br>A1: 3×gold_ingot, 1×apple, 3×coal<br>A2: 3×gold_ingot, 3×coal | 500 |


### 3.11 `3_agent_long_timeout.json`（6 个）

| # | 任务 ID | 目标食物 | agent | 无配方 agent | 初始物品（按 agent） | 超时 |
|---|---|---|---|---|---|---|
| 1 | 2_1_bread_1_golden_apple | 1×golden_apple + 1×bread | 3 | — | A0: 3×gold_ingot<br>A1: 3×gold_ingot, 1×apple<br>A2: 3×gold_ingot | 1500 |
| 2 | 2_1_golden_apple_1_rabbit_stew | 1×golden_apple + 1×rabbit_stew | 3 | — | A0: 3×gold_ingot<br>A1: 3×gold_ingot, 1×apple<br>A2: 3×gold_ingot, 1×bowl | 1500 |
| 3 | 2_1_bread_1_cake | 1×cake + 1×bread | 3 | — | A0: 2×milk_bucket<br>A1: 2×milk_bucket, 1×egg<br>A2: 2×milk_bucket | 1500 |
| 4 | 2_1_baked_potato_1_golden_apple | 1×baked_potato + 1×golden_apple | 3 | — | A0: 3×coal, 3×gold_ingot<br>A1: 3×coal, 3×gold_ingot<br>A2: 3×coal, 3×gold_ingot, 1×apple | 1500 |
| 5 | 2_1_baked_potato_1_cake | 1×baked_potato + 1×cake | 3 | — | A0: 3×coal, 2×milk_bucket<br>A1: 3×coal, 2×milk_bucket<br>A2: 3×coal, 2×milk_bucket, 1×egg | 1500 |
| 6 | 2_1_cooked_beef_1_golden_apple | 1×golden_apple + 1×cooked_beef | 3 | — | A0: 3×gold_ingot, 3×coal<br>A1: 3×gold_ingot, 1×apple, 3×coal<br>A2: 3×gold_ingot, 3×coal | 1500 |


### 3.12 `4_agent.json`（6 个）

| # | 任务 ID | 目标食物 | agent | 无配方 agent | 初始物品（按 agent） | 超时 |
|---|---|---|---|---|---|---|
| 1 | 2_1_bread_1_golden_apple | 1×golden_apple + 1×bread | 4 | — | A0: 2×gold_ingot<br>A1: 2×gold_ingot, 1×apple<br>A2: 2×gold_ingot<br>A3: 2×gold_ingot | 500 |
| 2 | 2_1_golden_apple_1_rabbit_stew | 1×golden_apple + 1×rabbit_stew | 4 | — | A0: 2×gold_ingot<br>A1: 2×gold_ingot, 1×apple<br>A2: 2×gold_ingot, 1×bowl<br>A3: 2×gold_ingot | 500 |
| 3 | 2_1_bread_1_cake | 1×cake + 1×bread | 4 | — | A0: 1×milk_bucket<br>A1: 1×milk_bucket<br>A2: 1×milk_bucket<br>A3: 1×egg | 500 |
| 4 | 2_1_baked_potato_1_golden_apple | 1×baked_potato + 1×golden_apple | 4 | — | A0: 3×coal, 2×gold_ingot<br>A1: 3×coal, 2×gold_ingot<br>A2: 3×coal, 2×gold_ingot, 1×apple<br>A3: 3×coal, 2×gold_ingot | 500 |
| 5 | 2_1_baked_potato_1_cake | 1×baked_potato + 1×cake | 4 | — | A0: 3×coal, 1×milk_bucket<br>A1: 3×coal, 1×milk_bucket<br>A2: 3×coal, 1×milk_bucket<br>A3: 3×coal, 1×egg | 500 |
| 6 | 2_1_cooked_beef_1_golden_apple | 1×golden_apple + 1×cooked_beef | 4 | — | A0: 2×gold_ingot, 3×coal<br>A1: 2×gold_ingot, 1×apple, 3×coal<br>A2: 2×gold_ingot, 3×coal<br>A3: 2×gold_ingot, 3×coal | 500 |


### 3.13 `4_agent_long_timeout.json`（6 个）

| # | 任务 ID | 目标食物 | agent | 无配方 agent | 初始物品（按 agent） | 超时 |
|---|---|---|---|---|---|---|
| 1 | 2_1_bread_1_golden_apple | 1×golden_apple + 1×bread | 4 | — | A0: 2×gold_ingot<br>A1: 2×gold_ingot, 1×apple<br>A2: 2×gold_ingot<br>A3: 2×gold_ingot | 1500 |
| 2 | 2_1_golden_apple_1_rabbit_stew | 1×golden_apple + 1×rabbit_stew | 4 | — | A0: 2×gold_ingot<br>A1: 2×gold_ingot, 1×apple<br>A2: 2×gold_ingot, 1×bowl<br>A3: 2×gold_ingot | 1500 |
| 3 | 2_1_bread_1_cake | 1×cake + 1×bread | 4 | — | A0: 1×milk_bucket<br>A1: 1×milk_bucket<br>A2: 1×milk_bucket<br>A3: 1×egg | 1500 |
| 4 | 2_1_baked_potato_1_golden_apple | 1×baked_potato + 1×golden_apple | 4 | — | A0: 3×coal, 2×gold_ingot<br>A1: 3×coal, 2×gold_ingot<br>A2: 3×coal, 2×gold_ingot, 1×apple<br>A3: 3×coal, 2×gold_ingot | 1500 |
| 5 | 2_1_baked_potato_1_cake | 1×baked_potato + 1×cake | 4 | — | A0: 3×coal, 1×milk_bucket<br>A1: 3×coal, 1×milk_bucket<br>A2: 3×coal, 1×milk_bucket<br>A3: 3×coal, 1×egg | 1500 |
| 6 | 2_1_cooked_beef_1_golden_apple | 1×golden_apple + 1×cooked_beef | 4 | — | A0: 2×gold_ingot, 3×coal<br>A1: 2×gold_ingot, 1×apple, 3×coal<br>A2: 2×gold_ingot, 3×coal<br>A3: 2×gold_ingot, 3×coal | 1500 |


### 3.14 `5_agent.json`（6 个）

| # | 任务 ID | 目标食物 | agent | 无配方 agent | 初始物品（按 agent） | 超时 |
|---|---|---|---|---|---|---|
| 1 | 2_1_bread_1_golden_apple | 1×golden_apple + 1×bread | 5 | — | A0: 2×gold_ingot<br>A1: 2×gold_ingot<br>A2: 2×gold_ingot<br>A3: 2×gold_ingot<br>A4: 1×apple | 500 |
| 2 | 2_1_golden_apple_1_rabbit_stew | 1×golden_apple + 1×rabbit_stew | 5 | — | A0: 2×gold_ingot<br>A1: 2×gold_ingot, 1×apple<br>A2: 2×gold_ingot, 1×bowl<br>A3: 2×gold_ingot<br>A4: 1×apple | 500 |
| 3 | 2_1_bread_1_cake | 1×cake + 1×bread | 5 | — | A0: 1×milk_bucket<br>A1: 1×milk_bucket, 1×egg<br>A2: 1×milk_bucket<br>A3: 1×egg<br>A4: 1×egg | 500 |
| 4 | 2_1_baked_potato_1_golden_apple | 1×baked_potato + 1×golden_apple | 5 | — | A0: 2×coal, 2×gold_ingot<br>A1: 2×coal, 2×gold_ingot<br>A2: 2×coal, 2×gold_ingot<br>A3: 2×coal, 2×gold_ingot<br>A4: 2×coal, 1×apple | 500 |
| 5 | 2_1_baked_potato_1_cake | 1×baked_potato + 1×cake | 5 | — | A0: 2×coal, 1×milk_bucket<br>A1: 2×coal, 1×milk_bucket<br>A2: 2×coal, 1×milk_bucket<br>A3: 2×coal, 1×egg<br>A4: 2×coal, 1×egg | 500 |
| 6 | 2_1_cooked_beef_1_golden_apple | 1×golden_apple + 1×cooked_beef | 5 | — | A0: 2×gold_ingot, 2×coal<br>A1: 2×gold_ingot, 2×coal<br>A2: 2×gold_ingot, 2×coal<br>A3: 2×gold_ingot, 2×coal<br>A4: 1×apple, 2×coal | 500 |


### 3.15 `5_agent_long_timeout.json`（6 个）

| # | 任务 ID | 目标食物 | agent | 无配方 agent | 初始物品（按 agent） | 超时 |
|---|---|---|---|---|---|---|
| 1 | 2_1_bread_1_golden_apple | 1×golden_apple + 1×bread | 5 | — | A0: 2×gold_ingot<br>A1: 2×gold_ingot<br>A2: 2×gold_ingot<br>A3: 2×gold_ingot<br>A4: 1×apple | 1500 |
| 2 | 2_1_golden_apple_1_rabbit_stew | 1×golden_apple + 1×rabbit_stew | 5 | — | A0: 2×gold_ingot<br>A1: 2×gold_ingot, 1×apple<br>A2: 2×gold_ingot, 1×bowl<br>A3: 2×gold_ingot<br>A4: 1×apple | 11500 |
| 3 | 2_1_bread_1_cake | 1×cake + 1×bread | 5 | — | A0: 1×milk_bucket<br>A1: 1×milk_bucket, 1×egg<br>A2: 1×milk_bucket<br>A3: 1×egg<br>A4: 1×egg | 1500 |
| 4 | 2_1_baked_potato_1_golden_apple | 1×baked_potato + 1×golden_apple | 5 | — | A0: 2×coal, 2×gold_ingot<br>A1: 2×coal, 2×gold_ingot<br>A2: 2×coal, 2×gold_ingot<br>A3: 2×coal, 2×gold_ingot<br>A4: 2×coal, 1×apple | 1500 |
| 5 | 2_1_baked_potato_1_cake | 1×baked_potato + 1×cake | 5 | — | A0: 2×coal, 1×milk_bucket<br>A1: 2×coal, 1×milk_bucket<br>A2: 2×coal, 1×milk_bucket<br>A3: 2×coal, 1×egg<br>A4: 2×coal, 1×egg | 1500 |
| 6 | 2_1_cooked_beef_1_golden_apple | 1×golden_apple + 1×cooked_beef | 5 | — | A0: 2×gold_ingot, 2×coal<br>A1: 2×gold_ingot, 2×coal<br>A2: 2×gold_ingot, 2×coal<br>A3: 2×gold_ingot, 2×coal<br>A4: 1×apple, 2×coal | 1500 |


## 4. 建造任务（construction）
共 120 个：2/3/4/5 agent 各 30 个。各组的蓝图**不完全相同**：120 个任务共用到 84 个不同的蓝图 ID，其中部分 ID 在不同文件里同名但内容不同，因此下面按文件分别列出。蓝图是程序生成的房屋，坐标是世界绝对坐标；初始化时会清空蓝图区域，并把所有 agent 传送到第 1 层起点。agent 拿到的目标文本只有 `Make a house with the blueprint`，蓝图内容要通过 `!checkBlueprint` / `!checkBlueprintLevel` 查询，这些命令会告诉 agent 哪些坐标需要放置、拆除或替换什么方块。
任务 ID 的命名规则：`materials_<材料复杂度>_rooms_<房间复杂度>_window_<窗户样式>_carpet_<地毯样式>_variant_<变体编号>`。数字越大越复杂；超时随房间复杂度增加（600 / 900 / 1200 秒）。
每个 agent 的初始背包里都有 1 把 `diamond_pickaxe`，外加按人数大致平分的建筑材料。「发放材料是否充足」一列核对的是：全部 agent 的材料合计，够不够放完蓝图中的所有非空气方块。

### 4.1 `2_agents_distributed_tasks.json`（30 个）

| # | 任务 ID | 尺寸（X×Z×层） | 需放置方块数 | 方块构成 | 第 1 层起点 | 发放材料是否充足 | 超时 |
|---|---|---|---|---|---|---|---|
| 1 | materials_0_rooms_0_window_1_carpet_1_variant_2 | 15×15×15 | 438 | 182×stone, 81×glass, 158×terracotta, 10×dark_oak_door, 2×lime_carpet, 3×light_blue_carpet, 2×blue_carpet | 148, -60, -170 | 充足 | 600 |
| 2 | materials_0_rooms_0_window_1_carpet_0_variant_3 | 15×15×15 | 520 | 304×stone, 54×glass, 154×terracotta, 8×dark_oak_door | 148, -60, -170 | 充足 | 600 |
| 3 | materials_0_rooms_0_window_0_carpet_0_variant_1 | 15×15×15 | 487 | 308×stone, 167×terracotta, 12×dark_oak_door | 148, -60, -170 | 充足 | 600 |
| 4 | materials_0_rooms_1_window_1_carpet_1_variant_1 | 15×15×15 | 792 | 471×stone, 219×terracotta, 10×dark_oak_door, 71×glass, 7×light_blue_carpet, 5×cyan_carpet, 7×lime_carpet, 2×blue_carpet | 148, -60, -170 | 充足 | 900 |
| 5 | materials_0_rooms_1_window_0_carpet_1_variant_2 | 15×15×15 | 733 | 511×stone, 188×terracotta, 10×dark_oak_door, 8×light_blue_carpet, 6×cyan_carpet, 7×lime_carpet, 3×blue_carpet | 148, -60, -170 | 充足 | 900 |
| 6 | materials_0_rooms_1_window_0_carpet_0_variant_1 | 15×15×15 | 654 | 472×stone, 176×terracotta, 6×dark_oak_door | 148, -60, -170 | 充足 | 900 |
| 7 | materials_0_rooms_2_window_0_carpet_0_variant_3 | 20×20×20 | 1054 | 621×stone, 418×terracotta, 15×dark_oak_door | 148, -60, -170 | 充足 | 1200 |
| 8 | materials_0_rooms_2_window_1_carpet_0_variant_1 | 20×20×20 | 1012 | 461×stone, 98×glass, 435×terracotta, 18×dark_oak_door | 148, -60, -170 | 充足 | 1200 |
| 9 | materials_0_rooms_2_window_0_carpet_1_variant_3 | 20×20×20 | 923 | 535×stone, 359×terracotta, 4×cyan_carpet, 5×blue_carpet, 16×dark_oak_door, 3×light_blue_carpet, 1×lime_carpet | 148, -60, -170 | 充足 | 1200 |
| 10 | materials_1_rooms_0_window_0_carpet_1_variant_4 | 15×15×15 | 464 | 232×stone, 168×terracotta, 47×quartz_block, 1×light_blue_carpet, 4×cyan_carpet, 8×dark_oak_door, 3×lime_carpet, 1×blue_carpet | 148, -60, -170 | 充足 | 600 |
| 11 | materials_1_rooms_0_window_0_carpet_0_variant_1 | 15×15×15 | 549 | 375×stone, 164×quartz_block, 10×dark_oak_door | 148, -60, -170 | 充足 | 600 |
| 12 | materials_1_rooms_0_window_1_carpet_0_variant_3 | 15×15×15 | 547 | 357×stone, 117×terracotta, 63×glass, 10×dark_oak_door | 148, -60, -170 | 充足 | 600 |
| 13 | materials_1_rooms_1_window_1_carpet_1_variant_4 | 15×15×15 | 752 | 448×stone, 88×quartz_block, 127×terracotta, 12×dark_oak_door, 63×glass, 3×light_blue_carpet, 7×lime_carpet, 2×cyan_carpet, 2×blue_carpet | 148, -60, -170 | 充足 | 900 |
| 14 | materials_1_rooms_1_window_0_carpet_0_variant_3 | 15×15×15 | 716 | 282×stone, 127×quartz_block, 297×terracotta, 10×dark_oak_door | 148, -60, -170 | 充足 | 900 |
| 15 | materials_1_rooms_1_window_0_carpet_0_variant_1 | 15×15×15 | 795 | 368×stone, 289×quartz_block, 12×dark_oak_door, 126×terracotta | 148, -60, -170 | 充足 | 900 |
| 16 | materials_1_rooms_2_window_1_carpet_1_variant_1 | 20×20×20 | 1135 | 521×stone, 146×glass, 274×quartz_block, 150×terracotta, 13×light_blue_carpet, 6×cyan_carpet, 16×dark_oak_door, 4×lime_carpet, 5×blue_carpet | 148, -60, -170 | 充足 | 1200 |
| 17 | materials_1_rooms_2_window_0_carpet_1_variant_3 | 20×20×20 | 1016 | 392×stone, 278×quartz_block, 312×terracotta, 12×dark_oak_door, 6×lime_carpet, 5×blue_carpet, 7×cyan_carpet, 4×light_blue_carpet | 148, -60, -170 | 充足 | 1200 |
| 18 | materials_1_rooms_2_window_0_carpet_1_variant_1 | 20×20×20 | 949 | 547×stone, 92×terracotta, 287×quartz_block, 14×dark_oak_door, 2×light_blue_carpet, 3×cyan_carpet, 2×blue_carpet, 2×lime_carpet | 148, -60, -170 | 充足 | 1200 |
| 19 | materials_2_rooms_0_window_1_carpet_0_variant_2 | 15×15×15 | 506 | 287×stone, 55×quartz_block, 35×copper_block, 83×terracotta, 38×glass, 8×dark_oak_door | 148, -60, -170 | 充足 | 600 |
| 20 | materials_2_rooms_0_window_1_carpet_0_variant_0 | 15×15×15 | 584 | 182×stone, 111×glass, 214×quartz_block, 69×copper_block, 8×dark_oak_door | 148, -60, -170 | 充足 | 600 |
| 21 | materials_2_rooms_0_window_0_carpet_1_variant_4 | 15×15×15 | 597 | 163×stone, 277×copper_block, 134×quartz_block, 8×dark_oak_door, 1×blue_carpet, 5×light_blue_carpet, 7×lime_carpet, 2×cyan_carpet | 148, -60, -170 | 充足 | 600 |
| 22 | materials_2_rooms_1_window_0_carpet_0_variant_2 | 15×15×15 | 654 | 383×stone, 259×quartz_block, 12×dark_oak_door | 148, -60, -170 | 充足 | 900 |
| 23 | materials_2_rooms_1_window_1_carpet_0_variant_3 | 15×15×15 | 701 | 248×stone, 104×copper_block, 145×quartz_block, 141×terracotta, 53×glass, 10×dark_oak_door | 148, -60, -170 | 充足 | 900 |
| 24 | materials_2_rooms_1_window_0_carpet_0_variant_1 | 15×15×15 | 605 | 343×stone, 48×quartz_block, 12×dark_oak_door, 144×copper_block, 58×terracotta | 148, -60, -170 | 充足 | 900 |
| 25 | materials_2_rooms_2_window_0_carpet_0_variant_1 | 20×20×20 | 1038 | 589×stone, 237×copper_block, 43×quartz_block, 10×dark_oak_door, 159×terracotta | 148, -60, -170 | 充足 | 1200 |
| 26 | materials_2_rooms_2_window_1_carpet_0_variant_1 | 20×20×20 | 1169 | 622×stone, 165×copper_block, 10×dark_oak_door, 64×glass, 170×quartz_block, 138×terracotta | 148, -60, -170 | 充足 | 1200 |
| 27 | materials_2_rooms_2_window_0_carpet_1_variant_3 | 20×20×20 | 1117 | 563×stone, 97×copper_block, 179×quartz_block, 243×terracotta, 4×light_blue_carpet, 7×lime_carpet, 16×dark_oak_door, 4×blue_carpet, 4×cyan_carpet | 148, -60, -170 | 充足 | 1200 |
| 28 | materials_0_rooms_0_window_0_carpet_0_variant_2 | 15×15×15 | 464 | 400×stone, 54×terracotta, 10×dark_oak_door | 148, -60, -170 | 充足 | 600 |
| 29 | materials_0_rooms_0_window_0_carpet_0_variant_3 | 15×15×15 | 685 | 504×stone, 171×terracotta, 10×dark_oak_door | 148, -60, -170 | 充足 | 600 |
| 30 | materials_1_rooms_0_window_0_carpet_0_variant_3 | 15×15×15 | 566 | 163×stone, 310×quartz_block, 85×terracotta, 8×dark_oak_door | 148, -60, -170 | 充足 | 600 |


### 4.2 `3_agents_distributed_tasks.json`（30 个）

| # | 任务 ID | 尺寸（X×Z×层） | 需放置方块数 | 方块构成 | 第 1 层起点 | 发放材料是否充足 | 超时 |
|---|---|---|---|---|---|---|---|
| 1 | materials_0_rooms_0_window_0_carpet_1_variant_1 | 15×15×15 | 676 | 532×stone, 112×terracotta, 12×dark_oak_door, 10×blue_carpet, 4×cyan_carpet, 4×light_blue_carpet, 2×lime_carpet | 148, -60, -170 | 充足 | 600 |
| 2 | materials_0_rooms_0_window_1_carpet_0_variant_3 | 15×15×15 | 507 | 196×stone, 118×glass, 183×terracotta, 10×dark_oak_door | 148, -60, -170 | 充足 | 600 |
| 3 | materials_0_rooms_0_window_0_carpet_0_variant_1 | 15×15×15 | 436 | 326×stone, 102×terracotta, 8×dark_oak_door | 148, -60, -170 | 充足 | 600 |
| 4 | materials_0_rooms_1_window_1_carpet_1_variant_3 | 15×15×15 | 684 | 362×stone, 96×glass, 192×terracotta, 12×dark_oak_door, 6×blue_carpet, 7×light_blue_carpet, 7×lime_carpet, 2×cyan_carpet | 148, -60, -170 | 充足 | 900 |
| 5 | materials_0_rooms_1_window_0_carpet_1_variant_2 | 15×15×15 | 867 | 453×stone, 377×terracotta, 13×dark_oak_door, 8×lime_carpet, 3×cyan_carpet, 3×blue_carpet, 10×light_blue_carpet | 148, -60, -170 | 充足 | 900 |
| 6 | materials_0_rooms_1_window_0_carpet_1_variant_1 | 15×15×15 | 671 | 494×stone, 148×terracotta, 6×dark_oak_door, 6×light_blue_carpet, 7×blue_carpet, 6×lime_carpet, 4×cyan_carpet | 148, -60, -170 | 充足 | 900 |
| 7 | materials_0_rooms_2_window_0_carpet_0_variant_3 | 20×20×20 | 1135 | 782×stone, 337×terracotta, 16×dark_oak_door | 148, -60, -170 | 充足 | 1200 |
| 8 | materials_0_rooms_2_window_0_carpet_0_variant_1 | 20×20×20 | 945 | 797×stone, 138×terracotta, 10×dark_oak_door | 148, -60, -170 | 充足 | 1200 |
| 9 | materials_0_rooms_2_window_1_carpet_1_variant_3 | 20×20×20 | 1150 | 438×stone, 588×terracotta, 12×dark_oak_door, 78×glass, 10×cyan_carpet, 11×lime_carpet, 6×blue_carpet, 7×light_blue_carpet | 148, -60, -170 | 充足 | 1200 |
| 10 | materials_1_rooms_0_window_0_carpet_1_variant_2 | 15×15×15 | 470 | 337×stone, 71×terracotta, 8×dark_oak_door, 43×quartz_block, 1×light_blue_carpet, 4×blue_carpet, 6×cyan_carpet | 148, -60, -170 | 充足 | 600 |
| 11 | materials_1_rooms_0_window_1_carpet_1_variant_1 | 15×15×15 | 516 | 163×stone, 114×terracotta, 189×quartz_block, 38×glass, 12×dark_oak_door | 148, -60, -170 | 充足 | 600 |
| 12 | materials_1_rooms_0_window_0_carpet_0_variant_4 | 15×15×15 | 639 | 163×stone, 325×terracotta, 143×quartz_block, 8×dark_oak_door | 148, -60, -170 | 充足 | 600 |
| 13 | materials_1_rooms_1_window_0_carpet_0_variant_0 | 15×15×15 | 508 | 194×stone, 229×terracotta, 75×quartz_block, 10×dark_oak_door | 148, -60, -170 | 充足 | 900 |
| 14 | materials_1_rooms_1_window_1_carpet_1_variant_1 | 15×15×15 | 826 | 235×stone, 143×quartz_block, 294×terracotta, 14×dark_oak_door, 123×glass, 3×cyan_carpet, 7×light_blue_carpet, 3×lime_carpet, 4×blue_carpet | 148, -60, -170 | 充足 | 900 |
| 15 | materials_1_rooms_1_window_0_carpet_0_variant_2 | 15×15×15 | 763 | 398×stone, 50×quartz_block, 12×dark_oak_door, 303×terracotta | 148, -60, -170 | 充足 | 900 |
| 16 | materials_1_rooms_2_window_1_carpet_1_variant_1 | 20×20×20 | 1233 | 569×stone, 487×terracotta, 77×glass, 16×dark_oak_door, 11×blue_carpet, 10×cyan_carpet, 10×light_blue_carpet, 8×lime_carpet, 45×quartz_block | 148, -60, -170 | 充足 | 1200 |
| 17 | materials_1_rooms_2_window_0_carpet_1_variant_3 | 20×20×20 | 1248 | 692×stone, 295×terracotta, 211×quartz_block, 14×dark_oak_door, 14×cyan_carpet, 9×blue_carpet, 7×lime_carpet, 6×light_blue_carpet | 148, -60, -170 | 充足 | 1200 |
| 18 | materials_1_rooms_2_window_1_carpet_0_variant_3 | 20×20×20 | 902 | 531×stone, 138×glass, 152×quartz_block, 71×terracotta, 10×dark_oak_door | 148, -60, -170 | 充足 | 1200 |
| 19 | materials_2_rooms_0_window_1_carpet_1_variant_2 | 15×15×15 | 609 | 379×stone, 62×quartz_block, 65×copper_block, 10×dark_oak_door, 76×glass, 5×cyan_carpet, 2×lime_carpet, 3×light_blue_carpet, 7×blue_carpet | 148, -60, -170 | 充足 | 600 |
| 20 | materials_2_rooms_0_window_1_carpet_0_variant_2 | 15×15×15 | 706 | 356×stone, 142×copper_block, 10×dark_oak_door, 54×glass, 144×terracotta | 148, -60, -170 | 充足 | 600 |
| 21 | materials_2_rooms_0_window_1_carpet_1_variant_3 | 15×15×15 | 467 | 205×stone, 106×copper_block, 85×terracotta, 10×dark_oak_door, 53×glass, 2×cyan_carpet, 3×light_blue_carpet, 2×blue_carpet, 1×lime_carpet | 148, -60, -170 | 充足 | 600 |
| 22 | materials_2_rooms_1_window_0_carpet_0_variant_4 | 15×15×15 | 749 | 164×stone, 80×terracotta, 431×quartz_block, 8×dark_oak_door, 66×copper_block | 148, -60, -170 | 充足 | 900 |
| 23 | materials_2_rooms_1_window_1_carpet_0_variant_4 | 15×15×15 | 720 | 191×stone, 131×glass, 130×quartz_block, 258×terracotta, 10×dark_oak_door | 148, -60, -170 | 充足 | 900 |
| 24 | materials_2_rooms_1_window_1_carpet_1_variant_4 | 15×15×15 | 793 | 351×stone, 294×terracotta, 12×dark_oak_door, 44×glass, 4×lime_carpet, 7×blue_carpet, 72×quartz_block, 5×light_blue_carpet, 4×cyan_carpet | 148, -60, -170 | 充足 | 900 |
| 25 | materials_2_rooms_2_window_1_carpet_1_variant_3 | 20×20×20 | 1034 | 457×stone, 151×terracotta, 137×quartz_block, 89×glass, 16×dark_oak_door, 161×copper_block, 6×light_blue_carpet, 3×lime_carpet, 7×cyan_carpet, 7×blue_carpet | 148, -60, -170 | 充足 | 1200 |
| 26 | materials_2_rooms_2_window_0_carpet_0_variant_1 | 20×20×20 | 1083 | 393×stone, 195×terracotta, 384×copper_block, 14×dark_oak_door, 97×quartz_block | 148, -60, -170 | 充足 | 1200 |
| 27 | materials_2_rooms_2_window_0_carpet_1_variant_1 | 20×20×20 | 1217 | 480×stone, 260×terracotta, 273×copper_block, 13×dark_oak_door, 157×quartz_block, 11×cyan_carpet, 6×lime_carpet, 10×blue_carpet, 7×light_blue_carpet | 148, -60, -170 | 充足 | 1200 |
| 28 | materials_0_rooms_0_window_0_carpet_0_variant_4 | 15×15×15 | 664 | 238×stone, 418×terracotta, 8×dark_oak_door | 148, -60, -170 | 充足 | 600 |
| 29 | materials_0_rooms_0_window_0_carpet_0_variant_2 | 15×15×15 | 496 | 179×stone, 313×terracotta, 4×dark_oak_door | 148, -60, -170 | 充足 | 600 |
| 30 | materials_1_rooms_0_window_0_carpet_0_variant_0 | 15×15×15 | 529 | 370×stone, 149×quartz_block, 10×dark_oak_door | 148, -60, -170 | 充足 | 600 |


### 4.3 `4_agents_distributed_tasks.json`（30 个）

| # | 任务 ID | 尺寸（X×Z×层） | 需放置方块数 | 方块构成 | 第 1 层起点 | 发放材料是否充足 | 超时 |
|---|---|---|---|---|---|---|---|
| 1 | materials_0_rooms_0_window_0_carpet_0_variant_2 | 15×15×15 | 494 | 298×stone, 188×terracotta, 8×dark_oak_door | 148, -60, -170 | 充足 | 600 |
| 2 | materials_0_rooms_0_window_1_carpet_0_variant_2 | 15×15×15 | 520 | 267×stone, 180×terracotta, 9×dark_oak_door, 64×glass | 148, -60, -170 | 充足 | 600 |
| 3 | materials_0_rooms_0_window_0_carpet_0_variant_1 | 15×15×15 | 494 | 463×stone, 21×terracotta, 10×dark_oak_door | 148, -60, -170 | 充足 | 600 |
| 4 | materials_0_rooms_1_window_0_carpet_0_variant_1 | 15×15×15 | 687 | 594×stone, 85×terracotta, 8×dark_oak_door | 148, -60, -170 | 充足 | 900 |
| 5 | materials_0_rooms_1_window_0_carpet_1_variant_4 | 15×15×15 | 781 | 459×stone, 290×terracotta, 12×dark_oak_door, 8×cyan_carpet, 7×lime_carpet, 3×light_blue_carpet, 2×blue_carpet | 148, -60, -170 | 充足 | 900 |
| 6 | materials_0_rooms_1_window_0_carpet_1_variant_0 | 15×15×15 | 712 | 415×stone, 266×terracotta, 6×blue_carpet, 3×cyan_carpet, 4×light_blue_carpet, 6×lime_carpet, 12×dark_oak_door | 148, -60, -170 | 充足 | 900 |
| 7 | materials_0_rooms_2_window_1_carpet_0_variant_1 | 20×20×20 | 998 | 668×stone, 163×glass, 151×terracotta, 16×dark_oak_door | 148, -60, -170 | 充足 | 1200 |
| 8 | materials_0_rooms_2_window_1_carpet_1_variant_2 | 20×20×20 | 1388 | 930×stone, 177×glass, 234×terracotta, 10×lime_carpet, 6×blue_carpet, 13×light_blue_carpet, 12×dark_oak_door, 6×cyan_carpet | 148, -60, -170 | 充足 | 1200 |
| 9 | materials_0_rooms_2_window_1_carpet_0_variant_2 | 20×20×20 | 1048 | 710×stone, 180×terracotta, 12×dark_oak_door, 146×glass | 148, -60, -170 | 充足 | 1200 |
| 10 | materials_1_rooms_0_window_1_carpet_0_variant_0 | 15×15×15 | 574 | 383×stone, 92×terracotta, 12×dark_oak_door, 87×glass | 148, -60, -170 | 充足 | 600 |
| 11 | materials_1_rooms_0_window_0_carpet_1_variant_2 | 15×15×15 | 562 | 264×stone, 234×terracotta, 41×quartz_block, 10×dark_oak_door, 4×blue_carpet, 4×cyan_carpet, 2×light_blue_carpet, 3×lime_carpet | 148, -60, -170 | 充足 | 600 |
| 12 | materials_1_rooms_0_window_1_carpet_1_variant_0 | 15×15×15 | 524 | 349×stone, 126×quartz_block, 43×glass, 4×dark_oak_door, 2×lime_carpet | 148, -60, -170 | 充足 | 600 |
| 13 | materials_1_rooms_1_window_0_carpet_0_variant_1 | 15×15×15 | 698 | 485×stone, 201×quartz_block, 12×dark_oak_door | 148, -60, -170 | 充足 | 900 |
| 14 | materials_1_rooms_1_window_0_carpet_0_variant_4 | 15×15×15 | 663 | 345×stone, 217×quartz_block, 14×dark_oak_door, 87×terracotta | 148, -60, -170 | 充足 | 900 |
| 15 | materials_1_rooms_1_window_0_carpet_1_variant_3 | 15×15×15 | 717 | 462×stone, 88×quartz_block, 12×dark_oak_door, 134×terracotta, 4×blue_carpet, 6×cyan_carpet, 6×lime_carpet, 5×light_blue_carpet | 148, -60, -170 | 充足 | 900 |
| 16 | materials_1_rooms_2_window_1_carpet_0_variant_1 | 20×20×20 | 1006 | 568×stone, 88×quartz_block, 12×dark_oak_door, 130×glass, 208×terracotta | 148, -60, -170 | 充足 | 1200 |
| 17 | materials_1_rooms_2_window_1_carpet_0_variant_0 | 20×20×20 | 1346 | 686×stone, 143×glass, 209×quartz_block, 292×terracotta, 16×dark_oak_door | 148, -60, -170 | 充足 | 1200 |
| 18 | materials_1_rooms_2_window_1_carpet_1_variant_1 | 20×20×20 | 1151 | 661×stone, 225×terracotta, 16×dark_oak_door, 92×glass, 127×quartz_block, 6×lime_carpet, 13×blue_carpet, 6×cyan_carpet, 5×light_blue_carpet | 148, -60, -170 | 充足 | 1200 |
| 19 | materials_2_rooms_0_window_0_carpet_1_variant_2 | 15×15×15 | 564 | 200×stone, 57×terracotta, 133×quartz_block, 144×copper_block, 8×dark_oak_door, 5×cyan_carpet, 5×blue_carpet, 7×lime_carpet, 5×light_blue_carpet | 148, -60, -170 | 充足 | 600 |
| 20 | materials_2_rooms_0_window_0_carpet_0_variant_1 | 15×15×15 | 476 | 357×stone, 61×quartz_block, 50×copper_block, 8×dark_oak_door | 148, -60, -170 | 充足 | 600 |
| 21 | materials_2_rooms_0_window_1_carpet_0_variant_4 | 15×15×15 | 376 | 207×stone, 36×glass, 64×copper_block, 59×quartz_block, 10×dark_oak_door | 148, -60, -170 | 充足 | 600 |
| 22 | materials_2_rooms_1_window_0_carpet_0_variant_0 | 15×15×15 | 800 | 348×stone, 369×quartz_block, 12×dark_oak_door, 71×terracotta | 148, -60, -170 | 充足 | 900 |
| 23 | materials_2_rooms_1_window_0_carpet_0_variant_1 | 15×15×15 | 644 | 380×stone, 10×dark_oak_door, 254×terracotta | 148, -60, -170 | 充足 | 900 |
| 24 | materials_2_rooms_1_window_1_carpet_1_variant_3 | 15×15×15 | 624 | 311×stone, 177×copper_block, 53×quartz_block, 12×dark_oak_door, 64×glass, 2×lime_carpet, 2×cyan_carpet, 2×light_blue_carpet, 1×blue_carpet | 148, -60, -170 | 充足 | 900 |
| 25 | materials_2_rooms_2_window_1_carpet_0_variant_4 | 20×20×20 | 921 | 423×stone, 121×glass, 70×copper_block, 101×quartz_block, 192×terracotta, 14×dark_oak_door | 148, -60, -170 | 充足 | 1200 |
| 26 | materials_2_rooms_2_window_1_carpet_1_variant_1 | 20×20×20 | 1257 | 384×stone, 322×copper_block, 16×dark_oak_door, 236×terracotta, 86×glass, 8×cyan_carpet, 9×blue_carpet, 9×lime_carpet, 3×light_blue_carpet, 184×quartz_block | 148, -60, -170 | 充足 | 1200 |
| 27 | materials_2_rooms_2_window_0_carpet_0_variant_1 | 20×20×20 | 1122 | 449×stone, 315×copper_block, 12×dark_oak_door, 346×terracotta | 148, -60, -170 | 充足 | 1200 |
| 28 | materials_0_rooms_0_window_0_carpet_0_variant_3 | 15×15×15 | 651 | 376×stone, 265×terracotta, 10×dark_oak_door | 148, -60, -170 | 充足 | 600 |
| 29 | materials_0_rooms_0_window_0_carpet_0_variant_0 | 15×15×15 | 450 | 442×stone, 8×dark_oak_door | 148, -60, -170 | 充足 | 600 |
| 30 | materials_1_rooms_0_window_0_carpet_0_variant_1 | 15×15×15 | 602 | 346×stone, 244×quartz_block, 12×dark_oak_door | 148, -60, -170 | 充足 | 600 |


### 4.4 `5_agents_distributed_tasks.json`（30 个）

| # | 任务 ID | 尺寸（X×Z×层） | 需放置方块数 | 方块构成 | 第 1 层起点 | 发放材料是否充足 | 超时 |
|---|---|---|---|---|---|---|---|
| 1 | materials_0_rooms_0_window_0_carpet_0_variant_1 | 15×15×15 | 462 | 265×stone, 189×terracotta, 8×dark_oak_door | 148, -60, -170 | 充足 | 600 |
| 2 | materials_0_rooms_0_window_1_carpet_0_variant_1 | 15×15×15 | 559 | 243×stone, 232×terracotta, 10×dark_oak_door, 74×glass | 148, -60, -170 | 充足 | 600 |
| 3 | materials_0_rooms_0_window_1_carpet_0_variant_2 | 15×15×15 | 398 | 208×stone, 67×glass, 115×terracotta, 8×dark_oak_door | 148, -60, -170 | 充足 | 600 |
| 4 | materials_0_rooms_1_window_0_carpet_0_variant_3 | 15×15×15 | 555 | 222×stone, 325×terracotta, 8×dark_oak_door | 148, -60, -170 | 充足 | 900 |
| 5 | materials_0_rooms_1_window_1_carpet_1_variant_1 | 15×15×15 | 648 | 259×stone, 106×glass, 256×terracotta, 7×cyan_carpet, 6×light_blue_carpet, 3×lime_carpet, 3×blue_carpet, 8×dark_oak_door | 148, -60, -170 | 充足 | 900 |
| 6 | materials_0_rooms_1_window_0_carpet_0_variant_4 | 15×15×15 | 594 | 530×stone, 50×terracotta, 14×dark_oak_door | 148, -60, -170 | 充足 | 900 |
| 7 | materials_0_rooms_2_window_0_carpet_0_variant_2 | 20×20×20 | 1341 | 695×stone, 632×terracotta, 14×dark_oak_door | 148, -60, -170 | 充足 | 1200 |
| 8 | materials_0_rooms_2_window_0_carpet_0_variant_3 | 20×20×20 | 1058 | 700×stone, 344×terracotta, 14×dark_oak_door | 148, -60, -170 | 充足 | 1200 |
| 9 | materials_0_rooms_2_window_1_carpet_0_variant_2 | 20×20×20 | 1245 | 587×stone, 578×terracotta, 14×dark_oak_door, 66×glass | 148, -60, -170 | 充足 | 1200 |
| 10 | materials_1_rooms_0_window_1_carpet_0_variant_4 | 15×15×15 | 488 | 237×stone, 74×terracotta, 89×quartz_block, 10×dark_oak_door, 78×glass | 148, -60, -170 | 充足 | 600 |
| 11 | materials_1_rooms_0_window_0_carpet_0_variant_0 | 15×15×15 | 563 | 555×stone, 8×dark_oak_door | 148, -60, -170 | 充足 | 600 |
| 12 | materials_1_rooms_0_window_0_carpet_0_variant_3 | 15×15×15 | 403 | 374×stone, 25×terracotta, 4×dark_oak_door | 148, -60, -170 | 充足 | 600 |
| 13 | materials_1_rooms_1_window_0_carpet_0_variant_4 | 15×15×15 | 660 | 574×stone, 14×dark_oak_door, 72×terracotta | 148, -60, -170 | 充足 | 900 |
| 14 | materials_1_rooms_1_window_1_carpet_1_variant_4 | 15×15×15 | 785 | 162×stone, 191×quartz_block, 319×terracotta, 10×dark_oak_door, 3×blue_carpet, 6×light_blue_carpet, 78×glass, 8×lime_carpet, 8×cyan_carpet | 148, -60, -170 | 充足 | 900 |
| 15 | materials_1_rooms_1_window_1_carpet_0_variant_2 | 15×15×15 | 769 | 312×stone, 155×quartz_block, 264×terracotta, 10×dark_oak_door, 28×glass | 148, -60, -170 | 充足 | 900 |
| 16 | materials_1_rooms_2_window_0_carpet_0_variant_4 | 20×20×20 | 1224 | 496×stone, 504×quartz_block, 206×terracotta, 18×dark_oak_door | 148, -60, -170 | 充足 | 1200 |
| 17 | materials_1_rooms_2_window_0_carpet_1_variant_0 | 20×20×20 | 1108 | 598×stone, 391×quartz_block, 18×dark_oak_door, 60×terracotta, 13×lime_carpet, 9×cyan_carpet, 8×blue_carpet, 11×light_blue_carpet | 148, -60, -170 | 充足 | 1200 |
| 18 | materials_1_rooms_2_window_0_carpet_0_variant_2 | 20×20×20 | 1110 | 592×stone, 249×terracotta, 16×dark_oak_door, 253×quartz_block | 148, -60, -170 | 充足 | 1200 |
| 19 | materials_2_rooms_0_window_0_carpet_0_variant_0 | 15×15×15 | 458 | 196×stone, 156×quartz_block, 102×copper_block, 4×dark_oak_door | 148, -60, -170 | 充足 | 600 |
| 20 | materials_2_rooms_0_window_1_carpet_0_variant_1 | 15×15×15 | 448 | 164×stone, 125×quartz_block, 100×terracotta, 10×dark_oak_door, 49×glass | 148, -60, -170 | 充足 | 600 |
| 21 | materials_2_rooms_0_window_0_carpet_0_variant_2 | 15×15×15 | 529 | 224×stone, 152×quartz_block, 141×terracotta, 12×dark_oak_door | 148, -60, -170 | 充足 | 600 |
| 22 | materials_2_rooms_1_window_0_carpet_0_variant_2 | 15×15×15 | 716 | 198×stone, 264×copper_block, 199×quartz_block, 9×dark_oak_door, 46×terracotta | 148, -60, -170 | 充足 | 900 |
| 23 | materials_2_rooms_1_window_1_carpet_0_variant_0 | 15×15×15 | 660 | 299×stone, 44×copper_block, 12×dark_oak_door, 125×quartz_block, 124×glass, 56×terracotta | 148, -60, -170 | 充足 | 900 |
| 24 | materials_2_rooms_1_window_0_carpet_0_variant_1 | 15×15×15 | 569 | 377×stone, 91×copper_block, 10×dark_oak_door, 91×quartz_block | 148, -60, -170 | 充足 | 900 |
| 25 | materials_2_rooms_2_window_1_carpet_0_variant_1 | 20×20×20 | 894 | 435×stone, 92×glass, 74×terracotta, 44×quartz_block, 237×copper_block, 12×dark_oak_door | 148, -60, -170 | 充足 | 1200 |
| 26 | materials_2_rooms_2_window_0_carpet_1_variant_3 | 20×20×20 | 1237 | 355×stone, 454×quartz_block, 15×dark_oak_door, 173×terracotta, 9×light_blue_carpet, 11×cyan_carpet, 16×lime_carpet, 17×blue_carpet, 187×copper_block | 148, -60, -170 | 充足 | 1200 |
| 27 | materials_2_rooms_2_window_0_carpet_0_variant_3 | 20×20×20 | 1051 | 516×stone, 25×terracotta, 314×copper_block, 8×dark_oak_door, 188×quartz_block | 148, -60, -170 | 充足 | 1200 |
| 28 | materials_0_rooms_0_window_0_carpet_0_variant_3 | 15×15×15 | 523 | 325×stone, 190×terracotta, 8×dark_oak_door | 148, -60, -170 | 充足 | 600 |
| 29 | materials_0_rooms_0_window_0_carpet_0_variant_0 | 15×15×15 | 533 | 305×stone, 222×terracotta, 6×dark_oak_door | 148, -60, -170 | 充足 | 600 |
| 30 | materials_1_rooms_0_window_0_carpet_0_variant_4 | 15×15×15 | 428 | 242×stone, 182×terracotta, 4×dark_oak_door | 148, -60, -170 | 充足 | 600 |


## 5. 已知数据问题（来自 P1/P2 核查）
- `rose_red`、`wooden_slab` 是 1.14 之前的旧物品名，在 1.21.1 中不存在，涉及 crafting `2_agent.json` 中的 2 个任务；裁判在发放物品时会记录失败。
- 60 个任务没有超时字段（`2_agent_all_possible.json`、`2_agent_block_recipe_full.json`、`2_agent_full.json`），按 mindcraft 默认 300 秒处理。
- cooking 场地中熔炉/烟熏炉加煤命令使用旧写法 `Count:64b`，在 1.21.1 上实际只放入 1 个煤；放床的命令使用不存在的方块 ID `bed`，屋内没有床。两者都按原版保留。
- 所有任务都没有 `human_count` 字段，导致 mindcraft 从不在目标后追加 "You have to collaborate…" 这句话；两臂都按此行为下发目标。
