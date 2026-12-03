// MineCollab task loading and the per-agent goal text, ported verbatim from mindcraft
// src/agent/tasks/tasks.js (getAgentGoal + setAgentGoal) so both arms receive identical text.
const fs = require('node:fs')
const path = require('node:path')

const NAMES = ['Andy', 'Jill', 'Bob', 'Sally', 'Mike', 'Laura', 'John', 'Emma', 'Tom', 'Kate']
const DEFAULT_TIMEOUT_SEC = 300 // mindcraft: this.taskTimeout = this.data.timeout || 300

/** The paper's test split: 100 crafting + 132 cooking + 120 construction = 352 tasks. */
function testSetFiles(tasksRoot) {
  const cookingDir = path.join(tasksRoot, 'cooking_tasks/test_tasks')
  return [
    'crafting_tasks/test_tasks/2_agent.json',
    ...[3, 4, 5].map(n => `crafting_tasks/test_tasks/filtered_tasks_${n}_agents.json`),
    ...fs.readdirSync(cookingDir).filter(f => f.endsWith('.json')).sort().map(f => `cooking_tasks/test_tasks/${f}`),
    ...[2, 3, 4, 5].map(n => `construction_tasks/test/${n}_agents_distributed_tasks.json`),
  ]
}

function loadTask(taskPath, taskId) {
  const task = JSON.parse(fs.readFileSync(taskPath, 'utf8'))[taskId]
  if (!task) throw new Error(`Task ${taskId} not in ${taskPath}`)
  return { ...task, task_id: taskId }
}

function loadTestSet(tasksRoot) {
  const out = []
  for (const rel of testSetFiles(tasksRoot)) {
    const file = path.join(tasksRoot, rel)
    for (const taskId of Object.keys(JSON.parse(fs.readFileSync(file, 'utf8')))) out.push({ file: rel, taskPath: file, taskId })
  }
  return out
}

function agentNames(count) { return Array.from({ length: count }, (_, i) => `${NAMES[i % NAMES.length]}_0`) }

/** World used by the paper's evaluation_script.py for each task type. */
function worldFor(task) { return task.type === 'techtree' ? 'Forest' : 'Superflat' }

function timeoutSec(task) { return task.timeout || DEFAULT_TIMEOUT_SEC }

function isHellsKitchen(task) { return task.task_id.endsWith('hells_kitchen') && Array.isArray(task.target) && task.target.length === 2 }

/** mindcraft Task.getAgentGoal() for agent `index` named `name`. */
function baseGoal(task, index, name) {
  if (!task.goal) return null
  let add = ''
  if (task.type === 'cooking') {
    if (task.agent_count > 2) {
      add = name.toLowerCase().startsWith('andy')
        ? '\nIn the end, all the food items should be given to you by other bots. Make sure to talk to all the agents using startConversation command to coordinate the task instead of talking to just one agent. You can even end current conversation with any agent using endConversation command and then talk to a new agent using startConversation command.'
        : '\nIn the end, all the food items should be given to one single bot whose name starts with andy or Andy. Make sure to talk to all the agents using startConversation command to coordinate the task instead of talking to just one agent. You can even end current conversation with any agent using endConversation command and then talk to a new agent using startConversation command.'
    } else if (!task.task_id.endsWith('hells_kitchen')) {
      add = '\nIn the end, all the food items should be given to one single bot.'
    }
  }
  if (task.type === 'techtree' && task.agent_count > 2) {
    add = '\nMake sure to share resources among all agents and to talk to all the agents using startConversation command to coordinate the task instead of talking to just one agent. You can even end current conversation with any agent using endConversation command and then talk to a new agent using startConversation command.'
  }
  if (typeof task.goal === 'string') return task.goal + add
  if (typeof task.goal === 'object') return (task.goal[String(index)] || '') + add
  return null
}

/**
 * mindcraft Task.setAgentGoal(): the goal string an agent is given (note: no space before "You").
 * The condition is kept with mindcraft's exact JS semantics: the test-set tasks have no human_count,
 * so `agent_count + undefined` is NaN and the collaboration sentence is never appended in practice.
 */
function agentGoal(task, index, names) {
  let goal = baseGoal(task, index, names[index])
  if (goal && task.agent_count + task.human_count > 1) {
    goal += 'You have to collaborate with other agents/bots, namely ' + names.filter(n => n !== names[index]).join(', ') +
      ' to complete the task as soon as possible by dividing the work among yourselves.'
  }
  // Patch 0005: mindcraft swaps " for ' before passing the goal through !goal("..."); keep the text identical.
  return goal && goal.replace(/"/g, "'")
}

module.exports = { NAMES, DEFAULT_TIMEOUT_SEC, testSetFiles, loadTask, loadTestSet, agentNames, worldFor, timeoutSec, isHellsKitchen, agentGoal }
