import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';

/*
 * Runs the kit's Claude Code workflows with stand-ins for the functions Claude Code gives them.
 */

const DIR = path.join(__dirname, '../kit/workflows');
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

interface Call {
    prompt: string;
    label: string;
    phase: string;
}

type Answer = (call: Call) => unknown;

/** Every required property has to be declared, and Claude Code wants an object at the root. */
function checkSchema(schema: any, root = true) {
    if (root) {
        expect(schema.type).toBe('object');
    }
    if (schema.type === 'object') {
        expect(Object.keys(schema.properties).sort()).toEqual(expect.arrayContaining([...schema.required].sort()));
        Object.values(schema.properties).forEach(p => checkSchema(p, false));
    } else if (schema.type === 'array') {
        checkSchema(schema.items, false);
    } else {
        expect(['string', 'integer', 'boolean']).toContain(schema.type);
    }
}

/** Throws if an answer doesn't have the shape its schema asks for, so that the tests can't drift from the scripts. */
function checkAnswer(value: any, schema: any, at = 'answer') {
    switch (schema.type) {
        case 'object':
            schema.required.forEach((key: string) => {
                if (!(key in value)) {
                    throw new Error(`${at}.${key} is missing`);
                }
            });
            Object.entries(value).forEach(([key, v]) => checkAnswer(v, schema.properties[key], `${at}.${key}`));
            break;
        case 'array':
            value.forEach((v: any, i: number) => checkAnswer(v, schema.items, `${at}[${i}]`));
            break;
        case 'integer':
            expect(Number.isInteger(value), at).toBe(true);
            break;
        default:
            expect(typeof value, at).toBe(schema.type);
            if (schema.enum) {
                expect(schema.enum, at).toContain(value);
            }
    }
}

async function run(name: string, answer: Answer, args?: unknown) {
    const source = fs.readFileSync(path.join(DIR, `${name}.js`), 'utf8').replace(/\r\n/g, '\n');
    expect(source.startsWith('export const meta = {\n')).toBe(true);
    // These make a run impossible to resume, or don't exist
    expect(source).not.toMatch(/Date\.now|Math\.random|new Date\(\)|require\(|^import /m);
    const calls: Call[] = [];
    const logs: string[] = [];
    let current = '';
    const phase = (title: string) => (current = title);
    const agent = async (prompt: string, opts: any) => {
        checkSchema(opts.schema);
        expect(prompt).not.toMatch(/undefined|\[object Object\]|NaN/);
        const call = { prompt, label: opts.label, phase: opts.phase ?? current };
        calls.push(call);
        const result = answer(call);
        if (result) {
            checkAnswer(result, opts.schema);
        }
        return result ?? null;
    };
    const parallel = (thunks: (() => Promise<unknown>)[]) =>
        Promise.all(thunks.map(async thunk => {
            try {
                return (await thunk()) ?? null;
            } catch (e) {
                if (e instanceof Error && e.message === 'out of budget') {
                    return null;
                }
                throw e;
            }
        }));
    const pipeline = (items: unknown[], ...stages: ((result: any, item: any, i: number) => unknown)[]) =>
        parallel(items.map((item, i) => async () => {
            let result: unknown = item;
            for (const stage of stages) {
                result = await stage(result, item, i);
            }
            return result;
        }));
    const body = source.replace('export const meta', 'const meta');
    const [meta, result] = await new AsyncFunction('agent', 'parallel', 'pipeline', 'phase', 'log', 'args', body.replace(/^const meta = [\s\S]*?^}$/m, m => `${m}\nconst run = async () => {`) + '\n}\nreturn [meta, await run()]')(
        agent, parallel, pipeline, phase, (m: string) => logs.push(m), args,
    );
    expect(meta.name).toBe(name);
    // Claude Code may start a workflow by itself; these are too costly for that
    expect(meta.description).toContain('only when asked for');
    expect(meta.whenToUse).toMatch(/^Only when .*Otherwise use the unreal-[a-z]+ skill/);
    const titles = meta.phases.map((p: any) => p.title);
    expect(calls.map(c => c.phase).filter(p => !titles.includes(p))).toEqual([]);
    return { result, calls, logs, titles };
}

