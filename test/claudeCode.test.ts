import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { claudeAddArgs, claudeAddCommand, findClaude, writeLauncher } from '../src/claudeCode';
import { findRipgrep } from '../src/search';

describe('Claude Code', () => {
    let dir: string;

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ue-llm-index-claude-'));
    });

    afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

    const write = (file: string, text = '') => {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, text);
        return file;
    };

    describe('launcher', () => {
        const install = (version: string) => {
            const extension = path.join(dir, 'extensions', `sidunrealde.unreal-llm-index-${version}`);
            write(path.join(extension, 'dist', 'cli.js'), `console.log(JSON.stringify(['${version}', ...process.argv.slice(2), process.env.UE_LLM_INDEX_APP_ROOT]));`);
            return extension;
        };
        const run = (launcher: string) => {
            const env = { ...process.env };
            delete env.UE_LLM_INDEX_APP_ROOT;
            return spawnSync(process.execPath, [launcher, 'serve', 'My Game'], { encoding: 'utf8', env });
        };

        it('runs the extension it was written for, with its arguments and VS Code\'s folder', () => {
            const extension = install('0.6.0');
            install('0.7.0');
            const launcher = writeLauncher(path.join(dir, 'storage'), extension, 'C:\\VS Code\\app');
            expect(JSON.parse(run(launcher).stdout)).toEqual(['0.6.0', 'serve', 'My Game', 'C:\\VS Code\\app']);
        });

        it('finds the newest version after an update removed that one', () => {
            const extension = install('0.6.0');
            const launcher = writeLauncher(path.join(dir, 'storage'), extension, 'app');
            fs.rmSync(extension, { recursive: true });
            install('0.9.3');
            install('0.10.1');
            write(path.join(dir, 'extensions', 'sidunrealde.unreal-llm-index-0.11.0', 'package.json'));
            write(path.join(dir, 'extensions', 'someone.else-9.0.0', 'dist', 'cli.js'));
            expect(JSON.parse(run(launcher).stdout)[0]).toBe('0.10.1');
        });

        it('says so when the extension is gone', () => {
            const extension = install('0.6.0');
            const launcher = writeLauncher(path.join(dir, 'storage'), extension, 'app');
            fs.rmSync(extension, { recursive: true });
            const { status, stderr } = run(launcher);
            expect(status).toBe(1);
            expect(stderr).toContain('is not installed');
        });
    });

    it('finds Claude Code on the PATH, then in its default and extension folders', () => {
        const exe = process.platform === 'win32' ? 'claude.exe' : 'claude';
        const extensionPath = path.join(dir, 'anthropic.claude-code-2.0.0');
        const options = { extensionPath, env: { PATH: ['relative', path.join(dir, 'bin')].join(path.delimiter) }, home: path.join(dir, 'home') };
        // A computer running the tests may have Claude Code in a folder every Mac or Linux user shares
        const shared = ['/opt/homebrew/bin/claude', '/usr/local/bin/claude'].some(f => process.platform !== 'win32' && fs.existsSync(f));
        if (!shared) {
            expect(findClaude(options)).toBeUndefined();
            const bundled = write(path.join(extensionPath, 'resources', 'native-binary', exe));
            expect(findClaude(options)).toBe(bundled);
        }
        const local = write(path.join(dir, 'home', '.local', 'bin', exe));
        expect(findClaude(options)).toBe(local);
        const onPath = write(path.join(dir, 'bin', exe));
        expect(findClaude(options)).toBe(onPath);
    });

    it('registers for the current user and one folder, keeping the server\'s options apart', () => {
        const server = { command: 'C:\\Microsoft VS Code\\Code.exe', args: ['launch.cjs', 'serve', 'D:\\My Game', '--no-write'], env: { ELECTRON_RUN_AS_NODE: '1' } };
        expect(claudeAddArgs('unreal-llm-index', server)).toEqual([
            'mcp', 'add', '--scope', 'local', 'unreal-llm-index', '-e', 'ELECTRON_RUN_AS_NODE=1', '--',
            'C:\\Microsoft VS Code\\Code.exe', 'launch.cjs', 'serve', 'D:\\My Game', '--no-write',
        ]);
        expect(claudeAddCommand('unreal-llm-index', server)).toBe(
            'claude mcp add --scope local unreal-llm-index -e ELECTRON_RUN_AS_NODE=1 "--" "C:\\Microsoft VS Code\\Code.exe" "launch.cjs" serve "D:\\My Game" --no-write',
        );
    });

    it('finds VS Code\'s ripgrep after an update moved its app folder', () => {
        const exe = process.platform === 'win32' ? 'rg.exe' : 'rg';
        const bundled = (commit: string) =>
            path.join(dir, 'VS Code', commit, 'resources', 'app', 'node_modules.asar.unpacked', '@vscode', 'ripgrep-universal', 'bin', `${process.platform}-${process.arch}`, exe);
        const rg = write(bundled('new'));
        expect(findRipgrep(path.join(dir, 'VS Code', 'old', 'resources', 'app'))).toBe(rg);
    });
});
