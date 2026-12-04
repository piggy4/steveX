# MineCollab 对比实验：使用流程

本文说明怎样在一台新的 Windows 电脑上，从下载项目到双击开始实验。

实验在论文 *Collaborating Action by Action* 的 MineCollab 测试集（352 个任务）上，比较两种 agent：

- **A 臂**：论文的 mindcraft agent；
- **B 臂**：steveX。

两臂用同一个模型（OpenCode Go 的 `deepseek-v4.1-flash`）、同一台 Minecraft 1.21.1 服务器，由同一个中立裁判初始化任务和判分。设计细节见 [MineCollab接入方案.md](MineCollab接入方案.md)，任务明细见 [MineCollab任务清单.md](MineCollab任务清单.md)。

---

## 1. 一次性准备

### 1.1 安装软件

| 软件 | 版本 | 说明 |
|---|---|---|
| Windows | 10 或 11 | 脚本用到了 Windows 自带的 `tar`、`taskkill`、PowerShell |
| [Node.js](https://nodejs.org) | 22.18 或更高 | 安装时勾选加入 PATH |
| Java | 21 或更高 | Minecraft 1.21.1 服务器需要，例如 [Adoptium](https://adoptium.net) |
| [Git](https://git-scm.com) | 任意较新版本 | 用于下载 mindcraft 并打补丁 |

装好后打开一个新的命令行窗口，确认 `node -v`、`java -version`、`git --version` 都能输出版本号。

### 1.2 下载两个项目，放在同一个文件夹里

```
某个文件夹\
  steveX-piggy\     ← 本项目
  mindcraft\        ← 官方仓库 https://github.com/mindcraft-bots/mindcraft
```

- mindcraft **不用**手动切换版本，也**不用**手动打补丁。脚本会自动切换到实验使用的版本（`e1c1fc3`），打上 `benchmarks/minecollab/patches/mindcraft/` 里的补丁，再按锁定的版本安装依赖。
- 如果不下载 mindcraft，脚本会自动克隆到上面的位置。
- mindcraft 放在别处也可以，见 [§5.2](#52-本机配置-configlocaljson)。

### 1.3 填写模型 API 密钥

需要一个 OpenCode Go 账号，并在其控制台开启两个模型：

- `deepseek-v4.1-flash`：两臂共用的对话模型；
- `text-embedding-3-small`：A 臂选取 few-shot 示例要用。不开启的话，A 臂会悄悄退化为按词重叠选取示例，实验就不公平了。

密钥任选一种方式提供，都不会进 git：

- **方式一**：在 `steveX-piggy\configs\environments\app.json` 里填 `agents[0].llm.apiKey`。这个文件是 steveX 自己的配置，格式见 steveX-piggy 的 `README.md`「多 Agent 配置示例」；
- **方式二**：设置环境变量 `MINECOLLAB_API_KEY`。

### 1.4 下载论文的服务器数据

1. 从论文作者的 [Google Drive 目录](https://drive.google.com/drive/folders/1XygbitBBTsNO6q_doEiZHmdETpnyRmCS) 下载 `server_data.zip`，约 150 MB。
2. 原样放到 `steveX-piggy\benchmarks\minecollab\server_data.zip`，**不用解压**。

脚本会从中取出 1.21.1 的 `server.jar` 以及 Forest 和 Superflat 两个世界，并自动开启只监听本机的 RCON。

> 运行 Minecraft 服务器即表示你同意 [Minecraft EULA](https://aka.ms/MinecraftEULA)。

---

## 2. 开始实验：双击 `run-minecollab.bat`

文件在 `steveX-piggy` 根目录。双击后，脚本先做环境检查，每一步输出一行：

```
== 环境检查 ==
  [OK] Node.js：v24.15.0
  [OK] Java：openjdk version "21.0.5" ...
  [OK] Git：git version 2.50.1.windows.1
  [OK] steveX 依赖：已安装
  [OK] 模型 API 密钥：已配置
  [OK] mindcraft 源码与补丁：已打上 5 个补丁
  [OK] mindcraft 依赖：已安装（mineflayer 4.39.0）
  [OK] 服务器与世界：已从 server_data.zip 解压
  [OK] 服务器配置：已生成 RCON 密码
  [OK] 遗留进程：无
  [OK] 端口：55916, 25576, 8095, 8080 空闲

实验控制台已启动：http://127.0.0.1:8096/
```

- **第一次运行**需要安装 mindcraft 的依赖，要几分钟，期间会滚过很多 npm 输出。之后再运行，这一步几秒就过。
- 某一步显示 **`[需要处理]`** 时，按提示操作后重新双击即可。常见情况见 [§6](#6-常见问题)。
- 检查通过后，会**自动在浏览器里打开实验控制台**，之后的操作都在网页上完成。
- **实验期间不要关闭这个黑色窗口**。关闭窗口等于"立即中止"。
- 控制台已经在运行时再双击，只会重新打开网页，不影响正在跑的实验。

### 2.1 第一次使用：先设置工位

**工位**一次跑一个任务，同一个任务的两臂都在这个工位上跑。点"⚙ 工位设置"，可以设置工位数量和每个工位的参数：

| 设置项 | 说明 |
|---|---|
| 模式 | **串行**：1 台服务器，两臂先后跑，先后顺序由固定种子随机决定。**并行**：2 台服务器，两臂同时开跑，左右两栏同时滚动 |
| 服务器内存 | 每台 MC 服务器的 `-Xmx`，默认 3 GB |
| 启用 | 停用的工位不领取任务 |
| 端口 | 每台服务器的端口自动分配（k 是槽位号）：MC 55916+k、RCON 25576+k、MindServer 8080+k、steveX 8095+10k。被占用时可以手动改 |
| 机器标签 | 写进每个试次的记录。组员分机器跑时，用它区分数据来自哪台机器 |

页面会估算所有启用的工位一共需要多少内存，超出空闲内存时不能保存。参考：

| 机器内存 | 建议 |
|---|---|
| 16 GB（平时空闲 3–5 GB） | 先关掉自己的 MC 服务器和 steveX，用 **1 个串行工位**（默认） |
| 32 GB | 1–2 个并行工位 |
| 64 GB | 3–4 个并行工位 |

- **工位越多，单个试次越慢**，因为 CPU 争用和模型并发都会增加。每个试次都会记下当时的运行条件：工位、模式、同时在跑的工位数、机器标签。`summary.md` 会按这些条件分层统计。
- **同一台机器上，建议所有工位用同一种模式**。混用时 summary 会给出提示。
- 正在运行的工位改了设置，会在当前任务跑完后生效。

### 2.2 选任务、排队、开始

1. **选择任务**：在最上面的输入框里写任务编号。352 个任务有固定编号：#1–#100 是 crafting，#101–#232 是 cooking，#233–#352 是 construction。具体编号可以在"任务记录"页查。

   | 写法 | 意思 |
   |---|---|
   | 留空 | 全部任务 |
   | `3-28, 40, 100-120` | 这些编号的任务 |
   | `3-28 @2` | 这些任务只交给工位 2 跑 |
   | `1-100 @1; 101-200 @2; 201-352` | 多段，用分号隔开；没写 `@` 的那一段由任意空闲工位领取 |

   - 旁边的类型、agent 数、状态三个筛选条件和序列取交集，下方实时显示"匹配 N 个任务"。
   - "分配到"下拉框和 `@` 的作用一样。
2. **加入队列**：
   - 已在队列中的任务不会重复加入。
   - 已经执行过的臂会自动跳过。例如只有 stevex 执行过的任务，只会排 mindcraft。
   - 勾选"允许重跑"可以重跑。重跑结果作为新的 attempt 保存，但统计只算第一次有效结果。
3. **开始**：点"▶ 全部开始"，或某个工位卡片上的"▶ 开始"。

**队列**保存在磁盘上，关掉控制台再打开，队列还在。队列里的任务可以上移、下移、移出，也可以改成交给指定工位。

**每个试次的流程**：
1. 恢复原始世界，启动服务器；
2. 启动被测一臂的 agent；
3. 裁判发放物品、搭建场地；
4. 发出开始信号；
5. 裁判按服务器上的真实状态判分，成功或超时即结束；
6. 关闭 agent 和服务器。

### 2.3 看实时日志

运行页下方，左栏是 mindcraft，右栏是 stevex，显示的是"正在查看"的那个工位上的当前任务。点工位卡片可以切换。

每一行是一个事件：

| 图标 | 含义 |
|---|---|
| 💬 | LLM 回复，命令会高亮显示。点"看输入"可以打开那次调用的完整模型输入 |
| ✔ ✘ ℹ | 命令结果或系统反馈 |
| 🗨 | agent 之间的对话 |
| 🎒 | 裁判看到的服务器端背包变化，两臂口径相同 |
| ⚖ ⚠ ● | 裁判判定、告警、agent 任务状态 |

- 可以按 agent 和事件类型筛选。
- 往上翻时会暂停自动滚动，点"↓ 有 N 条新事件"回到底部。
- 底部卡片显示每个 agent 的最后一条命令、最后一个结果和当前背包。

### 2.4 停止

| 按钮 | 作用 |
|---|---|
| **跑完当前后暂停**（推荐） | 当前任务正常跑完并计入统计，然后不再领取新任务 |
| **立即中止** | 立刻结束正在运行的试次，记为"已中止"，不计入统计，任务放回队首。如果其中一臂已经正常跑完，它的结果会保留 |

这两个按钮既有全局版本，也有单个工位版本。

### 2.5 实验规模

| 项目 | 数值 |
|---|---|
| 试次数 | 352 个任务 × 2 臂 = **704** |
| 耗时 | 任务自带超时 300–1500 秒（有 1 个 cooking 任务是 11500 秒，原数据如此），每个试次另有约 1 分钟的启停。用 1 个串行工位全部跑完，大约需要**连续 3–5 天**；工位越多越快 |
| 费用 | crafting 每个试次约 $0.01–0.13，其他类别更长、更贵，总额大约在几十美元量级。实际累计见控制台顶部和 `summary.md` |

- 实验期间**不要改代码**。实验记录了代码和数据的哈希。第一个试次之后再改代码，点"开始"时会提示；确认后，改动会记在 `manifest.json` 里。正式实验不要这样做。
- 运行期间，保持电脑开机、不睡眠、网络畅通，尽量不要同时运行很耗资源的程序。

> ⚠️ **安全提示**：construction 任务按论文设置开启了 `INSECURE_CODING`，A 臂（mindcraft）会**在本机执行模型生成的 JavaScript 代码**。请在没有敏感数据的电脑或账号下运行。

### 2.6 组员分机器跑

- 每人在自己的机器上，按自己的内存设置工位，并填好机器标签。
- 用序列把任务分开。例如甲跑 `1-176`，乙跑 `177-352`。
- 结果保存在各自机器的 `runs\benchmark\experiments\main\` 下。合并工具还没做，见设计文档 §6.2。
- 所有机器必须使用同一份代码，合并时会核对 `manifest.json` 里的代码哈希。

---

## 3. 查看结果

### 3.1 任务记录页

- **顶部总览**：两臂的成功数、成功率、平均用时、花费，可以展开看各任务类别。
- **筛选**：
  - 状态标签：全部、未执行、mindcraft 执行过、stevex 执行过、都执行过；
  - 类型、agent 数；
  - 两臂结果，例如"A 成功、B 失败"；
  - 按编号、任务 ID 或物品名搜索。
- **任务列表**：点列头可以排序。出现过基础设施错误或被中止的任务会标 ⚠，这些记录不计入统计。
- **任务详情**：点任意一行，下方会显示：
  - 任务的前提条件：目标、超时、世界、计划深度、缺失物品、菜谱，以及每个 agent 的初始背包、禁用命令和收到的目标原文；
  - 建造任务的蓝图，按层显示；
  - 两臂的完整日志，格式和运行页相同。有多次 attempt 时可以切换，默认显示计入统计的那一次；
  - **时间轴**：拖动时，左右两栏同时跳到这一秒，并显示那一刻服务器上各 agent 的背包。

### 3.2 结果文件

结果都在 `steveX-piggy\runs\benchmark\experiments\<实验名>\`，不进 git：

| 文件 | 内容 |
|---|---|
| `summary.md` | **先看这个**。内容包括：按臂和任务类别统计的成功率、平均分、平均用时、调用次数、被限流次数、费用；同一任务两臂的配对结果；运行条件分布；需要关注的试次 |
| `summary.json` | 同上，机器可读 |
| `manifest.json` | 实验创建时间、代码和数据哈希及之后的改动、模型与配置（不含密钥）、软件版本 |
| `queue.json` | 当前队列 |
| `trials\<编号>-<臂>-a<第几次>\` | 每次执行的详细记录，目录名例如 `001-mindcraft-a1`，内容见下表 |

每个试次目录：

| 文件 | 内容 |
|---|---|
| `trial.json` | 裁判记录：结局、得分、用时、判分时间线、初始化详情、模型用量汇总、运行条件（`run`）。crafting 和 cooking 任务还有 `inventoryTimeline`：各 agent 在服务器上的背包每变化一次就记一条，可以据此统计物品交接 |
| `server.log` | 服务器日志 |
| `llm-usage.jsonl` | 每次模型调用的 token、耗时和费用 |
| A 臂：`mindcraft.log`、`bots\`、`shadow-verdicts.jsonl` | mindcraft 的日志；每次模型调用的输入和输出；mindcraft 自带判分器的结论，用于核对裁判 |
| B 臂：`stevex.log`、`events.jsonl`、`stevex-status.json` | steveX 的日志；每一步的模型输出和执行结果；结束时的任务状态 |

`outcome` 的取值：

| 取值 | 含义 | 是否计入统计 |
|---|---|---|
| `success` | 成功 | 是 |
| `timeout` | 超时 | 是 |
| `agents_stopped` | steveX 的 agent 全部自行停下 | 是 |
| `agents_exited` | agent 进程退出 | 是 |
| `infra_error` | 基础设施错误，会自动重试，最多 3 次 | 否 |
| `aborted` | 被手动中止 | 否 |

---

## 4. 命令行用法（备用）

`run-minecollab.bat` 会把参数原样传给 `node tools\minecollab.js`。下面的命令都在 `steveX-piggy` 目录下运行：

| 命令 | 作用 |
|---|---|
| `run-minecollab.bat` | 先做环境检查，然后打开网页控制台（和双击相同） |
| `run-minecollab.bat setup` | 只检查和准备环境 |
| `run-minecollab.bat status` | 打印实验进度和结果表 |
| `run-minecollab.bat run --tasks "1-20"` | 不开网页，按 `config.local.json` 里的工位设置直接跑这些任务，跑完退出。序列写法和网页相同 |
| `run-minecollab.bat run --name pilot --types techtree,cooking` | 在实验 `pilot` 中跑全部 crafting 和 cooking 任务 |
| `run-minecollab.bat run --accept-code-change` | 在改动过的代码上继续已有实验，改动会记录在 `manifest.json` 里。**正式实验不要用** |

控制台正在运行时，命令行的 `run` 会拒绝执行，以免两边同时操作同一个实验。

---

## 5. 配置

### 5.1 默认配置 `benchmarks/minecollab/config.json`（进 git）

| 配置项 | 默认值 | 说明 |
|---|---|---|
| `server.port` / RCON 端口 | 55916 / 25576 | 槽位 0 的端口，其他槽位依次加 k。只监听 127.0.0.1 |
| `server.javaArgs` | `-Xms1G -Xmx3G -Dminecollab.bench=true` | `-Xmx` 会被工位设置覆盖。最后一项是标记，用来识别并清理遗留的实验服务器 |
| `llm.model` | `deepseek-v4.1-flash` | 两臂共用 |
| `mindcraft.root` | `../../../mindcraft` | 即与 steveX-piggy 同级的 `mindcraft` 文件夹 |
| `mindcraft.commit` | `e1c1fc3…` | 实验使用的 mindcraft 官方版本 |
| `stevex.webPort` | 8095 | B 臂的 steveX Web 面板，只监听本机，不和平时使用的 8090 冲突 |

### 5.2 本机配置 `config.local.json`

`benchmarks/minecollab/config.local.json` 不进 git，其中的项会覆盖 `config.json` 中的同名项。网页上的工位设置也保存在这个文件的 `console` 部分。下面的例子把 mindcraft 放在别处，并给控制台换了端口：

```json
{
  "mindcraft": { "root": "D:/tools/mindcraft" },
  "console": {
    "port": 8097,
    "machine": "alice-desktop",
    "lanes": [ { "mode": "parallel", "xmxGB": 3, "enabled": true } ]
  }
}
```

> 改配置会改变实验条件。正式实验中，所有机器应使用相同的模型和服务器设置。

---

## 6. 常见问题

| 现象 | 处理 |
|---|---|
| `[需要处理] Java：找不到 Java` / `版本过低` | 安装 Java 21 或更高版本，确认新开的命令行里 `java -version` 能用 |
| `[需要处理] 模型 API 密钥` | 按 §1.3 填写密钥 |
| `[需要处理] mindcraft 源码与补丁：… 有未提交的修改` | mindcraft 文件夹被手动改过。处理掉这些修改，或者删除整个 `mindcraft` 文件夹，让脚本重新下载 |
| `[需要处理] mindcraft 源码与补丁：打 mindcraft 补丁失败` | mindcraft 不是官方的 `e1c1fc3` 版本，例如下载的是 zip 而不是 git 仓库。删除该文件夹，让脚本用 git 重新下载 |
| `[需要处理] 服务器与世界：缺少论文的服务器数据包` | 按 §1.4 放好 `server_data.zip` |
| `[需要处理] 服务器配置：需要同意 Minecraft EULA` | 把 `benchmarks\minecollab\server\eula.txt` 改为 `eula=true` |
| `[需要处理] 端口：… 被占用`，或工位报"端口被占用" | 关闭占用端口的程序（`netstat -ano` 可以查到 PID），或在工位设置里改端口 |
| 工位设置保存时提示内存不够 | 减少工位、改为串行，或调低服务器内存；也可以先关掉其他占内存的程序 |
| 点开始时提示"代码或数据与实验创建时不同" | 实验开始后，代码或任务数据被改动了。可以恢复原样后继续，或在左下角新建一个实验。确实要在新代码上继续的话，在提示框里确认 |
| 某个试次显示 `infra_error` | 服务器或进程启动失败、网络中断等。会自动重试，3 次都失败就移出队列，这一臂仍算未执行，列表里标 ⚠ |
| 日志里出现 `PartialReadError: Missing characters in string` | 两臂登录时都会出现，是 mineflayer 解析 1.21.1 的一个数据包时出错，不影响运行 |
| 安装依赖时 `patch-package` 提示版本不匹配（`minecraft-data`） | mindcraft 自带的依赖补丁是为旧版本写的，但能正常打上，可以忽略 |
| 关闭窗口后担心有进程残留 | 下次运行时，环境检查会清理所有带实验标记的进程，不会碰你自己的 Minecraft 或 steveX |

---

## 7. 实验目录与进 git 的内容

```
steveX-piggy\
  run-minecollab.bat                 双击入口
  docs\benchmark\                    方案、控制台设计、任务清单、本文档
  benchmarks\minecollab\
    config.json                      默认配置（进 git）
    tasks\                           352 个测试任务及来源说明 SOURCE.md（进 git）
    harness\ arms\ tools\            裁判、工位与队列、两臂适配器、命令行工具（进 git）
    console\                         网页控制台（进 git）
    patches\mindcraft\               对 mindcraft 的补丁和依赖锁定文件（进 git）
    config.local.json                本机配置与工位设置（不进 git）
    server_data.zip                  论文的服务器数据（不进 git）
    server\ worlds\ .secrets\        由脚本生成（不进 git）
    server-slots\ mindcraft-slots\   多工位时，从槽位 1 起生成的服务器和 mindcraft 副本（不进 git）
  runs\benchmark\                    实验结果（不进 git）
```
