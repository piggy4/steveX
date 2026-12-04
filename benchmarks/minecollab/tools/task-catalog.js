#!/usr/bin/env node
// Generate docs/benchmark/MineCollab任务清单.md from the task files of the paper's test split.
// Usage: node tools/task-catalog.js [--out <md path>]
const fs = require('node:fs')
const path = require('node:path')
const { loadConfig } = require('../harness/config')
const { loadTestSet, loadTask, timeoutSec, DEFAULT_TIMEOUT_SEC, isHellsKitchen } = require('../harness/tasks')
const { requiredQuantities, blueprintCells } = require('../harness/validators')

const config = loadConfig()
const outArg = process.argv.indexOf('--out')
const out = outArg > 0 ? path.resolve(process.argv[outArg + 1]) : path.resolve(config.root, '../../docs/benchmark/MineCollab任务清单.md')

const entries = loadTestSet(config.tasks.root).map(e => ({ ...e, task: loadTask(e.taskPath, e.taskId) }))
const byType = type => entries.filter(e => e.task.type === type)
const esc = s => String(s).replace(/\|/g, '\\|')
const inv = items => Object.entries(items || {}).map(([k, v]) => `${v}×${k}`).join(', ') || '—'
const invPerAgent = task => Object.entries(task.initial_inventory || {}).map(([i, items]) => `A${i}: ${inv(items)}`).join('<br>')
const timeoutCell = task => task.timeout ? `${task.timeout}` : `${DEFAULT_TIMEOUT_SEC}*`
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map(r => `| ${r.map(esc).join(' | ')} |`)].join('\n')

const lines = []
// Tables need a blank line around them to render; everything else is grouped as written.
const push = (...xs) => { for (const x of xs) lines.push(...(x.startsWith('|') ? ['', x, ''] : [x])); lines.push('') }

push('# MineCollab 测试集任务清单',
  '> 由 `benchmarks/minecollab/tools/task-catalog.js` 从论文测试集任务文件自动生成，请勿手改；数据变化后重新运行脚本即可。',
  `> 任务文件位置：\`Mindcraft Tasks/extracted/tasks/\`。共 **${entries.length}** 个任务。`)

// ---------- overview ----------
push('## 1. 总览',
  'MineCollab 是论文 *Collaborating Action by Action* 提出的多智能体具身协作基准。每个任务由 2–5 个 agent 共同完成，所需的物品、配方或材料会被**故意拆分**到不同 agent 手中，迫使它们沟通、分工、互相递送物品。',
  table(['领域', 'type', '任务数', '世界', '判定方式', '目标'], [
    ['合成（crafting）', 'techtree', byType('techtree').length, 'Forest', '任一 agent 背包集齐目标物品 → 成功（0/1）', '合成指定物品'],
    ['烹饪（cooking）', 'cooking', byType('cooking').length, 'Superflat + 自动生成的农场/房屋/动物', '任一 agent 背包集齐全部食物 → 成功（0/1）；Hell\'s Kitchen 要求两人各持一份', '制作一组食物'],
    ['建造（construction）', 'construction', byType('construction').length, 'Superflat', '逐格比对蓝图：得分 = 匹配格 / 参与比对格 × 100，全对才算成功', '按蓝图建房子'],
  ]),
  '通用规则：',
  '- 初始物品由裁判（论文原版由 agent 0 用 OP 指令）发放；超时字段缺失时按 mindcraft 默认值 **300 秒**（表中以 `*` 标注）。',
  '- 每个 agent 在任务开始时收到目标文本（goal）；agent 0 还会用 `conversation` 字段的内容向队友发起第一次对话。',
  '- agent 命名：Andy_0、Jill_0、Bob_0、Sally_0、Mike_0（按 agent 编号 0–4）。')

const files = [...new Set(entries.map(e => e.file))]
push('### 1.1 按任务文件统计',
  table(['任务文件', '领域', '任务数', 'agent 数', '超时（秒）'], files.map(f => {
    const ts = entries.filter(e => e.file === f).map(e => e.task)
    const agents = [...new Set(ts.map(t => t.agent_count))].join('/')
    const timeouts = [...new Set(ts.map(t => t.timeout ? t.timeout : `${DEFAULT_TIMEOUT_SEC}*`))].join(' / ')
    return [`\`${f}\``, ts[0].type, ts.length, agents, timeouts]
  })))