const labels = (calls: Call[]) => calls.map(c => c.label);

describe('unreal-deep-review', () => {
    const scope = { diffCommand: 'git diff HEAD', summary: 'Adds a pickup', files: [{ path: 'Source/A.cpp', symbols: ['AA::BeginPlay'] }, { path: 'Source/B.h', symbols: [] }] };
    const finding = (file: string, line: number, severity: string, title: string) => ({ file, line, severity, title, scenario: 's', evidence: 'e', fix: 'f' });
    const verdict = (index: number, real: boolean, duplicateOf = -1, severity = 'high') => ({ index, real, duplicateOf, reason: `because ${index}`, severity });

    it('reviews from every angle, judges findings per file and merges duplicates', async () => {
        const { result, calls, titles } = await run('unreal-deep-review', ({ label }) => {
            switch (label) {
                case 'scope':
                    return scope;
                case 'review:lifetime':
                    return { findings: [finding('Source\\A.cpp', 4, 'low', 'raw pointer'), finding('Source/B.h', 9, 'medium', 'unused')] };
                case 'review:framework':
                    return { findings: [finding('Source/A.cpp', 4, 'high', 'no Super'), finding('source/a.cpp', 5, 'medium', 'pointer again')] };
                case 'verify:B.h':
                    return { results: [verdict(0, false)] };
                case 'verify:A.cpp':
                case 'verify:a.cpp':
                    // Sorted by severity: no Super, pointer again, raw pointer
                    return { results: [verdict(0, true), verdict(1, true, -1, 'low'), verdict(2, true, 1)] };
                default:
                    return { findings: [] };
            }
        });
        expect(labels(calls)).toEqual(['scope', 'review:lifetime', 'review:framework', 'review:callers', 'review:reflection', 'review:modules', 'verify:A.cpp', 'verify:B.h']);
        expect(calls.map(c => c.phase)).toEqual(['Scope', ...Array(5).fill('Review'), 'Verify', 'Verify']);
        expect(titles).toEqual(['Scope', 'Review', 'Verify']);
        expect(calls[1].prompt).toContain('See it with: git diff HEAD');
        expect(calls[1].prompt).toContain('- Source/B.h: whole file');
        expect(result.findings.map((f: any) => [f.title, f.severity])).toEqual([['no Super', 'high'], ['pointer again', 'low']]);
        expect(result.disproved).toEqual([{ title: 'unused', file: 'Source/B.h', line: 9, because: 'because 0' }]);
        expect(result.notVerified).toEqual([]);
    });

    it('keeps a finding whose original was disproved, and says what wasn\'t verified or reviewed', async () => {
        const { result, logs } = await run('unreal-deep-review', ({ label }) => {
            if (label === 'scope') {
                return { ...scope, diffCommand: '' };
            }
            if (label === 'review:callers') {
                return { findings: [finding('A.cpp', 1, 'high', 'first'), finding('A.cpp', 2, 'high', 'second'), finding('A.cpp', 3, 'low', 'third')] };
            }
            if (label === 'verify:A.cpp') {
                return { results: [verdict(0, false), verdict(1, true, 0)] };
            }
            return label === 'review:modules' ? null : { findings: [] };
        });
        expect(result.findings.map((f: any) => f.title)).toEqual(['second']);
        expect(result.notVerified.map((f: any) => f.title)).toEqual(['third']);
        expect(result.anglesNotReviewed).toEqual(['modules']);
        expect(logs).toContain('Not reviewed: modules');
    });

    it('verifies the worst files first and lists the rest', async () => {
        const { result, calls, logs } = await run('unreal-deep-review', ({ label }) => {
            if (label === 'scope') {
                return scope;
            }
            if (label === 'review:lifetime') {
                return { findings: Array.from({ length: 20 }, (_, i) => finding(`F${i}.cpp`, 1, i === 19 ? 'high' : 'low', `t${i}`)) };
            }
            return label.startsWith('verify') ? null : { findings: [] };
        });
        expect(labels(calls).filter(l => l.startsWith('verify'))).toHaveLength(12);
        expect(labels(calls)[6]).toBe('verify:F19.cpp');
        expect(result.notVerified).toHaveLength(20);
        expect(logs.at(-1)).toContain('8 findings in 8 files');
    });

    it('stops when there is nothing to review, and takes a target as text or as an object', async () => {
        for (const [args, text] of [[undefined, 'uncommitted changes'], ['feature/x', 'described by: feature/x'], [{ target: 'HEAD~2' }, 'described by: HEAD~2']] as const) {
            const { result, calls } = await run('unreal-deep-review', () => ({ ...scope, files: [] }), args);
            expect(calls).toHaveLength(1);
            expect(calls[0].prompt).toContain(text);
            expect(result.findings).toEqual([]);
        }
        expect((await run('unreal-deep-review', () => null)).result.findings).toEqual([]);
    });
});

