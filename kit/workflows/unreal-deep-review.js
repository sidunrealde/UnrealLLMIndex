export const meta = {
  name: 'unreal-deep-review',
  description: 'Runs many agents, so only when asked for. Review Unreal C++ changes from five angles, and report only findings that survive an attempt to disprove them',
  whenToUse: 'Only when the user names this workflow, asks for a deep review, or agrees to it. Otherwise use the unreal-review skill. Pass a branch, commit or path, or nothing for uncommitted changes.',
  phases: [
    { title: 'Scope', detail: 'find the changed files and symbols' },
    { title: 'Review', detail: 'one reviewer for each angle' },
    { title: 'Verify', detail: 'try to disprove each finding' },
  ],
}

const MAX_VERIFIED_FILES = 12
const TOOLS =
  'Use the tools of the MCP server unreal-llm-index (their names start with mcp__unreal-llm-index; load them with ToolSearch if they are not listed): ' +
  'read_symbol and find_references with qualified names, scope "engine" for engine code. Only read_symbol shows UE_DEPRECATED. ' +
  'Do not change any files or project memory.'

const target = typeof args === 'string' ? args : args && args.target
const what = target ? `the change described by: ${target}` : 'the uncommitted changes (git diff HEAD, plus new files); if there are none, the last commit'

phase('Scope')
const scope = await agent(
  `Find ${what} in this Unreal C++ project. List the changed C++ and .Build.cs files, and the classes, functions and properties changed in each. ` +
    'Give the exact git command that shows the change, or an empty string if it is not in git. Do not review anything. ' + TOOLS,
  {
    label: 'scope',
    schema: {
      type: 'object',
      properties: {
        diffCommand: { type: 'string' },
        summary: { type: 'string' },
        files: {
          type: 'array',
          items: { type: 'object', properties: { path: { type: 'string' }, symbols: { type: 'array', items: { type: 'string' } } }, required: ['path', 'symbols'] },
        },
      },
      required: ['diffCommand', 'summary', 'files'],
    },
  },
)
if (!scope || !scope.files.length) {
  return { summary: 'No changed Unreal C++ code was found.', findings: [] }
}
log(`${scope.files.length} changed files: ${scope.summary}`)

const change =
  `The change: ${scope.summary}\n${scope.diffCommand ? `See it with: ${scope.diffCommand}\n` : ''}Changed code:\n` +
  scope.files.map(f => `- ${f.path}: ${f.symbols.join(', ') || 'whole file'}`).join('\n')

const ANGLES = [
  ['lifetime', 'Object lifetime and threads: UObject members without UPROPERTY, lambdas, timers and async tasks that capture this or raw pointers, delegates never unbound, use after Destroy or EndPlay, UObject access away from the game thread.'],
  ['framework', 'Engine framework: missing or misplaced Super:: calls (read the engine implementation), gameplay code or GetWorld() in constructors, order of BeginPlay, needless Tick and work done every frame, overrides whose signature differs from the engine.'],
  ['callers', 'Callers and contracts: for every changed function and property, use find_references and callers. Find code that relied on the old signature, return value, side effects, order or lifetime and was not updated.'],
  ['reflection', 'Reflection and networking: AddDynamic targets without UFUNCTION, renamed reflected names without CoreRedirects, replicated properties missing from GetLifetimeReplicatedProps, state changed on clients, OnRep and RPC mistakes.'],
  ['modules', 'Modules and engine APIs: for every new include, whether the module in the path that find_symbol gives for its main type is a dependency in get_module_outline; editor code in runtime modules, missing _API, private dependencies in public headers, engine APIs that are deprecated or missing in the indexed engine.'],
]

const FINDINGS = {
  type: 'object',
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          file: { type: 'string' },
          line: { type: 'integer' },
          severity: { type: 'string', enum: ['high', 'medium', 'low'] },
          title: { type: 'string' },
          scenario: { type: 'string', description: 'What goes wrong, and when' },
          evidence: { type: 'string', description: 'The code or engine rule that shows it, with file:line' },
          fix: { type: 'string' },
        },
        required: ['file', 'line', 'severity', 'title', 'scenario', 'evidence', 'fix'],
      },
    },
  },
  required: ['findings'],
}

