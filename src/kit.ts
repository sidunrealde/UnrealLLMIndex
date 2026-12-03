import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

/*
 * The kit: skills (and, for Claude Code, workflows) that users install into a project and commit.
 * An installed file ends in a line with the hash of its text, so that installing again can update
 * files nobody changed and leave the others alone, without a manifest that would have to stay in step.
 */

export type KitKind = 'skill' | 'workflow';

export interface KitItem {
    kind: KitKind;
    name: string;
    description: string;
    /** The file's text, with LF line endings. */
    text: string;
}

export interface KitTarget {
    id: string;
    label: string;
    /** Folders relative to the workspace folder, for each kind the agent supports. */
    folders: Partial<Record<KitKind, string>>;
}

export const KIT_TARGETS: KitTarget[] = [
    { id: 'copilot', label: 'VS Code chat', folders: { skill: '.github/skills' } },
    { id: 'claude', label: 'Claude Code', folders: { skill: '.claude/skills', workflow: '.claude/workflows' } },
];

export type KitFileState =
    /** Not there yet. */
    | 'missing'
    /** As this version of the kit has it. */
    | 'current'
    /** As an earlier version of the kit had it. */
    | 'outdated'
    /** Changed since it was installed, or not from the kit. */
    | 'edited';

export interface KitFile {
    item: KitItem;
    target: KitTarget;
    /** Relative to the folder it is installed into, with forward slashes. */
    path: string;
    state: KitFileState;
}

export interface KitResult {
    written: KitFile[];
    updated: KitFile[];
    current: KitFile[];
    /** Edited files that were left alone. */
    kept: KitFile[];
}

const NOTE = /\n+(?:<!--|\/\/) Installed by Unreal LLM Index \(([0-9a-f]{12})\)[^\n]*\n*$/;

const normalize = (text: string) => text.replace(/\r\n/g, '\n').trimEnd();
const hashOf = (text: string) => createHash('sha256').update(normalize(text)).digest('hex').slice(0, 12);

/** The first capture of a pattern in a kit file; every file is expected to have it. */
function field(text: string, pattern: RegExp, file: string): string {
    const value = pattern.exec(text)?.[1];
    if (!value) {
        throw new Error(`${file} has no ${pattern.source.includes('name') ? 'name' : 'description'}.`);
    }
    return value;
}

/** Everything in the kit, skills first. */
export function listKit(kitDir: string): KitItem[] {
    const read = (file: string) => `${normalize(fs.readFileSync(path.join(kitDir, file), 'utf8'))}\n`;
    const names = (dir: string) => (fs.existsSync(path.join(kitDir, dir)) ? fs.readdirSync(path.join(kitDir, dir)).sort() : []);
    const skills = names('skills').map((dir): KitItem => {
        const file = `skills/${dir}/SKILL.md`;
        const text = read(file);
        return { kind: 'skill', name: field(text, /^name: (.+)$/m, file), description: field(text, /^description: (.+)$/m, file), text };
    });
    const workflows = names('workflows').map((name): KitItem => {
        const file = `workflows/${name}`;
        const text = read(file);
        return { kind: 'workflow', name: field(text, /^ {2}name: '(.+)',$/m, file), description: field(text, /^ {2}description: '(.+)',$/m, file), text };
    });
    return [...skills, ...workflows];
}

/** A kit item as it's written into a project. */
export function renderKitItem(item: KitItem): string {
    const note = `Installed by Unreal LLM Index (${hashOf(item.text)}). Edited files are kept when you install again.`;
    return `${normalize(item.text)}\n\n${item.kind === 'skill' ? `<!-- ${note} -->` : `// ${note}`}\n`;
}

function stateOf(file: string, item: KitItem): KitFileState {
    if (!fs.existsSync(file)) {
        return 'missing';
    }
    const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    const note = NOTE.exec(text);
    const body = note ? text.slice(0, note.index) : text;
    if (hashOf(body) === hashOf(item.text)) {
        return 'current';
    }
    return note && note[1] === hashOf(body) ? 'outdated' : 'edited';
}

const relativePath = (item: KitItem, folder: string) => (item.kind === 'skill' ? `${folder}/${item.name}/SKILL.md` : `${folder}/${item.name}.js`);

/** Where the items go in `dir`, and what is there now. Items a target can't use are left out. */
export function kitFiles(items: KitItem[], targets: KitTarget[], dir: string): KitFile[] {
    return targets.flatMap(target =>
        items.flatMap(item => {
            const folder = target.folders[item.kind];
            if (!folder) {
                return [];
            }
            const file = relativePath(item, folder);
            return [{ item, target, path: file, state: stateOf(path.join(dir, file), item) }];
        }),
    );
}

/** Writes the files. Edited ones are only replaced with `force`. */
export function installKit(files: KitFile[], dir: string, force = false): KitResult {
    const result: KitResult = { written: [], updated: [], current: [], kept: [] };
    for (const file of files) {
        if (file.state === 'current') {
            result.current.push(file);
            continue;
        }
        if (file.state === 'edited' && !force) {
            result.kept.push(file);
            continue;
        }
        const full = path.join(dir, file.path);
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, renderKitItem(file.item), 'utf8');
        (file.state === 'missing' ? result.written : result.updated).push(file);
    }
    return result;
}
