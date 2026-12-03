import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installKit, KIT_TARGETS, kitFiles, listKit, renderKitItem } from '../src/kit';
import { TOOL_NAMES } from '../src/tools';
import packageJson from '../package.json';

const ROOT = path.join(__dirname, '..');
const KIT = path.join(ROOT, 'kit');
const kit = listKit(KIT);
const skills = kit.filter(item => item.kind === 'skill');
const workflows = kit.filter(item => item.kind === 'workflow');

describe('kit contents', () => {
    it('is packaged, with a different name for everything that becomes a slash command', () => {
        expect(skills.length).toBeGreaterThan(5);
        expect(workflows.length).toBeGreaterThan(2);
        const bundled = packageJson.contributes.chatSkills.map(s => path.basename(path.dirname(s.path)));
        const names = [...kit.map(item => item.name), ...bundled];
        expect(new Set(names).size).toBe(names.length);
        expect(packageJson.files.filter(f => f.startsWith('kit/')).sort()).toEqual(
            kit.map(item => (item.kind === 'skill' ? `kit/skills/${item.name}/SKILL.md` : `kit/workflows/${item.name}.js`)).sort(),
        );
    });

    it.each(skills.map(s => [s.name, s] as const))('%s has frontmatter that every agent accepts', (name, skill) => {
        const [, frontmatter, body] = /^---\n([\s\S]*?)\n---\n([\s\S]+)$/.exec(skill.text)!;
        const fields = frontmatter.split('\n').map(line => /^([\w-]+): (.+)$/.exec(line)!.slice(1, 3));
        expect(fields.map(([key]) => key)).toEqual(['name', 'description', 'argument-hint']);
        for (const [, value] of fields) {
            // They are unquoted YAML values
            expect(value).not.toMatch(/: | #|^["'[{>|*&!%@`]/);
        }
        // The folder has to be named like the skill
        expect(fs.existsSync(path.join(KIT, 'skills', name, 'SKILL.md'))).toBe(true);
        expect(name).toMatch(/^[a-z0-9-]{1,64}$/);
        expect(skill.description.length).toBeLessThanOrEqual(1024);
        expect(skill.description).toMatch(/ Use (when|before|after) /);
        expect(body).not.toMatch(/\$ARGUMENTS|!`/);
    });

    it.each(kit.map(item => [item.name, item] as const))('%s names tools and skills that exist', (_, item) => {
        const toolLike = item.text.match(/\b(?:get|find|read|search|list|update)_[a-z_]+\b/g) ?? [];
        expect(toolLike.filter(name => !TOOL_NAMES.includes(name as never))).toEqual([]);
        const named = item.text.match(/\bunreal-[a-z]+(?:-[a-z]+)*\b/g) ?? [];
        const known = [...kit.map(k => k.name), 'unreal-llm-index', 'unreal-save', 'unreal-memory'];
        expect(named.filter(name => !known.includes(name))).toEqual([]);
        expect(TOOL_NAMES.some(name => item.text.includes(name))).toBe(true);
    });
});

describe('installing the kit', () => {
    let dir: string;
    const [copilot, claude] = KIT_TARGETS;
    const item = skills[0];

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ue-llm-index-kit-'));
    });
    afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

    const read = (file: string) => fs.readFileSync(path.join(dir, file), 'utf8');
    const install = (items = [item], targets = [copilot], force = false) => installKit(kitFiles(items, targets, dir), dir, force);
    const count = (result: ReturnType<typeof installKit>) => Object.fromEntries(Object.entries(result).map(([key, list]) => [key, list.length]));

    it('puts skills where each agent looks for them, and workflows only in Claude Code', () => {
        expect(kitFiles([item, workflows[0]], KIT_TARGETS, dir).map(f => f.path)).toEqual([
            `.github/skills/${item.name}/SKILL.md`,
            `.claude/skills/${item.name}/SKILL.md`,
            `.claude/workflows/${workflows[0].name}.js`,
        ]);
        expect(count(install(kit, [copilot, claude]))).toEqual({ written: skills.length * 2 + workflows.length, updated: 0, current: 0, kept: 0 });
        expect(read(`.claude/skills/${item.name}/SKILL.md`)).toBe(read(`.github/skills/${item.name}/SKILL.md`));
        expect(read(`.github/skills/${item.name}/SKILL.md`).startsWith(`---\nname: ${item.name}\n`)).toBe(true);
        expect(read(`.claude/workflows/${workflows[0].name}.js`).startsWith('export const meta = {')).toBe(true);
    });

    it('recognizes its own files, also after git changed the line endings', () => {
        install();
        expect(count(install())).toEqual({ written: 0, updated: 0, current: 1, kept: 0 });
        const file = path.join(dir, `.github/skills/${item.name}/SKILL.md`);
        fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/\n/g, '\r\n'));
        expect(count(install())).toEqual({ written: 0, updated: 0, current: 1, kept: 0 });
    });

    it.each([item, workflows[0]])('updates files from an earlier version and keeps edited ones ($name)', original => {
        const earlier = { ...original, text: original.text.replace('Unreal', 'Earlier Unreal') };
        install([earlier], [claude]);
        const [file] = kitFiles([original], [claude], dir);
        expect(file.state).toBe('outdated');
        expect(count(install([original], [claude]))).toEqual({ written: 0, updated: 1, current: 0, kept: 0 });
        expect(read(file.path)).toBe(renderKitItem(original));

        const edited = read(file.path).replace('Unreal', 'My Unreal');
        fs.writeFileSync(path.join(dir, file.path), edited);
        expect(kitFiles([original], [claude], dir)[0].state).toBe('edited');
        expect(count(install([original], [claude]))).toEqual({ written: 0, updated: 0, current: 0, kept: 1 });
        expect(read(file.path)).toBe(edited);
        expect(count(install([original], [claude], true))).toEqual({ written: 0, updated: 1, current: 0, kept: 0 });
        expect(read(file.path)).toBe(renderKitItem(original));
    });

    it('never replaces a file of the same name that is not from the kit', () => {
        const file = path.join(dir, `.github/skills/${item.name}/SKILL.md`);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, 'Mine');
        expect(count(install())).toEqual({ written: 0, updated: 0, current: 0, kept: 1 });
        expect(fs.readFileSync(file, 'utf8')).toBe('Mine');
    });

    it('keeps text a user added below the note', () => {
        install();
        const file = path.join(dir, `.github/skills/${item.name}/SKILL.md`);
        fs.appendFileSync(file, '\nOur own rule\n');
        expect(count(install())).toEqual({ written: 0, updated: 0, current: 0, kept: 1 });
    });

    // The CLI is bundled by the build; skip when it hasn't run
    const cli = path.join(ROOT, 'dist', 'cli.js');
    it.skipIf(!fs.existsSync(cli))('works from the command line', () => {
        const run = (...args: string[]) => spawnSync(process.execPath, [cli, 'skills', ...args], { encoding: 'utf8', cwd: dir });
        expect(run('list').stdout).toContain('unreal-deep-review (Claude Code workflow)');
        expect(run('install', 'unreal-review', '--target', 'copilot').stdout).toMatch(/^Created +\.github\/skills\/unreal-review\/SKILL\.md\n$/);
        expect(run('install', '--dir', dir).stdout).toMatch(/^Unchanged +\.github\/skills\/unreal-review\/SKILL\.md$/m);
        expect(fs.existsSync(path.join(dir, '.claude/workflows/unreal-deep-review.js'))).toBe(true);
        expect(run('install', 'nope').stderr).toContain('No skill or workflow named nope');
        expect(run('install', 'unreal-deep-review', '--target', 'copilot').stderr).toContain('only work in Claude Code');
        expect(run('install', '--target', 'cursor').stderr).toContain('--target takes copilot, claude');
        expect(run('install', '--dir', path.join(dir, 'missing')).stderr).toContain('does not exist');
    });
});
