import express, { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { exec, spawn } from 'child_process';
import { promisify } from 'util';
import { Message, getGroupNames } from './store';

const execAsync = promisify(exec);

const MESSAGES_PATH = path.join(__dirname, '..', 'messages.jsonl');
const PUBLIC_PATH = path.join(__dirname, '..', 'public');
const PORT = parseInt(process.env.DASHBOARD_PORT || '3000', 10);
const DEFAULT_REPO = process.env.GITHUB_REPO || 'iziVersano/WhatsApp-capture';
const CLAUDE_WORK_DIR = process.env.CLAUDE_WORK_DIR || process.cwd();
const INCLUDED_GROUPS = (process.env.INCLUDED_GROUPS || '')
  .split(',').map(s => s.trim().toLowerCase()).filter(Boolean);

function readMessages(): Message[] {
  if (!fs.existsSync(MESSAGES_PATH)) return [];
  return fs
    .readFileSync(MESSAGES_PATH, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      try { return JSON.parse(l) as Message; } catch { return null; }
    })
    .map((m) => {
      if (m && !m.groupName && m.type === 'group') {
        const stored = getGroupNames()[m.chat];
        if (stored) return { ...m, groupName: stored };
      }
      return m;
    })
    .filter(Boolean)
    .filter((m) => {
      if (!m) return false;
      if (m.fromMe) return false;
      if (!INCLUDED_GROUPS.length) return true;
      if (m.type !== 'group') return true;
      const name = (m.groupName || '').toLowerCase();
      return INCLUDED_GROUPS.some(inc => name.includes(inc));
    }) as Message[];
}

export function startDashboard() {
  const app = express();
  app.use(express.json());
  app.use(express.static(PUBLIC_PATH));

  // GET /api/messages?q=&chat=&from=&type=private|group&limit=200
  app.get('/api/messages', (req: Request, res: Response) => {
    let msgs = readMessages();
    const { q, chat, from, type, limit } = req.query as Record<string, string>;
    if (type) msgs = msgs.filter((m) => m.type === type);
    if (chat) msgs = msgs.filter((m) => m.chat === chat);
    if (from) msgs = msgs.filter((m) => m.pushName === from || m.from === from);
    if (q) {
      const lq = q.toLowerCase();
      msgs = msgs.filter((m) => m.text.toLowerCase().includes(lq));
    }
    const n = parseInt(limit || '200', 10);
    res.json(msgs.slice(-n).reverse());
  });

  // GET /api/config — exposes frontend config
  app.get('/api/config', (_req: Request, res: Response) => {
    res.json({ includedGroups: INCLUDED_GROUPS.map(g =>
      process.env.INCLUDED_GROUPS!.split(',').map(s => s.trim()).find(s => s.toLowerCase() === g) || g
    )});
  });

  // GET /api/chats — distinct chats with display name
  app.get('/api/chats', (_req: Request, res: Response) => {
    const msgs = readMessages();
    // group messages by chat
    const byChat = new Map<string, Message[]>();
    for (const m of msgs) {
      if (!byChat.has(m.chat)) byChat.set(m.chat, []);
      byChat.get(m.chat)!.push(m);
    }
    const result = [...byChat.entries()].map(([chat, chatMsgs]) => {
      // prefer a name from the contact (fromMe=false), fall back to any pushName, then the JID
      const fromContact = chatMsgs.find(m => !m.fromMe && m.pushName);
      const fallback = chatMsgs.find(m => m.pushName);
      const name = fromContact?.pushName || fallback?.pushName || chat;
      const type = chatMsgs[0].type;
      return { chat, name, type };
    });
    res.json(result);
  });

  // POST /api/github  { title, body, repo? }
  app.post('/api/github', async (req: Request, res: Response) => {
    const { title, body, repo } = req.body as { title: string; body: string; repo?: string };
    if (!title) { res.status(400).json({ error: 'title required' }); return; }
    const target = repo || DEFAULT_REPO;
    try {
      const { stdout } = await execAsync(
        `gh issue create --repo "${target}" --title "${title.replace(/"/g, '\\"')}" --body "${(body || '').replace(/"/g, '\\"')}"`,
      );
      res.json({ url: stdout.trim() });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // POST /api/claude  { prompt }  → SSE stream
  app.post('/api/claude', (req: Request, res: Response) => {
    const { prompt } = req.body as { prompt: string };
    if (!prompt) { res.status(400).json({ error: 'prompt required' }); return; }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    const child = spawn('claude', ['-p', prompt], {
      cwd: CLAUDE_WORK_DIR,
      shell: true,
    });

    const send = (data: string) => res.write(`data: ${JSON.stringify(data)}\n\n`);

    child.stdout.on('data', (chunk: Buffer) => send(chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => send(chunk.toString()));
    child.on('close', () => res.write('data: [DONE]\n\n') && res.end());
  });

  app.listen(PORT, () => {
    console.log(`📊 Dashboard: http://localhost:${PORT}`);
  });
}
