export const meta = {
  name: 'unreal-map-project',
  description: 'Runs many agents, so only when asked for. Read an Unreal C++ project module by module, check what was learned, and propose notes for project memory',
  whenToUse: 'Only when the user names this workflow, asks to map the whole project, or agrees to it. Otherwise use the unreal-onboard skill. Pass an area to focus on, or nothing for all modules.',
  phases: [
    { title: 'Scope', detail: 'choose the modules to read' },
    { title: 'Read', detail: 'one agent for each module' },
    { title: 'Check', detail: 'check each module\'s claims against the code' },
    { title: 'Combine', detail: 'describe the whole and propose notes' },
  ],
}

const MAX_MODULES = 10
const TOOLS =
  'Use the tools of the MCP server unreal-llm-index (their names start with mcp__unreal-llm-index; load them with ToolSearch if they are not listed). ' +
  'Read outlines before code, and code only where an outline leaves a real question. Do not change any files or project memory.'

const focus = typeof args === 'string' ? args : args && args.focus

phase('Scope')
const scope = await agent(
  'Call get_index and recall (limit 50). List the modules of this Unreal project and of its own plugins that have C++ code, the ones other modules depend on first. ' +
    (focus ? `Only those that matter for: ${focus}. ` : '') +
    'Also list what project memory already records, one line for each note. ' + TOOLS,
  {
    label: 'scope',
    schema: {
      type: 'object',
      properties: { modules: { type: 'array', items: { type: 'string' } }, known: { type: 'array', items: { type: 'string' } } },
      required: ['modules', 'known'],
    },
  },
)
if (!scope || !scope.modules.length) {
  return { error: 'No modules with C++ code were found. Is the unreal-llm-index server connected, and is this an Unreal project?' }
}
const modules = scope.modules.slice(0, MAX_MODULES)
const skipped = scope.modules.slice(MAX_MODULES)
if (skipped.length) {
  log(`Not read: ${skipped.join(', ')}. Pass a focus to choose other modules.`)
}

const MODULE = {
  type: 'object',
  properties: {
    purpose: { type: 'string' },
    keyTypes: { type: 'array', items: { type: 'string' }, description: 'Qualified name, what it does, file:line' },
    startsFrom: { type: 'string', description: 'How its code begins to run' },
    connections: { type: 'array', items: { type: 'string' }, description: 'Who it talks to and how, with file:line' },
    claims: {
      type: 'array',
      description: 'Things that are not obvious from names: decisions, conventions, traps',
      items: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          kind: { type: 'string', enum: ['fact', 'gotcha', 'decision'] },
          about: { type: 'array', items: { type: 'string' }, description: 'Symbols or files' },
          evidence: { type: 'string', description: 'file:line' },
        },
        required: ['text', 'kind', 'about', 'evidence'],
      },
    },
  },
  required: ['purpose', 'keyTypes', 'startsFrom', 'connections', 'claims'],
}
const CHECKED = {
  type: 'object',
  properties: {
    results: {
      type: 'array',
      items: { type: 'object', properties: { index: { type: 'integer' }, holds: { type: 'boolean' }, correction: { type: 'string' } }, required: ['index', 'holds', 'correction'] },
    },
  },
  required: ['results'],
}

const read = await pipeline(
  modules,
  name =>
    agent(
      `Learn the module ${name} of this Unreal project. Start with get_module_outline, then read the headers of its most important classes and the functions that start things; ` +
        'use find_references and callers for how it connects to other code. ' +
        `Report at most 6 claims, only what a single lookup would not show.${scope.known.length ? ` Already known:\n${scope.known.map(k => `- ${k}`).join('\n')}\n` : ' '}` + TOOLS,
      { label: `read:${name}`, phase: 'Read', schema: MODULE },
    ),
  async (found, name) => {
    if (!found || !found.claims.length) {
      return found && { name, ...found }
    }
    const check = await agent(
      `Check these claims about the Unreal module ${name} against the code, and try to disprove each one:\n` +
        found.claims.map((c, i) => `${i}. ${c.text} (about ${c.about.join(', ')}; evidence ${c.evidence})`).join('\n') +
        '\n\nReturn one result for each claim. If a claim is nearly right, set holds to false and give the corrected text; if it is wrong, leave correction empty. ' + TOOLS,
      { label: `check:${name}`, phase: 'Check', schema: CHECKED },
    )
    if (!check) {
      log(`${name}: claims could not be checked and were dropped`)
      return { name, ...found, claims: [] }
    }
    const result = new Map(check.results.map(r => [r.index, r]))
    const claims = found.claims.flatMap((claim, i) => {
      const r = result.get(i)
      return !r ? [] : r.holds ? [claim] : r.correction ? [{ ...claim, text: r.correction }] : []
    })
    return { name, ...found, claims }
  },
)
const known = read.filter(Boolean)
if (!known.length) {
  return { error: 'No module could be read.' }
}

phase('Combine')
const combined = await agent(
  'Combine these descriptions of an Unreal project\'s modules into an overview for someone who starts tomorrow: modules and their jobs, how the game starts, the main systems and how they connect, conventions seen in more than one module, and risks. Cite file:line. ' +
    'Then choose up to 12 notes for project memory, each one or two sentences, from the claims only; add nothing new.\n\n' +
    JSON.stringify(known),
  {
    label: 'combine',
    schema: {
      type: 'object',
      properties: {
        overview: { type: 'string', description: 'Markdown' },
        notes: {
          type: 'array',
          items: {
            type: 'object',
            properties: { text: { type: 'string' }, kind: { type: 'string', enum: ['fact', 'gotcha', 'decision', 'summary'] }, about: { type: 'array', items: { type: 'string' } } },
            required: ['text', 'kind', 'about'],
          },
        },
      },
      required: ['overview', 'notes'],
    },
  },
)

return {
  overview: combined ? combined.overview : known.map(m => `## ${m.name}\n${m.purpose}`).join('\n\n'),
  proposedNotes: combined ? combined.notes : known.flatMap(m => m.claims.map(({ text, kind, about }) => ({ text, kind, about }))),
  notRead: [...modules.filter((_, i) => !read[i]), ...skipped],
  next: 'Show the user the overview and the proposed notes. Save the notes they agree to with the remember tool, attached to their symbols.',
}
