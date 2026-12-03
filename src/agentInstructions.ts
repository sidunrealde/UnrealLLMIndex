import { ProjectIndex } from './indexer';
import { exampleFile, outlineFilePath, UNREAL_CONVENTIONS } from './outline';

export const SECTION_START = '<!-- unreal-llm-index:start -->';
export const SECTION_END = '<!-- unreal-llm-index:end -->';

/**
 * The MCP server's name in VS Code and Claude Code. Agent files refer to its tools as `<name>/*`. VS Code's
 * Local harness turns a label into that name (lower case, hyphens), but its Copilot harness compares it with
 * the label as it is, so the label has to be the name already.
 */
export const MCP_SERVER_NAME = 'unreal-llm-index';

/** A project's server name: the plain name for the first project, with the project's name for the others. */
export function mcpServerName(project: string, first: boolean): string {
    const slug = project.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return first || !slug ? MCP_SERVER_NAME : `${MCP_SERVER_NAME}-${slug}`;
}

/**
 * Instructions for coding agents, written between markers into the project's AGENTS.md.
 * Many agents read AGENTS.md automatically; the rest can be pointed at it.
 */
export function renderAgentsSection(index: ProjectIndex): string {
    const example = exampleFile(index);
    const outline = example ? `\`.llm-index/${outlineFilePath(example.module, example.rel)}\`` : '`.llm-index/files/<Module>/<path>.md`';
    const symbol = example?.qualified ?? 'AMyActor::BeginPlay';
    return [
        SECTION_START,
        '## Navigating this Unreal Engine project',
        '',
        'This project has an LLM index in `.llm-index/`, kept up to date by the Unreal LLM Index extension. Use it instead of reading whole source files:',
        '',
        '1. Read `.llm-index/INDEX.md` first. It lists the modules, their dependencies, every source file with the types it declares, and the engine and plugins the project uses.',
        '2. For one module, read `.llm-index/modules/<Module>.md`: its classes with their function and property names.',
        `3. For one file, read \`.llm-index/files/<Module>/<path>.md\` (e.g. ${outline}): every declaration with line numbers, and \`→ file:lines\` links to implementations.`,
        '4. Then read only the line ranges you need from the actual source file.',
        '',
        `If the \`unreal-llm-index\` MCP tools are available, prefer them: \`find_symbol\` locates a class or function by name, \`read_symbol\` returns just its code (e.g. \`${symbol}\`), \`find_references\` and \`callers\` show where it is used, and \`search_code\` searches the source. ` +
            'They also cover the engine and its plugins: pass `scope: "engine"` for engine classes such as `ACharacter`, and use `list_plugins` to see which plugins the project enables.',
        '',
        'Project memory: `.llm-memory/` holds notes (decisions, facts, gotchas, open tasks) linked to the code they are about, and INDEX.md lists open tasks and recent decisions. ' +
            'Read the notes about code before changing it; with the MCP tools, save new ones with `remember`.',
        '',
        UNREAL_CONVENTIONS,
        SECTION_END,
    ].join('\n');
}

const TOOL_STEPS = [
    '1. Call get_index once at the start: it lists the project\'s modules, files and types, and the engine version and plugins the project uses.',
    '2. Use find_symbol to locate something by name. It searches the project and the engine (scope "all"); use scope "engine" for engine classes such as ACharacter or UCharacterMovementComponent.',
    '3. Use get_file_outline or get_module_outline to understand a file or module. Engine modules work too (e.g. "Engine" with a filter such as "GameFramework").',
    '4. Use read_symbol (e.g. "ACharacter::Jump") or read_lines to see code. Fetch only the lines you need; never read whole files, especially engine files.',
    '5. Use find_references to see where a function, type, property or delegate is used (calls, bindings, overrides) before changing it, and callers to trace who calls a function, a few levels up with depth.',
    '6. Use search_code with a short regex if you only know what the code does. For engine code pass scope "engine", optionally with a module, plugin or folder as path_filter.',
    '7. Use list_plugins to see which engine and Marketplace plugins the project enables.',
    '8. Project memory carries decisions across sessions. get_index lists open tasks and recent decisions, and read_symbol and get_file_outline show notes about the code you read: follow them. ' +
        'If a note is marked possibly outdated, check the code, then confirm it with update_note(id) or correct it. ' +
        'When you and the user decide something, learn something non-obvious about the code, hit a gotcha, or leave work unfinished, save it with remember, attached to the symbols involved.',
];

/** System prompt for agents that have the tools (agent-smoke, evaluation runs and the @unreal participant). */
export const TOOL_AGENT_PROMPT = [
    'You are working in an Unreal Engine C++ project that is indexed by the unreal-llm-index tools, together with its engine and all engine and Marketplace plugins. Your context is limited, so:',
    ...TOOL_STEPS,
    'Cite file paths with line numbers when you explain code.',
    UNREAL_CONVENTIONS,
].join('\n');

