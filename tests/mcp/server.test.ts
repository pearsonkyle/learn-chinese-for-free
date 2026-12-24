import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../../src/app/settings';
import { createBackup, decodeBackup } from '../../src/data/backup';
import { LearnDatabase } from '../../src/data/db';
import { newCardRow } from '../../src/engines/srs/srs';
import { mcpServer } from '../../mcp/protocol';
import { BACKUP_FILE, openWorkspace, type Workspace } from '../../mcp/workspace';
import { fakeContent } from '../content/fakeContent';

const NOW = Date.UTC(2026, 11, 12, 10);

let folder = '';
let workspace: Workspace | null = null;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'mcp-'));
});

afterEach(async () => {
  await workspace?.close();
  workspace = null;
  await rm(folder, { recursive: true, force: true });
});

async function connect(): Promise<Client> {
  workspace = await openWorkspace({ folder, content: fakeContent().store, now: () => NOW });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await mcpServer(workspace).connect(serverSide);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(clientSide);
  return client;
}

function text(result: Awaited<ReturnType<Client['callTool']>>): string {
  const content = result.content as { type: string; text: string }[];
  return content.map((item) => item.text).join('\n');
}

describe('MCP server', () => {
  it('reports an unconfirmed save if the workspace disappears after startup', async () => {
    const client = await connect();
    await rm(folder, { recursive: true });
    const result = await client.callTool({
      name: 'make_note',
      arguments: { title: 'Weather', body: '台风' },
    });
    expect(result.isError).toBe(true);
    expect(text(result)).toContain('couldn’t confirm');
    expect(text(result)).not.toContain(folder);
    await client.close();
  });
  it('lists the tools that work without the app open, with instructions', async () => {
    const client = await connect();
    const names = (await client.listTools()).tools.map((tool) => tool.name);
    expect(names).toEqual(
      expect.arrayContaining(['lookup_word', 'explain_text', 'add_to_review', 'make_note']),
    );
    expect(names).not.toContain('navigate');
    expect(names).not.toContain('make_playground');
    expect(client.getInstructions()).toMatch(/Only give readings, meanings and numbers/);
  });

  it('looks words up in the app’s dictionary and says when something is not a word', async () => {
    const client = await connect();
    expect(
      text(await client.callTool({ name: 'lookup_word', arguments: { word: '咖啡' } })),
    ).toMatch(/咖啡 kāfēi: coffee/);
    const phrase = await client.callTool({ name: 'lookup_word', arguments: { word: '茶喝' } });
    expect(text(phrase)).toMatch(/not a word in the dictionary/);
    const nonsense = await client.callTool({ name: 'lookup_word', arguments: { word: '呵呵' } });
    expect(nonsense.isError).toBe(true);
  });

  it('uses the learning track from the backup for instructions and dictionary readings', async () => {
    const seed = new LearnDatabase(`canto-seed-${String(Math.random())}`);
    const backup = await createBackup(
      seed,
      { ...DEFAULT_SETTINGS, track: 'cantonese', script: 'traditional' },
      NOW,
    );
    const original = JSON.stringify(backup);
    await writeFile(join(folder, BACKUP_FILE), original);
    await seed.delete();

    const client = await connect();
    expect(client.getInstructions()).toContain('numbered Jyutping');
    const result = await client.callTool({ name: 'lookup_word', arguments: { word: '咖啡' } });
    expect(result.isError).toBe(false);
    expect(text(result)).toContain('咖啡 gaa3 fe1: coffee');
    expect(text(result)).toContain('"pinyin":"kāfēi"');
    expect(text(result)).toContain('"jyutping":"gaa3 fe1"');
    expect(await readFile(join(folder, BACKUP_FILE), 'utf8')).toBe(original);
    await client.close();
  });

  it('starts from the backup in the workspace and writes changes back to it', async () => {
    const seed = new LearnDatabase(`seed-${String(Math.random())}`);
    await seed.cards.put(
      newCardRow({ word: '你好', face: 'recognise', lang: 'zh-Hans', decks: ['hsk1'] }, NOW),
    );
    const backup = await createBackup(seed, { ...DEFAULT_SETTINGS }, NOW);
    await writeFile(join(folder, BACKUP_FILE), JSON.stringify(backup));
    await seed.delete();

    const client = await connect();
    await client.callTool({ name: 'add_to_review', arguments: { words: ['咖啡'] } });
    await client.callTool({
      name: 'make_note',
      arguments: {
        title: 'Coffee',
        body: '咖啡 = coffee',
        diagrams: [{ type: 'tones', text: '咖啡' }],
      },
    });

    const saved = await decodeBackup(new Uint8Array(await readFile(join(folder, BACKUP_FILE))));
    const words = saved.tables.cards.map((card) => card.word);
    expect(words).toEqual(expect.arrayContaining(['你好', '咖啡']));
    expect(saved.tables.notes).toMatchObject([{ title: 'Coffee', source: 'mcp' }]);
  });

  it('leaves the file alone when nothing changed', async () => {
    const client = await connect();
    await client.callTool({ name: 'lookup_word', arguments: { word: '茶' } });
    await expect(readFile(join(folder, BACKUP_FILE))).rejects.toThrow();
  });
});
