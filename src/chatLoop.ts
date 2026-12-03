import * as vscode from 'vscode';
import { TOOL_AGENT_PROMPT } from './agentInstructions';
import { capOutput, runTool, ToolContext, toolJsonSchema, TOOLS } from './tools';

/** Conservative for code: budgets are computed with fewer characters per token than outlines average. */
const CHARS_PER_TOKEN = 3;
/** Older tool results are elided once the conversation passes this share of the model's input limit. */
const ELIDE_AT = 0.7;
/** The share of the input limit the project map may take in the first message. */
const INDEX_SHARE = 0.3;

/** The tools that change project memory. */
export const WRITE_TOOLS: ReadonlySet<string> = new Set(['remember', 'update_note', 'forget']);

export type Message = vscode.LanguageModelChatMessage;

interface ToolResultRef {
    message: number;
    part: number;
    call: string;
    elided?: boolean;
}

export interface ChatLoopOptions {
    model: vscode.LanguageModelChat;
    toolContext: ToolContext;
    prompt: string;
    /** Where to find names to look up when the model can't call tools; the prompt by default. */
    lookupText?: string;
    /** Earlier turns of the conversation. */
    history?: Message[];
    /** Which tools the model gets; all of them by default. */
    includeTool?(name: string): boolean;
    maxRounds: number;
    token: vscode.CancellationToken;
    onText?(text: string): void;
    onProgress?(message: string): void;
    /** Called once for each range of code a tool returned. */
    onRead?(file: string, start: number, end: number): void;
    /** Called when a tool changed project memory. */
    onWrite?(tool: string, result: string): void;
}

export interface ChatLoopResult {
    /** "stopped" means the model was still calling tools after `maxRounds`. */
    outcome: 'answered' | 'stopped' | 'cancelled' | 'error';
    error?: string;
    rounds: number;
    toolCalls: string[];
    read: string[];
    /** Estimated: the language model API doesn't report token counts. */
    maxPromptTokens: number;
}

const partChars = (part: unknown): number => {
    if (part instanceof vscode.LanguageModelTextPart) {
        return part.value.length;
    }
    if (part instanceof vscode.LanguageModelToolResultPart) {
        return part.content.reduce((n: number, p) => n + partChars(p), 0);
    }
    if (part instanceof vscode.LanguageModelToolCallPart) {
        return part.name.length + JSON.stringify(part.input).length;
    }
    return 0;
};

export const messageChars = (message: Message) => message.content.reduce((n: number, p) => n + partChars(p), 0);

/** Replaces the oldest tool results with a note until the conversation fits in `maxChars`. */
export function elideToolResults(messages: Message[], results: ToolResultRef[], maxChars: number): number {
    let total = messages.reduce((n, m) => n + messageChars(m), 0);
    let elided = 0;
    for (const ref of results) {
        if (total <= maxChars) {
            break;
        }
        if (ref.elided) {
            continue;
        }
        const parts = [...messages[ref.message].content];
        const original = parts[ref.part];
        if (!(original instanceof vscode.LanguageModelToolResultPart)) {
            continue;
        }
        const note = new vscode.LanguageModelToolResultPart(original.callId, [
            new vscode.LanguageModelTextPart(`[Result removed to save context. Call ${ref.call} again if you still need it.]`),
        ]);
        parts[ref.part] = note;
        messages[ref.message] = vscode.LanguageModelChatMessage.User(parts as vscode.LanguageModelToolResultPart[]);
        total -= partChars(original) - partChars(note);
        ref.elided = true;
        elided++;
    }
    return elided;
}

const describeCall = (call: vscode.LanguageModelToolCallPart) => {
    const args = JSON.stringify(call.input ?? {});
    return `${call.name}(${args.length > 80 ? `${args.slice(0, 77)}...` : args})`;
};

/** CamelCase identifiers and qualified names in a prompt, for when the model can't call tools itself. */
export function identifiersIn(prompt: string): string[] {
    const found = prompt.match(/\b[A-Za-z_]\w*(?:::[A-Za-z_]\w*)+|\b[A-Z][a-z0-9]*[A-Z]\w*\b/g) ?? [];
    return [...new Set(found)].slice(0, 5);
}

function isToolSupportError(e: unknown): boolean {
    return /tool/i.test(String((e as Error)?.message ?? e)) && !(e instanceof vscode.CancellationError);
}

/**
 * Answers a prompt with a VS Code chat model and the index tools: starts from the project map, runs the
 * tools the model asks for, and drops old results before its context fills up. Independent of any chat
 * UI, so evaluation runs use it too.
 */