phase('Review')
// A barrier: findings are grouped by file before they are verified
const reviews = await parallel(
  ANGLES.map(([key, focus]) => () =>
    agent(
      `Review an Unreal C++ change from one angle only.\n\n${change}\n\nAngle: ${focus}\n\n` +
        'Report mistakes in the change that alter behavior or break the build. Read whole functions, not only the diff. No style remarks. An empty list is a good answer. ' + TOOLS,
      { label: `review:${key}`, phase: 'Review', schema: FINDINGS },
    ),
  ),
)
const failed = ANGLES.filter((_, i) => !reviews[i]).map(([key]) => key)
if (failed.length) {
  log(`Not reviewed: ${failed.join(', ')}`)
}

const RANK = { high: 0, medium: 1, low: 2 }
const bySeverity = (a, b) => RANK[a.severity] - RANK[b.severity]

// One skeptic for each file, so that the same mistake found from two angles is judged once
const byFile = new Map()
for (const f of reviews.filter(Boolean).flatMap(r => r.findings)) {
  const key = f.file.replace(/\\/g, '/').toLowerCase()
  byFile.set(key, [...(byFile.get(key) || []), f])
}
const groups = [...byFile.values()].map(g => g.sort(bySeverity)).sort((a, b) => bySeverity(a[0], b[0]))
const skipped = groups.slice(MAX_VERIFIED_FILES).flat()
if (skipped.length) {
  log(`${skipped.length} findings in ${groups.length - MAX_VERIFIED_FILES} files with lower severity are listed without verification`)
}

phase('Verify')
const verdicts = await parallel(
  groups.slice(0, MAX_VERIFIED_FILES).map(group => () =>
    agent(
      `Try to disprove each of these findings about an Unreal C++ change.\n\n${change}\n\n` +
        group.map((f, i) => `Finding ${i}: ${f.title}\nAt ${f.file}:${f.line}\nScenario: ${f.scenario}\nEvidence given: ${f.evidence}`).join('\n\n') +
        '\n\nRead the code yourself, including base classes, callers and the engine implementation. If something already prevents it, or you cannot show a way to reach it, it is not real. ' +
        'If two findings describe the same mistake, set duplicateOf on the second to the index of the first. Return one result for each finding. ' + TOOLS,
      {
        label: `verify:${group[0].file.split(/[\\/]/).pop()}`,
        phase: 'Verify',
        schema: {
          type: 'object',
          properties: {
            results: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  index: { type: 'integer' },
                  real: { type: 'boolean' },
                  duplicateOf: { type: 'integer', description: '-1 if it is not a duplicate' },
                  reason: { type: 'string', description: 'With file:line' },
                  severity: { type: 'string', enum: ['high', 'medium', 'low'] },
                },
                required: ['index', 'real', 'duplicateOf', 'reason', 'severity'],
              },
            },
          },
          required: ['results'],
        },
      },
    ),
  ),
)

const findings = []
const disproved = []
const notVerified = []
groups.slice(0, MAX_VERIFIED_FILES).forEach((group, g) => {
  const results = new Map(((verdicts[g] && verdicts[g].results) || []).map(r => [r.index, r]))
  group.forEach((f, i) => {
    const r = results.get(i)
    if (!r) {
      notVerified.push(f)
    } else if (!r.real) {
      disproved.push({ title: f.title, file: f.file, line: f.line, because: r.reason })
    } else {
      const original = r.duplicateOf < i ? results.get(r.duplicateOf) : undefined
      if (!original || !original.real) {
        findings.push({ ...f, severity: r.severity, confirmedBecause: r.reason })
      }
    }
  })
})

return {
  summary: scope.summary,
  findings: findings.sort(bySeverity),
  disproved,
  notVerified: [...notVerified, ...skipped],
  anglesNotReviewed: failed,
  notCovered: 'Blueprints and assets are not indexed, and nothing was compiled.',
}