describe('unreal-upgrade-audit', () => {
    const scope = { projectEngine: '5.4', indexedEngine: '5.8', targetEngine: '5.8', targetMatches: true, missingPlugins: ['OldPlugin'], batches: [{ name: 'Core', files: ['A.cpp'] }, { name: 'UI', files: ['B.cpp'] }] };
    const issue = (symbol: string, kind: string, places: string[]) => ({ symbol, kind, places, usedAs: 'u', engineHas: 'nothing', fix: 'f' });

    it('audits batches, checks breaks a second time and merges them by symbol', async () => {
        const { result, calls } = await run('unreal-upgrade-audit', ({ label }) => {
            switch (label) {
                case 'scope':
                    return scope;
                case 'audit:Core':
                    return { checkedSymbols: 10, issues: [issue('UOld::Go', 'breaks', ['A.cpp:1']), issue('UDep::X', 'deprecated', ['A.cpp:2']), issue('UFine', 'breaks', ['A.cpp:3'])] };
                case 'audit:UI':
                    return { checkedSymbols: 5, issues: [issue('UOld::Go', 'breaks', ['B.cpp:7'])] };
                default:
                    return { real: !label.includes('UFine'), reason: 'r', fix: 'checked fix' };
            }
        });
        expect(labels(calls).sort()).toEqual(['audit:Core', 'audit:UI', 'scope', 'verify:UFine', 'verify:UOld::Go', 'verify:UOld::Go']);
        expect(result.breaks).toMatchObject([{ symbol: 'UOld::Go', places: ['A.cpp:1', 'B.cpp:7'], verified: true, fix: 'checked fix' }]);
        expect(result.deprecated).toMatchObject([{ symbol: 'UDep::X', verified: false }]);
        expect(result).toMatchObject({ from: '5.4', to: '5.8', checkedSymbols: 15, notAudited: [], missingPlugins: ['OldPlugin'] });
    });

    it('refuses to compare with the wrong engine', async () => {
        const wrong = await run('unreal-upgrade-audit', () => ({ ...scope, indexedEngine: '5.4', targetMatches: false }), 'What breaks in 5.8?');
        expect(wrong.calls).toHaveLength(1);
        expect(wrong.calls[0].prompt).toContain('asked for: "What breaks in 5.8?"');
        expect(wrong.result.error).toContain('The indexed engine is 5.4, and the target is 5.8.');
        const none = await run('unreal-upgrade-audit', () => ({ ...scope, indexedEngine: '', targetMatches: false }));
        expect(none.result.error).toContain('The indexed engine is missing,');
        expect((await run('unreal-upgrade-audit', () => null)).result.error).toBeTruthy();
    });

    it('limits the work, and says what it left out', async () => {
        const { result, calls, logs } = await run('unreal-upgrade-audit', ({ label }) => {
            if (label === 'scope') {
                return { ...scope, batches: Array.from({ length: 14 }, (_, i) => ({ name: `b${i}`, files: ['x'] })) };
            }
            if (label === 'audit:b1') {
                return null;
            }
            if (label.startsWith('audit')) {
                return { checkedSymbols: 1, issues: Array.from({ length: 6 }, (_, i) => issue(`${label}${i}`, 'breaks', ['x:1'])) };
            }
            if (label.endsWith('b00')) {
                throw new Error('out of budget');
            }
            return { real: true, reason: 'r', fix: 'f' };
        });
        expect(labels(calls).filter(l => l.startsWith('audit'))).toHaveLength(12);
        expect(labels(calls).filter(l => l.startsWith('verify'))).toHaveLength(40);
        expect(result.notAudited).toEqual(['b1', 'b12', 'b13']);
        // 11 batches answered; none of their issues is lost
        expect(result.breaks).toHaveLength(66);
        expect(result.breaks.filter((b: any) => !b.verified)).toHaveLength(27);
        expect(logs.join('\n')).toContain('Not audited: b12 (1 files), b13 (1 files)');
        expect(logs.at(-1)).toContain('26 claims beyond the first 40');
    });
});

