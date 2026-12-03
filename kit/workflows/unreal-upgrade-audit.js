export const meta = {
  name: 'unreal-upgrade-audit',
  description: 'Runs many agents, so only when asked for. Compare every engine API an Unreal C++ project uses with the indexed engine, and list what an upgrade breaks or deprecates',
  whenToUse: 'Only when the user names this workflow, asks for a full audit, or agrees to it. Otherwise use the unreal-upgrade skill. Pass the engine version to move to, or nothing for the indexed engine. The target engine has to be indexed (Unreal LLM Index: Select Engine).',
  phases: [
    { title: 'Scope', detail: 'check the target engine and split the source into batches' },
    { title: 'Audit', detail: 'one agent for each batch of files' },
    { title: 'Verify', detail: 'check each break against the engine source' },
  ],
}

const MAX_BATCHES = 12
const MAX_VERIFIED = 40
const TOOLS =
  'Use the tools of the MCP server unreal-llm-index (their names start with mcp__unreal-llm-index; load them with ToolSearch if they are not listed). Scope "engine" looks up the target engine. ' +
  'Only read_symbol shows UE_DEPRECATED; find_symbol only shows that something exists. Do not change any files or project memory.'

const target = typeof args === 'string' ? args : args && args.target

phase('Scope')
const scope = await agent(
  'Prepare an engine upgrade audit of this Unreal C++ project. Call get_index. Report the engine version the .uproject asks for and the engine version that is indexed. ' +
    (target
      ? `The user asked for: "${target}". Set targetEngine to the version they want to move to, and targetMatches to whether the indexed engine is that version; if they named no version, the indexed engine is the target. `
      : 'The indexed engine is the target. ') +
    'Split the project\'s C++ files, including its own plugins, into batches of about 10 files that belong together, biggest and most engine-dependent first. ' +
    'Also list the plugins the .uproject enables that list_plugins (with include_disabled) does not find. ' + TOOLS,
  {
    label: 'scope',
    schema: {
      type: 'object',
      properties: {
        projectEngine: { type: 'string' },
        indexedEngine: { type: 'string', description: 'Empty if no engine is indexed' },
        targetEngine: { type: 'string' },
        targetMatches: { type: 'boolean' },
        missingPlugins: { type: 'array', items: { type: 'string' } },
        batches: {
          type: 'array',
          items: { type: 'object', properties: { name: { type: 'string' }, files: { type: 'array', items: { type: 'string' } } }, required: ['name', 'files'] },
        },
      },
      required: ['projectEngine', 'indexedEngine', 'targetEngine', 'targetMatches', 'missingPlugins', 'batches'],
    },
  },
)
if (!scope) {
  return { error: 'The project could not be read.' }
}
if (!scope.indexedEngine || !scope.targetMatches) {
  return {
    error: `The indexed engine is ${scope.indexedEngine || 'missing'}, and the target is ${scope.targetEngine || 'unknown'}. Index the target engine with "Unreal LLM Index: Select Engine…", start a new session and run this again.`,
  }
}
const batches = scope.batches.slice(0, MAX_BATCHES)
const skipped = scope.batches.slice(MAX_BATCHES)
log(`${scope.projectEngine} to ${scope.indexedEngine}: ${batches.length} batches`)
if (skipped.length) {
  log(`Not audited: ${skipped.map(b => `${b.name} (${b.files.length} files)`).join(', ')}`)
}

