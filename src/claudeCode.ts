import { execFile } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

/*
 * Registers the index with Claude Code, which doesn't see MCP servers that VS Code extensions provide.
 * The extension's folder and VS Code's ripgrep move with every update, so Claude Code gets the path of a
 * launcher that stays put and finds them when it runs.
 */

export const LAUNCHER_FILE = 'unreal-llm-index.cjs';

/** A script that runs the command line of the installed extension, also after an update replaced its folder. */
export function renderLauncher(extensionPath: string, appRoot: string): string {
    return `// Written by the Unreal LLM Index extension for VS Code, and again whenever it starts. Don't edit.
// Runs the installed extension's command line, wherever the last update put it.
'use strict';
const fs = require('fs');
const path = require('path');

const extension = ${JSON.stringify(extensionPath)};
process.env.UE_LLM_INDEX_APP_ROOT = process.env.UE_LLM_INDEX_APP_ROOT || ${JSON.stringify(appRoot)};

const cliIn = dir => path.join(dir, 'dist', 'cli.js');

function newestInstalled() {
    const versioned = /^(.+)-(\\d+)\\.(\\d+)\\.(\\d+)(?:-.+)?$/;
    const own = versioned.exec(path.basename(extension));
    if (!own) {
        return undefined;
    }
    const parent = path.dirname(extension);
    const found = fs.readdirSync(parent)
        .map(name => versioned.exec(name))
        .filter(m => m && m[1] === own[1] && fs.existsSync(cliIn(path.join(parent, m[0]))))
        .sort((a, b) => b[2] - a[2] || b[3] - a[3] || b[4] - a[4]);
    return found.length ? path.join(parent, found[0][0]) : undefined;
}

let dir = fs.existsSync(cliIn(extension)) ? extension : undefined;
try {
    dir = dir || newestInstalled();
} catch {
    // Reported below
}
if (dir) {
    require(cliIn(dir));
} else {
    console.error('[unreal-llm-index] The Unreal LLM Index extension for VS Code is not installed at ' + extension + ' any more.');
    process.exitCode = 1;
}
`;
}

/** Writes the launcher if it's missing or out of date, and returns its path. */
export function writeLauncher(dir: string, extensionPath: string, appRoot: string): string {
    const file = path.join(dir, LAUNCHER_FILE);
    const text = renderLauncher(extensionPath, appRoot);
    if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text) {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(file, text, 'utf8');
    }
    return file;
}

export interface FindClaudeOptions {
    /** Folder of the Claude Code extension for VS Code, which comes with its own copy. */
    extensionPath?: string;
    env?: NodeJS.ProcessEnv;
    platform?: NodeJS.Platform;
    home?: string;
}

/**
 * The Claude Code executable. npm's `claude.cmd` is left out: it only runs through a shell, where quoting
 * paths with spaces isn't reliable.
 */
export function findClaude({ extensionPath, env = process.env, platform = process.platform, home = os.homedir() }: FindClaudeOptions = {}): string | undefined {
    const exe = platform === 'win32' ? 'claude.exe' : 'claude';
    const dirs = (env.PATH ?? env.Path ?? '').split(path.delimiter).filter(dir => path.isAbsolute(dir));
    dirs.push(path.join(home, '.local', 'bin'));
    if (platform !== 'win32') {
        // Programs started from a desktop don't get the shell's PATH
        dirs.push('/opt/homebrew/bin', '/usr/local/bin');
    }
    if (extensionPath) {
        dirs.push(path.join(extensionPath, 'resources', 'native-binary'));
    }
    return dirs
        .map(dir => path.join(dir, exe))
        .find(file => {
            try {
                return fs.statSync(file).isFile();
            } catch {
                return false;
            }
        });
}

export interface ServerCommand {
    command: string;
    args: string[];
    env: Record<string, string>;
}

/** Arguments of `claude` that register a server for one project folder, for the current user only. */
export function claudeAddArgs(name: string, server: ServerCommand): string[] {
    const env = Object.entries(server.env).flatMap(([key, value]) => ['-e', `${key}=${value}`]);
    return ['mcp', 'add', '--scope', 'local', name, ...env, '--', server.command, ...server.args];
}

/**
 * The same as a line to paste into a terminal. Every argument is quoted: PowerShell drops a bare `--`
 * when it runs npm's claude.ps1.
 */
export function claudeAddCommand(name: string, server: ServerCommand): string {
    return `claude ${claudeAddArgs(name, server).map(arg => (/^[\w=-]+$/.test(arg) && arg !== '--' ? arg : `"${arg}"`)).join(' ')}`;
}

function runClaude(claude: string, args: string[], cwd: string, env?: NodeJS.ProcessEnv): Promise<{ ok: boolean; output: string }> {
    return new Promise(resolve => {
        execFile(claude, args, { cwd, env, timeout: 60_000, windowsHide: true }, (error, stdout, stderr) => {
            const output = `${stdout}\n${stderr}`.trim();
            resolve({ ok: !error, output: output || String(error?.message ?? '') });
        });
    });
}

/** Adds the server to Claude Code for sessions in `cwd`, replacing an earlier registration with that name. */
export async function registerWithClaude(claude: string, name: string, server: ServerCommand, cwd: string, env?: NodeJS.ProcessEnv): Promise<{ ok: boolean; output: string }> {
    // "mcp add" refuses a name that exists; removing one that doesn't fails, which is fine
    await runClaude(claude, ['mcp', 'remove', '--scope', 'local', name], cwd, env);
    return runClaude(claude, claudeAddArgs(name, server), cwd, env);
}