export async function runChatLoop(options: ChatLoopOptions): Promise<ChatLoopResult> {
    const { model, toolContext, prompt, token } = options;
    const includeTool = options.includeTool ?? (() => true);
    const maxRounds = Math.max(1, options.maxRounds);
    const budget = model.maxInputTokens * CHARS_PER_TOKEN;
    const seen = new Set<string>();
    const read: string[] = [];
    const toolCalls: string[] = [];
    const ctx: ToolContext = {
        ...toolContext,
        onRead: (file, start, end, label) => {
            const key = `${file}:${start}-${end}`;
            if (!seen.has(key)) {
                seen.add(key);
                read.push(label);
                options.onRead?.(file, start, end);
            }
        },
    };

    const index = await runTool('get_index', {}, toolContext);
    const map = capOutput(index.text, 'Call get_module_outline or find_symbol for more.', Math.floor(budget * INDEX_SHARE));
    const messages: Message[] = [
        vscode.LanguageModelChatMessage.User(`${TOOL_AGENT_PROMPT}\n\nThe project index (what get_index returns):\n\n${map}`),
        vscode.LanguageModelChatMessage.Assistant('I have the project index and will look up what I need with the tools.'),
        ...(options.history ?? []),
        vscode.LanguageModelChatMessage.User(prompt),
    ];
    const tools: vscode.LanguageModelChatTool[] = TOOLS.filter(t => includeTool(t.name)).map(t => ({
        name: t.name,
        description: t.description,
        inputSchema: toolJsonSchema(t),
    }));
    const results: ToolResultRef[] = [];
    let useTools = true;
    let largestPrompt = 0;
    const finish = (outcome: ChatLoopResult['outcome'], rounds: number, error?: string): ChatLoopResult => ({
        outcome,
        error,
        rounds,
        toolCalls,
        read: read.slice(0, 30),
        maxPromptTokens: Math.round(largestPrompt / 3.5),
    });
    const fail = (e: unknown, rounds: number): ChatLoopResult => {
        if (e instanceof vscode.CancellationError) {
            return finish('cancelled', rounds);
        }
        return finish('error', rounds, e instanceof vscode.LanguageModelError ? `${e.message} (${e.code})` : String((e as Error)?.message ?? e));
    };

    for (let round = 1; round <= maxRounds; round++) {
        elideToolResults(messages, results, budget * ELIDE_AT);
        largestPrompt = Math.max(largestPrompt, messages.reduce((n, m) => n + messageChars(m), 0));
        let response: vscode.LanguageModelChatResponse;
        try {
            response = await model.sendRequest(messages, useTools ? { tools, justification: 'Look up code in the Unreal LLM Index' } : {}, token);
        } catch (e) {
            if (useTools && round === 1 && isToolSupportError(e)) {
                // The model can't call tools: answer from the index plus lookups of the names in the question
                useTools = false;
                const lookups: string[] = [];
                for (const name of identifiersIn(options.lookupText ?? prompt)) {
                    lookups.push(`find_symbol("${name}"):\n${(await runTool('find_symbol', { query: name, limit: 5 }, ctx)).text}`);
                }
                messages[messages.length - 1] = vscode.LanguageModelChatMessage.User(
                    `${prompt}\n\n(The model cannot call tools, so here are lookups of names in the question.)\n\n${lookups.join('\n\n')}`,
                );
                options.onProgress?.('This model cannot call tools; answering from the index');
                round--;
                continue;
            }
            return fail(e, round);
        }

        const text: string[] = [];
        const calls: vscode.LanguageModelToolCallPart[] = [];
        try {
            for await (const part of response.stream) {
                if (part instanceof vscode.LanguageModelTextPart) {
                    options.onText?.(part.value);
                    text.push(part.value);
                } else if (part instanceof vscode.LanguageModelToolCallPart) {
                    calls.push(part);
                }
            }
        } catch (e) {
            return fail(e, round);
        }
        if (!calls.length || token.isCancellationRequested) {
            return finish('answered', round);
        }

        messages.push(vscode.LanguageModelChatMessage.Assistant([...(text.length ? [new vscode.LanguageModelTextPart(text.join(''))] : []), ...calls]));
        const parts: vscode.LanguageModelToolResultPart[] = [];
        for (const call of calls) {
            const label = describeCall(call);
            options.onProgress?.(label);
            toolCalls.push(label);
            const result = includeTool(call.name)
                ? await runTool(call.name, call.input, ctx)
                : { text: `Error: ${call.name} is not available here.`, isError: true };
            if (WRITE_TOOLS.has(call.name) && !result.isError) {
                options.onWrite?.(call.name, result.text);
            }
            results.push({ message: messages.length, part: parts.length, call: label });
            parts.push(new vscode.LanguageModelToolResultPart(call.callId, [new vscode.LanguageModelTextPart(result.text)]));
        }
        messages.push(vscode.LanguageModelChatMessage.User(parts));
    }
    return finish('stopped', maxRounds);
}
