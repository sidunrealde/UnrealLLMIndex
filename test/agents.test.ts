import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { mcpServerName, MEMORY_COMMANDS, memoryCommandText, mergeAgentsFile, renderAgentFile, renderAgentsSection, renderSkillFile, SECTION_END, SECTION_START } from '../src/agentInstructions';
import packageJson from '../package.json';
import { ProjectIndex } from '../src/indexer';
import { MemoryStore } from '../src/memory';
import { createServer, ServerOptions } from '../src/server';

const index = new ProjectIndex(path.join(__dirname, 'fixtures/SampleGame'));
index.refresh(true);
const section = renderAgentsSection(index);

describe('renderAgentsSection', () => {
    it('is wrapped in markers and uses real paths and symbols from the project', () => {
        expect(section.startsWith(SECTION_START)).toBe(true);
        expect(section.endsWith(SECTION_END)).toBe(true);
        expect(section).toContain('`.llm-index/INDEX.md`');
        expect(section).toContain('`.llm-index/files/SampleGame/Public/SampleCharacter.h.md`');
        expect(section).toContain('`ASampleCharacter::');
    });
});

describe('mergeAgentsFile', () => {
    it('creates a new file', () => {
        expect(mergeAgentsFile(undefined, section)).toBe(`# AGENTS.md\n\n${section}\n`);
    });

    it('appends to an existing file without touching its content', () => {
        const existing = '# Project rules\n\nUse tabs.\n';
        const merged = mergeAgentsFile(existing, section);
        expect(merged.startsWith('# Project rules\n\nUse tabs.\n\n<!-- unreal-llm-index:start -->')).toBe(true);
        expect(merged.endsWith(`${SECTION_END}\n`)).toBe(true);
    });

    it('replaces only its own section and is idempotent', () => {
        const existing = `# Rules\n\n${SECTION_START}\nold text\n${SECTION_END}\n\n## More rules\n`;
        const merged = mergeAgentsFile(existing, section);
        expect(merged).toBe(`# Rules\n\n${section}\n\n## More rules\n`);
        expect(mergeAgentsFile(merged, section)).toBe(merged);
    });

    it('keeps Windows line endings', () => {
        const merged = mergeAgentsFile('# Rules\r\n\r\nUse tabs.\r\n', section);
        expect(merged.replace(/\r\n/g, '')).not.toContain('\n');
    });
});

describe('renderAgentFile', () => {
    it('matches the agent bundled with the extension', () => {
        // Git may check the file out with CRLF line endings
        expect(fs.readFileSync(path.join(__dirname, '../agents/unreal.agent.md'), 'utf8').replace(/\r\n/g, '\n')).toBe(renderAgentFile());
    });

    it('lists the tools of every MCP server', () => {
        expect(renderAgentFile([mcpServerName('My Game', true), mcpServerName('Other Game', false)])).toContain(
            "tools: ['unreal-llm-index/*', 'unreal-llm-index-other-game/*', 'read', 'search', 'edit', 'execute', 'todo']",
        );
    });
});

describe('MCP server names', () => {
    it('only use characters that VS Code harnesses and Claude Code take as they are', () => {
        expect(mcpServerName('My Game', true)).toBe('unreal-llm-index');
        expect(mcpServerName("Sid's Game (5.8)", false)).toBe('unreal-llm-index-sid-s-game-5-8');
        expect(mcpServerName('日本', false)).toBe('unreal-llm-index');
    });
});

describe('contributions', () => {
    it('offers the agent and the skills in every chat session type', () => {
        // The Copilot harness is not "local": restricting them hides them where VS Code starts new sessions
        for (const entry of [...packageJson.contributes.chatAgents, ...packageJson.contributes.chatSkills]) {
            expect(entry).not.toHaveProperty('sessionTypes');
            expect(packageJson.files).toContain(entry.path.replace('./', ''));
        }
    });

    it('bundles a skill for each memory command, named like its folder', () => {
        expect(packageJson.contributes.chatSkills.map(s => s.path).sort()).toEqual(MEMORY_COMMANDS.map(c => `./skills/${c.skill}/SKILL.md`).sort());
        for (const command of MEMORY_COMMANDS) {
            const file = path.join(__dirname, `../skills/${command.skill}/SKILL.md`);
            expect(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')).toBe(renderSkillFile(command));
            // They are unquoted YAML values
            expect(`${command.description}${command.argumentHint ?? ''}`).not.toMatch(/: | #/);
        }
    });
});

describe('memory commands as MCP prompts', () => {
    const connect = async (options: Partial<ServerOptions>) => {
        const client = new Client({ name: 'test', version: '0' });
        const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
        await Promise.all([createServer(index, { version: 'test', writeFiles: false, ...options }).connect(serverTransport), client.connect(clientTransport)]);
        return client;
    };
    const memory = new MemoryStore(path.join(os.tmpdir(), 'ue-llm-index-prompts-none'));

    it('gives clients the same text as the skills', async () => {
        const client = await connect({ memory });
        expect((await client.listPrompts()).prompts.map(p => p.name)).toEqual(['save', 'memory']);
        const text = async (name: string) => (await client.getPrompt({ name })).messages.map(m => (m.content as { text: string }).text);
        for (const command of MEMORY_COMMANDS) {
            expect(await text(command.prompt)).toEqual([memoryCommandText(command)]);
            expect(renderSkillFile(command)).toContain(memoryCommandText(command));
        }
        await expect(text('forget')).rejects.toThrow('not found');
        await client.close();
    });

    it('offers none when memory is off or read-only', async () => {
        for (const options of [{}, { memory, readOnlyMemory: true }]) {
            const client = await connect(options);
            expect(client.getServerCapabilities()?.prompts).toBeUndefined();
            await client.close();
        }
    });
});