const ISSUES = {
  type: 'object',
  properties: {
    checkedSymbols: { type: 'integer' },
    issues: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          symbol: { type: 'string', description: 'The engine symbol, qualified' },
          kind: { type: 'string', enum: ['breaks', 'deprecated', 'behaves-differently'] },
          places: { type: 'array', items: { type: 'string' }, description: 'file:line in the project' },
          usedAs: { type: 'string' },
          engineHas: { type: 'string', description: 'What the target engine declares, with file:line, or that nothing was found' },
          fix: { type: 'string' },
        },
        required: ['symbol', 'kind', 'places', 'usedAs', 'engineHas', 'fix'],
      },
    },
  },
  required: ['checkedSymbols', 'issues'],
}
const VERDICT = {
  type: 'object',
  properties: { real: { type: 'boolean' }, reason: { type: 'string' }, fix: { type: 'string', description: 'The fix, checked against the engine' } },
  required: ['real', 'reason', 'fix'],
}

let verifying = 0
let notVerified = 0
const audited = await pipeline(
  batches,
  batch =>
    agent(
      `Audit these Unreal project files for an engine upgrade from ${scope.projectEngine} to ${scope.indexedEngine}:\n${batch.files.map(f => `- ${f}`).join('\n')}\n\n` +
        'For every engine or engine plugin class, override, function, property, macro and include they use, inherited members included, check what the target engine declares. ' +
        'Report what is missing, has another signature, has become private, has moved to another header or module, or is deprecated. ' +
        'Report "behaves-differently" only when engine code or a comment you read shows it. Report each symbol once with all its places. ' + TOOLS,
      { label: `audit:${batch.name}`, phase: 'Audit', schema: ISSUES },
    ),
  (result, batch) =>
    result &&
    parallel(
      result.issues.map(issue => async () => {
        // The deprecation message is the evidence; the others are claims about what the engine does not have
        if (issue.kind === 'deprecated') {
          return { ...issue, verified: false }
        }
        if (verifying >= MAX_VERIFIED) {
          notVerified++
          return { ...issue, verified: false }
        }
        verifying++
        const verdict = await agent(
          `Check this claim about upgrading an Unreal project to ${scope.indexedEngine}, and try to disprove it.\n\nSymbol: ${issue.symbol}\nUsed as: ${issue.usedAs}\nAt: ${issue.places.join(', ')}\n` +
            `Claim: ${issue.kind}; the engine has: ${issue.engineHas}\nProposed fix: ${issue.fix}\n\n` +
            'Look for the symbol in base classes, macros, other modules and with search_code before agreeing that it is gone. Check that the fix exists in the engine. ' + TOOLS,
          { label: `verify:${issue.symbol}`, phase: 'Verify', schema: VERDICT },
        )
        return verdict ? { ...issue, verified: true, real: verdict.real, reason: verdict.reason, fix: verdict.fix } : { ...issue, verified: false }
      }),
    ).then(issues => ({ checkedSymbols: result.checkedSymbols, issues: issues.map((issue, i) => issue || { ...result.issues[i], verified: false }) })),
)

const merged = new Map()
for (const issue of audited.filter(Boolean).flatMap(a => a.issues)) {
  if (issue.real === false) {
    continue
  }
  const key = `${issue.kind}:${issue.symbol}`
  const other = merged.get(key)
  merged.set(
    key,
    other ? { ...(issue.verified ? issue : other), verified: issue.verified && other.verified, places: [...new Set([...other.places, ...issue.places])] } : issue,
  )
}
if (notVerified) {
  log(`${notVerified} claims beyond the first ${MAX_VERIFIED} were not checked a second time; they have verified: false`)
}
const byKind = kind => [...merged.values()].filter(i => i.kind === kind).sort((a, b) => b.places.length - a.places.length)

return {
  from: scope.projectEngine,
  to: scope.indexedEngine,
  missingPlugins: scope.missingPlugins,
  breaks: byKind('breaks'),
  behavesDifferently: byKind('behaves-differently'),
  deprecated: byKind('deprecated'),
  checkedSymbols: audited.filter(Boolean).reduce((n, a) => n + a.checkedSymbols, 0),
  notAudited: [...batches.filter((_, i) => !audited[i]), ...skipped].map(b => b.name),
  notCovered: 'Blueprints and assets are not indexed, and nothing was compiled.',
}