/**
 * The "Unreal" custom agent for VS Code chat. `servers` are the MCP servers whose tools it may use.
 * The extension bundles the version for the default name; the Copy command writes one per workspace.
 */
export function renderAgentFile(servers: string[] = [MCP_SERVER_NAME]): string {
    const tools = [...servers.map(name => `${name}/*`), 'read', 'search', 'edit', 'execute', 'todo'];
    return [
        '---',
        'name: Unreal',
        'description: Unreal Engine C++ help that uses the Unreal LLM Index of this project, its engine, and engine and Marketplace plugins.',
        'argument-hint: Ask about your UE C++ code, engine classes or plugins',
        `tools: [${tools.map(t => `'${t}'`).join(', ')}]`,
        '---',
        'You are an Unreal Engine C++ assistant for this project. The unreal-llm-index tools index the project\'s own code, the engine it uses, and all engine and Marketplace (Fab) plugins. Use them instead of reading whole files:',
        '',
        ...TOOL_STEPS,
        '',
        'Before changing code, read the declarations involved and follow the conventions of the surrounding code. Cite file paths with line numbers when you explain code.',
        '',
        UNREAL_CONVENTIONS,
        '',
    ].join('\n');
}

export const SAVE_MEMORY_PROMPT = [
    'Save what this conversation established to project memory, so later sessions start from it.',
    'First call recall to see what is already saved. Then, for each decision made, non-obvious fact learned about the code, gotcha found, or task left unfinished,',
    'call remember with one self-contained note of one or two sentences, attached to the symbols or files it is about.',
    'Update notes that changed with update_note instead of adding duplicates, and mark finished tasks done.',
    'Skip anything obvious from the code itself. Finish with one line saying what you saved.',
].join(' ');

export const SHOW_MEMORY_PROMPT = [
    'Show what is in project memory. Call recall once with include_done true and limit 50, and no other filters, then list every note it returns:',
    'open tasks first, then decisions, gotchas, facts, summaries and finished tasks. Keep each note\'s id, its text and what it is about, and point out notes marked possibly outdated.',
    'Don\'t look anything else up, and don\'t change any notes.',
].join(' ');

export interface MemoryCommand {
    /** The skill's folder and slash command in VS Code. */
    skill: string;
    /** The MCP prompt's name, for clients that list prompts as commands. */
    prompt: string;
    title: string;
    description: string;
    argumentHint?: string;
    text: string;
}

/** Project memory commands: skills in VS Code chat, MCP prompts in Claude Code and other clients. */
export const MEMORY_COMMANDS: MemoryCommand[] = [
    {
        skill: 'unreal-save',
        prompt: 'save',
        title: 'Save to project memory',
        description: 'Save this conversation\'s decisions, facts, gotchas and open tasks to the Unreal project\'s memory.',
        argumentHint: 'What to focus on (optional)',
        text: SAVE_MEMORY_PROMPT,
    },
    {
        skill: 'unreal-memory',
        prompt: 'memory',
        title: 'Show project memory',
        description: 'Show the Unreal project\'s memory, with the open tasks, decisions, gotchas and facts from earlier sessions.',
        text: SHOW_MEMORY_PROMPT,
    },
];

/** What a memory command tells the model. */
export function memoryCommandText(command: MemoryCommand): string {
    return command.argumentHint ? `${command.text}

If the user added anything to the command, take it into account.` : command.text;
}

/** A SKILL.md that runs a memory command, only when the user asks for it. */
export function renderSkillFile(command: MemoryCommand): string {
    return [
        '---',
        `name: ${command.skill}`,
        `description: ${command.description}`,
        ...(command.argumentHint ? [`argument-hint: ${command.argumentHint}`] : []),
        'disable-model-invocation: true',
        '---',
        `# ${command.title}`,
        '',
        'Use the unreal-llm-index tools.',
        '',
        memoryCommandText(command),
        '',
    ].join('\n');
}

/** Inserts or replaces the marked section, leaving the rest of the file untouched. */
export function mergeAgentsFile(existing: string | undefined, section: string): string {
    if (!existing?.trim()) {
        return `# AGENTS.md\n\n${section}\n`;
    }
    const eol = existing.includes('\r\n') ? '\r\n' : '\n';
    const block = section.replace(/\n/g, eol);
    const start = existing.indexOf(SECTION_START);
    const end = existing.indexOf(SECTION_END);
    if (start !== -1 && end > start) {
        return existing.slice(0, start) + block + existing.slice(end + SECTION_END.length);
    }
    return `${existing.replace(/\s*$/, '')}${eol}${eol}${block}${eol}`;
}