// ---------- crafting ----------
const crafting = byType('techtree')
push('## 2. 合成任务（crafting / techtree）',
  `共 ${crafting.length} 个：2 agent 25 个，3/4/5 agent 各 25 个。目标是合成 1 个指定物品；合成所需的原料被拆分到各 agent 的初始背包中，大多数原料必须由队友递送才能凑齐。`,
  '字段说明：',
  '- **计划**：`full_plan` 表示所有 agent 都能使用 `!getCraftingPlan` 查询合成树；`partial_plan` 表示部分 agent 被禁用该命令（见「禁用查询」列）；3–5 agent 任务的 `with_plan` 在数据中也可能对部分 agent 禁用查询。',
  '- **深度**：合成树的深度（0 表示目标可直接由初始原料合成；1、2 表示还需要先合成中间产物）。',
  '- **需工作台**：目标需要 3×3 合成，必须使用工作台（工作台通常也在某个 agent 的初始背包中）。',
  table(['#', '任务 ID', '目标', 'agent', '深度', '计划', '需工作台', '禁用查询的 agent', '初始物品（按 agent）', '超时'],
    crafting.map((e, i) => {
      const t = e.task
      const plan = (e.taskId.match(/full_plan|partial_plan|with_plan|no_plan/) || ['—'])[0]
      const blocked = Object.entries(t.blocked_actions || {}).filter(([, a]) => a.includes('!getCraftingPlan')).map(([k]) => `A${k}`).join(', ') || '—'
      const ctable = t.requires_ctable || t.requires_crafting_table ? '是' : '否'
      return [i + 1, e.taskId.replace(/^multiagent_crafting_/, ''), `${t.number_of_target}×${t.target}`, t.agent_count, t.depth, plan, ctable, blocked, invPerAgent(t), timeoutCell(t)]
    })))

// ---------- cooking ----------
const cooking = byType('cooking')
const recipeText = {}
for (const { task } of cooking) {
  const goals = typeof task.goal === 'string' ? [task.goal] : Object.values(task.goal || {})
  for (const g of goals) for (const m of g.matchAll(/Recipe for (\w+):\s*\[([^\]]*)\]/g)) {
    if (recipeText[m[1]]) continue
    const steps = [...m[2].matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g)].map(x => (x[1] ?? x[2]).replace(/^Step \d+:\s*/, ''))
    recipeText[m[1]] = steps.join(' → ')
  }
}
const noRecipeAgents = task => {
  if (isHellsKitchen(task)) return '各自只有对方食物的配方'
  if (typeof task.goal !== 'object') return '—'
  return Object.entries(task.goal).filter(([i, g]) => Number(i) < task.agent_count && !/Recipe for/.test(g)).map(([i]) => `A${i}`).join(', ') || '—'
}
const targetCell = task => isHellsKitchen(task)
  ? task.target.map((t, i) => `A${i}: ${t}`).join('; ')
  : Object.entries(requiredQuantities(task.target, task.number_of_target)).map(([k, v]) => `${v}×${k}`).join(' + ')

push('## 3. 烹饪任务（cooking）',
  `共 ${cooking.length} 个，分布在 14 个任务文件中。场地由初始化程序在 Superflat 上生成：50 格范围内铺草地，随机放置小麦、甜菜根、蘑菇、马铃薯、胡萝卜、甘蔗（2 片）、南瓜田，一座 11×11 的石砖小屋（屋内有工作台、熔炉、烟熏炉），以及鸡、牛、羊驼、哞菇、猪、兔、羊各 8 只。agent 需要采集或处理原料、烹饪，最后把所有食物交给同一个 agent。`,
  '变体说明：',
  '- **2_agent / 3–5_agent**：所有 agent 的目标文本里都带完整配方；3–5 agent 版本要求把食物交给名字以 Andy 开头的 agent。',
  '- **block_recipe**：部分 agent 的目标文本**不含配方**（见「无配方 agent」列），只能向队友询问。',
  '- **all_possible / full**：覆盖更多食物组合的版本；`2_agent_all_possible.json` 没有超时字段，按默认 300 秒。',
  '- **hells_kitchen**：两个 agent 各自负责一种食物，但**自己食物的配方在对方手里**；判定要求 A0 持有自己的目标、A1 持有自己的目标。',
  '- **long_timeout**：与同名文件内容相同，但超时更长。',
  '- **1_agent_partial**：数据里 `agent_count` 为 1（单 agent 版本）。',
  '### 3.1 食物配方（从目标文本中提取）',
  table(['食物', '配方步骤'], Object.entries(recipeText).sort().map(([k, v]) => [k, v])))