describe('unreal-map-project', () => {
    const claim = (text: string) => ({ text, kind: 'gotcha', about: ['AA'], evidence: 'A.cpp:1' });
    const module = (...claims: object[]) => ({ purpose: 'p', keyTypes: [], startsFrom: 's', connections: [], claims });

    it('only passes on claims that were checked, and saves nothing itself', async () => {
        const { result, calls } = await run('unreal-map-project', ({ label }) => {
            switch (label) {
                case 'scope':
                    return { modules: ['Game', 'UI', 'Empty'], known: ['Already there'] };
                case 'read:Game':
                    return module(claim('right'), claim('wrong'), claim('nearly'), claim('forgotten'));
                case 'read:Empty':
                    return module();
                case 'read:UI':
                    return module(claim('unchecked'));
                case 'check:Game':
                    return { results: [{ index: 0, holds: true, correction: '' }, { index: 1, holds: false, correction: '' }, { index: 2, holds: false, correction: 'corrected' }] };
                case 'combine':
                    return { overview: '# Overview', notes: [{ text: 'right', kind: 'gotcha', about: ['AA'] }] };
                default:
                    return null;
            }
        }, 'combat');
        expect(labels(calls).sort()).toEqual(['check:Game', 'check:UI', 'combine', 'read:Empty', 'read:Game', 'read:UI', 'scope']);
        expect(calls[0].prompt).toContain('matter for: combat');
        expect(calls.find(c => c.label === 'read:UI')!.prompt).toContain('- Already there');
        const combine = calls.find(c => c.label === 'combine')!.prompt;
        expect(combine).toContain('corrected');
        expect(combine).not.toMatch(/wrong|nearly|forgotten|unchecked/);
        expect(result).toMatchObject({ overview: '# Overview', proposedNotes: [{ text: 'right' }], notRead: [] });
        expect(calls.every(c => c.label === 'combine' || c.prompt.includes('Do not change any files or project memory'))).toBe(true);
        expect(result.next).toContain('Save the notes they agree to');
    });

    it('still gives a result when the last step fails, and lists modules it left out', async () => {
        const { result, logs } = await run('unreal-map-project', ({ label }) => {
            if (label === 'scope') {
                return { modules: Array.from({ length: 12 }, (_, i) => `M${i}`), known: [] };
            }
            if (label === 'read:M0' || label === 'combine') {
                return null;
            }
            return label.startsWith('read') ? module(claim('c')) : { results: [{ index: 0, holds: true, correction: '' }] };
        });
        expect(result.notRead).toEqual(['M0', 'M10', 'M11']);
        expect(result.proposedNotes).toHaveLength(9);
        expect(result.overview).toContain('## M1');
        expect(logs[0]).toContain('Not read: M10, M11');
    });

    it('reports when there is nothing to read', async () => {
        expect((await run('unreal-map-project', () => ({ modules: [], known: [] }))).result.error).toContain('No modules');
        expect((await run('unreal-map-project', ({ label }) => (label === 'scope' ? { modules: ['A'], known: [] } : null))).result.error).toBe('No module could be read.');
    });
});
