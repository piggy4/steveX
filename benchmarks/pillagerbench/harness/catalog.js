// PillagerBench case catalog (docs/benchmark/PillagerBench接入方案.md §2.3) and match identities.
//   case    #1–#10: scenario × built-in blue opponent; the arm under test always plays red
//   match   (case, arm, repeat): the smallest unit, `episodes` consecutive episodes in one PillagerBench run
//           (TactiCrafter learns between episodes, so a match is never split)
//   seed    per (case, repeat), shared by both arms: scenario respawns and opponent scripts draw the same
//           random sequence for A and B (bench/seeding.py)
const crypto = require('node:crypto')

const CASES = [
  { case: 1, scenario: 'Mushroom War', opponent: 'do_nothing', short: 'MW × do_nothing', sigmaPaper: 0 },
  { case: 2, scenario: 'Mushroom War', opponent: 'mushroom_war_aggressive', short: 'MW × aggressive', sigmaPaper: 20.27 },
  { case: 3, scenario: 'Mushroom War', opponent: 'mushroom_war_balanced', short: 'MW × balanced', sigmaPaper: 16.75 },
  { case: 4, scenario: 'Mushroom War', opponent: 'mushroom_war_passive', short: 'MW × passive', sigmaPaper: 25.23 },
  { case: 5, scenario: 'Mushroom War', opponent: 'mushroom_war_slimy', short: 'MW × slimy', sigmaPaper: 22.18 },
  { case: 6, scenario: 'Dash and Dine', opponent: 'do_nothing', short: 'D&D × do_nothing', sigmaPaper: 0 },
  { case: 7, scenario: 'Dash and Dine', opponent: 'dash_and_dine_berries', short: 'D&D × berries', sigmaPaper: 34.73 },
  { case: 8, scenario: 'Dash and Dine', opponent: 'dash_and_dine_cake_beetroot', short: 'D&D × cake_beetroot', sigmaPaper: 7.83 },
  { case: 9, scenario: 'Dash and Dine', opponent: 'dash_and_dine_melon_pumpkin', short: 'D&D × melon_pumpkin', sigmaPaper: 15.82 },
  { case: 10, scenario: 'Dash and Dine', opponent: 'dash_and_dine_potato_cookie', short: 'D&D × potato_cookie', sigmaPaper: 13.12 },
]
const ARMS = ['A', 'B']

/** D&D raw points are 10× the MW scale; the paper divides them by 10 (§2.3). */
const scale = scenario => scenario === 'Dash and Dine' ? 0.1 : 1

const caseOf = no => {
  const c = CASES.find(x => x.case === no)
  if (!c) throw new Error(`没有编号 #${no}（共 ${CASES.length} 个）`)
  return c
}
const pad2 = n => String(n).padStart(2, '0')
const matchKey = (no, arm, repeat) => `${pad2(no)}-${arm}-r${repeat}`
const MATCH_DIR = /^(\d{2})-([AB])-r(\d+)-a(\d+)$/
const matchDirName = (no, arm, repeat, attempt) => `${matchKey(no, arm, repeat)}-a${attempt}`

/** 32-bit seed for (experiment seed, case, repeat): identical for both arms. */
function matchSeed(baseSeed, no, repeat) {
  return crypto.createHash('sha256').update(`${baseSeed}:${no}:${repeat}`).digest().readUInt32BE(0)
}

module.exports = { CASES, ARMS, scale, caseOf, pad2, matchKey, MATCH_DIR, matchDirName, matchSeed }
