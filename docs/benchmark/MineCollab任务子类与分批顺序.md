# MineCollab 测试集：任务子类与分批执行顺序

测试集共 **352 个任务**：crafting 100、cooking 132、construction 120。按任务文件分成 22 个子类。

- 编号就是控制台里的任务编号（1–352），顺序与 `harness/tasks.js` 的 `testSetFiles()` 一致。
- 任务文件位于 `benchmarks/minecollab/tasks/`，来源见该目录的 `SOURCE.md`。
- 两个任务已在 2026-12-03 跑过（两臂都执行）：1、2。

---

## 1. Crafting（合成，编号 1–100）

几个 agent 的初始物品各缺一部分，需要互相交换材料，合力造出 1 个目标物品。任务名中的字段含义：

- `depth`：合成树深度，0–2，越深越难。
- `full_plan` / `partial_plan`：2 人任务里，partial_plan 会禁用其中一人的 `!getCraftingPlan`。
- `requires_ctable`：需要工作台。

| 编号 | 子类（文件） | 人数 | 时限 | 含义 |
|---|---|---|---|---|
| 1–25 | `crafting_tasks/test_tasks/2_agent.json` | 2 | 300s | full_plan 与 partial_plan 交替出现，部分需要工作台，depth 0–2 |
| 26–50 | `crafting_tasks/test_tasks/filtered_tasks_3_agents.json` | 3 | 500s | 都需要工作台，给出合成方案（with_plan），depth 0–2 |
| 51–75 | `crafting_tasks/test_tasks/filtered_tasks_4_agents.json` | 4 | 500s | 同上 |
| 76–100 | `crafting_tasks/test_tasks/filtered_tasks_5_agents.json` | 5 | 500s | 同上 |

---

## 2. Cooking（烹饪，编号 101–232）

在厨房世界里做 2 道菜，菜品从这 6 种中组合：面包、金苹果、兔肉煲、蛋糕、烤土豆、熟牛排。各子类的区别在于**人数**、**谁能看到菜谱**和**时限**。

| 编号 | 子类（文件） | 人数 | 时限 | 含义 |
|---|---|---|---|---|
| 101–106 | `1_agent_partial.json` | 101–104 为 1 人，105–106 为 2 人 | 500s | 给出菜谱；前 4 个是单人独做 |
| 107–112 | `2_agent.json` | 2 | 500s | 两人都拿到菜谱 |
| 113–142 | `2_agent_all_possible.json` | 2 | 300s | 15 种菜品组合 × 2 个版本：给菜谱，或 partial_plan（不给菜谱） |
| 143–148 | `2_agent_block_recipe.json` | 2 | 500s | 其中一人看不到菜谱（`blocked_access_to_recipe`），只能靠队友告知 |
| 149–163 | `2_agent_block_recipe_full.json` | 2 | 300s | 15 种组合，两人都不给菜谱 |
| 164–178 | `2_agent_full.json` | 2 | 300s | 15 种组合，给菜谱 |
| 179–184 | `2_agent_hells_kitchen.json` | 2 | 300s | 两人各做一道菜，但自己那道的菜谱在对方手里，必须互相转述 |
| 185–196 | `2_agent_hells_kitchen_full.json` | 2 | 300s | 同上，覆盖全部组合 |
| 197–202 | `3_agent.json` | 3 | 500s | 给菜谱 |
| 203–208 | `3_agent_long_timeout.json` | 3 | 1500s | 同 3_agent，时限加长 |
| 209–214 | `4_agent.json` | 4 | 500s | 给菜谱 |
| 215–220 | `4_agent_long_timeout.json` | 4 | 1500s | 同 4_agent，时限加长 |
| 221–226 | `5_agent.json` | 5 | 500s | 给菜谱 |
| 227–232 | `5_agent_long_timeout.json` | 5 | 1500s（228 号为 11500s） | 同 5_agent，时限加长 |

以上文件都在 `cooking_tasks/test_tasks/` 下。

---

## 3. Construction（建造，编号 233–352）

按蓝图分工建房子。任务名中的字段含义：

- `materials` 0/1/2：材料复杂度；
- `rooms` 0/1/2：房间数，对应时限 600、900、1200s；
- `window` / `carpet`：有没有窗户、地毯；
- `variant`：同参数下的不同蓝图。

每个文件 30 个任务，按 materials → rooms 的顺序从易到难排列，末尾 3 个是补充的简单任务。

| 编号 | 子类（文件） | 人数 | 时限 |
|---|---|---|---|
| 233–262 | `construction_tasks/test/2_agents_distributed_tasks.json` | 2 | 600 / 900 / 1200s |
| 263–292 | `construction_tasks/test/3_agents_distributed_tasks.json` | 3 | 同上 |
| 293–322 | `construction_tasks/test/4_agents_distributed_tasks.json` | 4 | 同上 |
| 323–352 | `construction_tasks/test/5_agents_distributed_tasks.json` | 5 | 同上 |

---

## 4. 分批执行顺序

**抽取规则**
- 每个子类从文件开头**按顺序**取，不随机。
- 按"轮"排列：每轮从每个子类取下一个任务。中途停下时，已跑的部分在各子类之间覆盖均衡。
- 控制台队列按粘贴顺序执行，不指定工位时，两个工位谁空闲谁接下一个。

### 第一批（41 个，预计约 4.8 小时，两台服务器同时运行）

第 1 轮，22 个，每个子类 1 个，含 3 个 long_timeout：
```
3,26,51,76,101,107,113,143,149,164,179,185,197,203,209,215,221,227,233,263,293,323
```

第 2 轮，19 个，long_timeout 除外：
```
4,27,52,77,102,108,114,144,150,165,180,186,198,210,222,234,264,294,324
```

合并后可一次粘贴进控制台：
```
3,26,51,76,101,107,113,143,149,164,179,185,197,203,209,215,221,227,233,263,293,323,4,27,52,77,102,108,114,144,150,165,180,186,198,210,222,234,264,294,324
```

### 之后

第 3 轮起的完整顺序，以及剩余 15 个 long_timeout 任务，保存在 `runs/benchmark/experiments/main/priority-order.txt`，按该文件顺序继续粘贴即可。

### 时间估算的假设

- 失败的任务会跑到时限。按每臂平均耗掉时限的比例估算：crafting 50%、cooking 70%、construction 90%。
- 每臂每次另加 40 秒准备时间。
- 依据只有已跑的 2 个任务（每臂 0.5–4 分钟），实际可能更快。

---

## 5. 解读结果时的注意事项

1. **按序抽取偏向简单任务。** 文件内大体按难度从低到高排列，因此本批：
   - crafting 取到的都是 depth 0；
   - construction 取到的都是 materials_0、rooms_0（单间房，600s）；
   - cooking 的开头大多是"面包 + 金苹果"组合。

   这批结果代表"简单端"的表现，不能当作整体成功率；报告中需注明是按序抽取的子集。

2. **两臂比较仍然公平。** 两臂跑的是同一批任务，按任务配对比较不受抽取方式影响。

3. **工位模式要一致。** 两台服务器可以配成 1 个并行工位，也可以配成 2 个串行工位。建议一次实验中固定一种，因为报告会按模式分层比较用时。
