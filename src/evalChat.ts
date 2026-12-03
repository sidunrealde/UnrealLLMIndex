import * as vscode from 'vscode';
import { runChatLoop, WRITE_TOOLS } from './chatLoop';
import { checkAnswer, EvalQuestion, EvalReport, EvalResult, gradingPrompt, parseGrade, summarize } from './eval';
import { ToolContext } from './tools';

export interface ChatEvalOptions {
    model: vscode.LanguageModelChat;
    questions: EvalQuestion[];
    project: string;
    toolContext: ToolContext;
    maxToolRounds: number;
    grade?: boolean;
    config?: EvalReport['config'];
    token: vscode.CancellationToken;
    onProgress?(done: number, total: number, id: string): void;
}

async function ask(model: vscode.LanguageModelChat, prompt: string, token: vscode.CancellationToken): Promise<string> {
    const response = await model.sendRequest([vscode.LanguageModelChatMessage.User(prompt)], {}, token);
    let text = '';
    for await (const part of response.stream) {
        if (part instanceof vscode.LanguageModelTextPart) {
            text += part.value;
        }
    }
    return text;
}

/**
 * Answers each question with a VS Code chat model and the index tools, such as a self-hosted model added
 * as a Custom Endpoint, so no endpoint details are needed. Memory is read but never written.
 */
export async function runEvalInChat(options: ChatEvalOptions): Promise<EvalReport> {
    const results: EvalResult[] = [];
    for (const [i, question] of options.questions.entries()) {
        if (options.token.isCancellationRequested) {
            break;
        }
        options.onProgress?.(i, options.questions.length, question.id);
        const started = Date.now();
        let answer = '';
        try {
            const { outcome, error, rounds, toolCalls, maxPromptTokens } = await runChatLoop({
                model: options.model,
                toolContext: options.toolContext,
                prompt: question.question,
                includeTool: name => !WRITE_TOOLS.has(name),
                maxRounds: options.maxToolRounds,
                token: options.token,
                onText: text => {
                    answer += text;
                },
            });
            if (outcome === 'stopped') {
                answer += `\n\n_Stopped after ${rounds} rounds of tool calls._`;
            }
            const checks = checkAnswer(question, answer, toolCalls);
            let grade: EvalResult['grade'];
            if (options.grade && question.reference && !error) {
                grade = parseGrade(await ask(options.model, gradingPrompt(question, answer), options.token));
            }
            results.push({
                id: question.id,
                question: question.question,
                answer,
                toolCalls,
                rounds,
                ms: Date.now() - started,
                promptTokens: maxPromptTokens,
                promptTokensEstimated: true,
                checks,
                pass: !error && checks.every(c => c.pass),
                grade,
                error,
            });
        } catch (e: any) {
            results.push({ id: question.id, question: question.question, answer, toolCalls: [], rounds: 0, ms: Date.now() - started, checks: [], pass: false, error: String(e?.message ?? e) });
        }
    }
    options.onProgress?.(results.length, options.questions.length, '');
    return {
        kit: 1,
        createdAt: new Date().toISOString(),
        runner: 'vscode',
        model: `${options.model.name} (${options.model.vendor})`,
        project: options.project,
        config: options.config ?? {},
        summary: summarize(results),
        results,
    };
}