for (const f of files.filter(f => f.startsWith('cooking'))) {
  const es = cooking.filter(e => e.file === f)
  push(`### 3.${files.filter(x => x.startsWith('cooking')).indexOf(f) + 2} \`${path.basename(f)}\`（${es.length} 个）`,
    table(['#', '任务 ID', '目标食物', 'agent', '无配方 agent', '初始物品（按 agent）', '超时'],
      es.map((e, i) => [i + 1, e.taskId.replace(/^multiagent_cooking_/, ''), targetCell(e.task), e.task.agent_count, noRecipeAgents(e.task), invPerAgent(e.task), timeoutCell(e.task)])))
}

// ---------- construction ----------
const construction = byType('construction')
push('## 4. 建造任务（construction）',
  `共 ${construction.length} 个：2/3/4/5 agent 各 30 个。各组的蓝图**不完全相同**：120 个任务共用到 84 个不同的蓝图 ID，其中部分 ID 在不同文件里同名但内容不同，因此下面按文件分别列出。蓝图是程序生成的房屋，坐标是世界绝对坐标；初始化时会清空蓝图区域，并把所有 agent 传送到第 1 层起点。agent 拿到的目标文本只有 \`Make a house with the blueprint\`，蓝图内容要通过 \`!checkBlueprint\` / \`!checkBlueprintLevel\` 查询，这些命令会告诉 agent 哪些坐标需要放置、拆除或替换什么方块。`,
  '任务 ID 的命名规则：`materials_<材料复杂度>_rooms_<房间复杂度>_window_<窗户样式>_carpet_<地毯样式>_variant_<变体编号>`。数字越大越复杂；超时随房间复杂度增加（600 / 900 / 1200 秒）。',
  '每个 agent 的初始背包里都有 1 把 `diamond_pickaxe`，外加按人数大致平分的建筑材料。「发放材料是否充足」一列核对的是：全部 agent 的材料合计，够不够放完蓝图中的所有非空气方块。')
const construction_files = files.filter(f => f.startsWith('construction'))
construction_files.forEach((f, fi) => {
  const rows = construction.filter(e => e.file === f).map((e, i) => {
    const t = e.task
    const solid = blueprintCells(t.blueprint).filter(c => c.expected !== 'air')
    const kinds = {}
    for (const c of solid) kinds[c.expected] = (kinds[c.expected] || 0) + 1
    const totals = {}
    for (const items of Object.values(t.initial_inventory || {})) for (const [k, v] of Object.entries(items)) totals[k] = (totals[k] || 0) + v
    const short = Object.entries(kinds).filter(([k, n]) => (totals[k] || 0) < n).map(([k, n]) => `${k} 缺 ${n - (totals[k] || 0)}`)
    const l0 = t.blueprint.levels[0]
    const size = `${l0.placement[0].length}×${l0.placement.length}×${t.blueprint.levels.length}`
    return [i + 1, e.taskId, size, solid.length, inv(kinds), l0.coordinates.join(', '), short.length ? short.join('; ') : '充足', timeoutCell(t)]
  })
  push(`### 4.${fi + 1} \`${path.basename(f)}\`（${rows.length} 个）`,
    table(['#', '任务 ID', '尺寸（X×Z×层）', '需放置方块数', '方块构成', '第 1 层起点', '发放材料是否充足', '超时'], rows))
})

// ---------- caveats ----------
push('## 5. 已知数据问题（来自 P1/P2 核查）',
  '- `rose_red`、`wooden_slab` 是 1.14 之前的旧物品名，在 1.21.1 中不存在，涉及 crafting `2_agent.json` 中的 2 个任务；裁判在发放物品时会记录失败。',
  `- ${entries.filter(e => !e.task.timeout).length} 个任务没有超时字段（${[...new Set(entries.filter(e => !e.task.timeout).map(e => '`' + path.basename(e.file) + '`'))].join('、')}），按 mindcraft 默认 ${DEFAULT_TIMEOUT_SEC} 秒处理。`,
  '- cooking 场地中熔炉/烟熏炉加煤命令使用旧写法 `Count:64b`，在 1.21.1 上实际只放入 1 个煤；放床的命令使用不存在的方块 ID `bed`，屋内没有床。两者都按原版保留。',
  '- 所有任务都没有 `human_count` 字段，导致 mindcraft 从不在目标后追加 "You have to collaborate…" 这句话；两臂都按此行为下发目标。')

fs.writeFileSync(out, lines.join('\n'))
console.log(`wrote ${out} (${entries.length} tasks)`)
