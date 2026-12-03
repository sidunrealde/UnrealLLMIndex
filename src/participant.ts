import * as fs from 'fs';
import * as vscode from 'vscode';
import { SAVE_MEMORY_PROMPT } from './agentInstructions';
import { Message, runChatLoop } from './chatLoop';
import { MEMORY_DIR, MemoryNote, MemoryStore, noteLine } from './memory';
import { capOutput, ToolContext } from './tools';

/*
 * @unreal. Deprecated: VS Code runs chat participants only in its Local harness, which it removes in
 * February 2027. The Unreal agent and the skills in skills/ replace it. Nothing else depends on this file.
 */

export const PARTICIPANT_ID = 'unrealLlmIndex.unreal';

export interface ParticipantDeps {
    /** Tools for the project the request is about, or undefined when no Unreal project is open. */
    toolContext(request: vscode.ChatRequest): ToolContext | undefined;
    maxToolRounds(): number;
}

export function registerUnrealParticipant(deps: ParticipantDeps): vscode.Disposable {
    const participant = vscode.chat.createChatParticipant(PARTICIPANT_ID, (request, context, stream, token) => handleChatRequest(request, context, stream, token, deps));
    participant.iconPath = new vscode.ThemeIcon('book');
    return participant;
}

/** Earlier turns with this participant, as text: tool calls and results are not kept between requests. */
export function historyMessages(context: vscode.ChatContext): Message[] {
    const messages: Message[] = [];
    for (const turn of context.history) {
        if (turn instanceof vscode.ChatRequestTurn) {
            messages.push(vscode.LanguageModelChatMessage.User(turn.prompt));
        } else if (turn instanceof vscode.ChatResponseTurn) {
            const text = turn.response
                .filter((p): p is vscode.ChatResponseMarkdownPart => p instanceof vscode.ChatResponseMarkdownPart)
                .map(p => p.value.value)
                .join('');
            // Tool results aren't kept between turns; list what was read so it can be fetched again
            const read: unknown = turn.result.metadata?.read;
            const looked = Array.isArray(read) && read.length ? `\n\n(Looked at: ${read.join(', ')})` : '';
            if (text || looked) {
                messages.push(vscode.LanguageModelChatMessage.Assistant(text + looked));
            }
        }
    }
    return messages;
}

/** The prompt plus the text of files or selections attached with #file or drag and drop. */
function promptWithReferences(request: vscode.ChatRequest, maxChars: number): string {
    const parts = [request.prompt];
    for (const ref of request.references) {
        try {
            const value = ref.value;
            if (value instanceof vscode.Uri) {
                parts.push(`Attached file ${value.fsPath}:\n\`\`\`\n${capOutput(fs.readFileSync(value.fsPath, 'utf8'), 'Use read_lines for the rest.', maxChars)}\n\`\`\``);
            } else if (value instanceof vscode.Location) {
                const lines = fs.readFileSync(value.uri.fsPath, 'utf8').split(/\r?\n/).slice(value.range.start.line, value.range.end.line + 1);
                parts.push(`Attached ${value.uri.fsPath}:${value.range.start.line + 1}-${value.range.end.line + 1}:\n\`\`\`\n${capOutput(lines.join('\n'), 'Use read_lines for the rest.', maxChars)}\n\`\`\``);
            } else if (typeof value === 'string') {
                parts.push(value);
            }
        } catch {
            // An unreadable attachment is skipped
        }
    }
    return parts.join('\n\n');
}

/** Everything in project memory, open tasks first: the `/memory` command. */
export function renderMemoryOverview(ctx: ToolContext, store: MemoryStore): string {
    const notes = store.list();
    if (!notes.length) {
        return `Project memory is empty. Notes appear in \`${MEMORY_DIR}/\` when the model saves decisions, facts, gotchas and tasks, or when you run \`@unreal /save\`.`;
    }
    const groups: [string, MemoryNote[]][] = [
        ['Open tasks', notes.filter(n => n.kind === 'task' && n.status !== 'done')],
        ['Decisions', notes.filter(n => n.kind === 'decision')],
        ['Gotchas', notes.filter(n => n.kind === 'gotcha')],
        ['Facts', notes.filter(n => n.kind === 'fact')],
        ['Summaries', notes.filter(n => n.kind === 'summary')],
        ['Finished tasks', notes.filter(n => n.kind === 'task' && n.status === 'done')],
    ];
    const out = [`**Project memory**: ${notes.length} notes in \`${MEMORY_DIR}/\``];
    for (const [title, group] of groups.filter(([, g]) => g.length)) {
        out.push('', `**${title}**`, ...group.slice(0, 25).map(n => noteLine(ctx, n, 300)));
        if (group.length > 25) {
            out.push(`- … ${group.length - 25} more`);
        }
    }
    return out.join('\n');
}

const SAVE_TOOLS = new Set(['recall', 'remember', 'update_note']);

export async function handleChatRequest(
    request: vscode.ChatRequest,
    context: vscode.ChatContext,
    stream: vscode.ChatResponseStream,
    token: vscode.CancellationToken,
    deps: ParticipantDeps,
): Promise<vscode.ChatResult> {
    const base = deps.toolContext(request);
    if (!base) {
        stream.markdown('No Unreal Engine project (.uproject) is open in this workspace, so @unreal has nothing to look up.');
        return {};
    }
    const command = request.command;
    if ((command === 'memory' || command === 'save') && !base.memory) {
        stream.markdown('Project memory is off. Turn on `unrealLlmIndex.memory.enabled` to keep notes across sessions.');
        return {};
    }
    if (command === 'memory') {
        stream.markdown(renderMemoryOverview(base, base.memory!));
        return { metadata: { command } };
    }

    const saving = command === 'save';
    let saved = 0;
    const result = await runChatLoop({
        model: request.model,
        toolContext: { ...base, source: '@unreal' },
        prompt: saving ? `${SAVE_MEMORY_PROMPT}${request.prompt.trim() ? `\n\nThe user adds: ${request.prompt.trim()}` : ''}` : promptWithReferences(request, base.limits.maxChars),
        lookupText: request.prompt,
        history: historyMessages(context),
        includeTool: name => !saving || SAVE_TOOLS.has(name),
        maxRounds: deps.maxToolRounds(),
        token,
        onText: text => stream.markdown(text),
        onProgress: message => stream.progress(message),
        onRead: (file, start, end) => stream.reference(new vscode.Location(vscode.Uri.file(file), new vscode.Range(start - 1, 0, Math.max(start, end) - 1, 0))),
        onWrite: (tool, text) => {
            // Memory changes are shown, since @unreal doesn't ask before running tools
            stream.markdown(`\n\n> 📝 ${text}\n\n`);
            if (tool === 'remember') {
                saved++;
            }
        },
    });

    if (result.outcome === 'cancelled') {
        return {};
    }
    if (result.outcome === 'error') {
        stream.markdown(`\n\nThe language model request failed: ${result.error}`);
        return { errorDetails: { message: result.error! } };
    }
    if (result.outcome === 'stopped') {
        stream.markdown(`\n\n_Stopped after ${result.rounds} rounds of tool calls. Ask a narrower question, or raise \`unrealLlmIndex.chat.maxToolRounds\`._`);
    }
    if (saving) {
        stream.markdown(saved ? `\n\n_${saved} note${saved > 1 ? 's' : ''} saved to \`${MEMORY_DIR}/\`._` : '\n\n_Nothing new was saved._');
    }
    const { rounds, toolCalls, read, maxPromptTokens } = result;
    return { metadata: { rounds, toolCalls, read, maxPromptTokens } };
}
