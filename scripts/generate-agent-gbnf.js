const { loadCommands } = require('../src/commands')
const { contracts } = require('../src/commands/command_contract')

const literal = JSON.stringify
const alternatives = values => '(' + values.map(literal).join(' | ') + ')'
const range = (min, max) => alternatives(Array.from({ length: max - min + 1 }, (_, i) => String(min + i)))
const optionalTail = ([first, ...rest]) => first ? `(sp ${first}${optionalTail(rest)})?` : ''

// Branching forms that cannot be represented as a positional field list.
const forms = {
  collect: '(sp "item" sp registry)?',
  dig: '(sp ("stop" | block sp block sp block))?',
  right: 'sp ("up" | ("click" | "down") (sp hand)?)',
  move: `sp ("stop" | ${alternatives(contracts.move.fields[0].values.filter(v => v !== 'stop'))} (sp duration)?)`,
  look: 'sp ("angle" sp relative sp pitch | "at" sp relative sp relative sp relative | "block" sp relative-block sp relative-block sp relative-block)',
  goto: 'sp relative sp relative sp relative (sp ("allow-dig" (sp "allow-place")? | "allow-place" (sp "allow-dig")?))?',
  findblock: 'sp (registry (sp radius (sp limit)?)? | tag (sp radius (sp limit)?)? | "tags" (sp tag-filter)? | "tag" sp tag)',
  equip: `sp ("slot" sp storage | "item" sp registry | registry) (sp ${alternatives(contracts.equip.fields[2].values)})?`,
  drop: 'sp ("slot" sp storage | registry) (sp positive)? (sp "to" sp player)?',
  close: '',
  say: 'sp text',
  book: 'sp ("read" (sp positive)? | "write" sp positive sp text | "done")',
  furnace: 'sp (("input" | "fuel") sp storage (sp stack)? | "take" sp ("furnace:input" | "furnace:fuel" | "furnace:output"))',
  enchant: 'sp (("put" | "lapis") sp storage | "choose" sp [0-2] | "take")',
  anvil: 'sp ("rename" sp storage sp text | "combine" sp storage sp storage (sp text)?)',
  station: 'sp ("take" sp slot | "select" sp unsigned | "crafter" sp ("crafter:" [1-9]) sp ("enabled" | "disabled") | "beacon" sp effect (sp effect)?)',
  trade: 'sp unsigned (sp stack)?',
}

const fields = {
  slot: 'slot', source: 'slot', destination: 'slot', sourceSlot: 'slot', count: 'stack',
  target: 'word', playerName: 'player', name: 'word', filter: 'word', itemName: 'registry',
  radius: 'radius', durationMs: 'duration', ticks: 'positive', times: 'stack', recipeIndex: 'positive', index: '[1-9]',
}

function buildAgentGrammar() {
  const names = loadCommands().list.filter(c => c.llmDefaultVisible || c.name === 'observe').map(c => c.name).sort()
  const commands = names.map(name => {
    if (Object.hasOwn(forms, name)) return `cmd-${name} ::= ${literal(name)}${forms[name] ? ' ' + forms[name] : ''}`
    const spec = contracts[name]
    if (!spec) throw Error(`Missing grammar for Agent command: ${name}`)
    const args = spec.fields.map(f => {
      const rule = f.values ? alternatives(f.values) : fields[f.name]
      if (!rule) throw Error(`Missing grammar field: ${name}.${f.name}`)
      return rule
    })
    return `cmd-${name} ::= ${literal(name)}${args.slice(0, spec.min).map(rule => ` sp ${rule}`).join('')}${optionalTail(args.slice(spec.min)) ? ' ' + optionalTail(args.slice(spec.min)) : ''}`
  })
  return [
    `root ::= ${names.map(name => `cmd-${name}`).join(' | ')}`,
    ...commands,
    'sp ::= " "',
    'word ::= [^ \\t\\r\\n]+',
    'text ::= [^ \\t\\r\\n] [^\\r\\n]*',
    'player ::= [A-Za-z0-9_]{1,16}',
    'registry ::= "minecraft:"? [a-z0-9_]+',
    'tag ::= "#" ([a-z0-9_.-]+ ":")? [a-z0-9_./-]+',
    'tag-filter ::= [a-z0-9_./:#-]+',
    'slot ::= [a-z] [a-z0-9_]* ":" [a-z0-9]+',
    `storage ::= "hotbar:" [1-9] | "inventory:" ${range(1,27)}`,
    'hand ::= "hand" | "off-hand"',
    'effect ::= registry',
    'unsigned ::= "0" | positive',
    'positive ::= [1-9] [0-9]{0,14}',
    'block ::= [+-]? unsigned',
    'decimal ::= block ("." [0-9]+)? | [+-]? "." [0-9]+',
    'relative ::= decimal | "~" decimal?',
    'relative-block ::= block | "~" block?',
    'pitch ::= [+-]? (([1-8] [0-9] | [0-9]) ("." [0-9]+)? | "90" ("." "0"+)?) | "~" decimal?',
    'duration ::= [1-9] [0-9]{0,3} | [12] [0-9]{4} | "30000"',
    `stack ::= ${range(1,64)}`,
    `radius ::= ${range(1,128)}`,
    `limit ::= ${range(1,16)}`,
  ].join('\n') + '\n'
}

if (require.main === module) process.stdout.write(buildAgentGrammar())
module.exports = { buildAgentGrammar }
