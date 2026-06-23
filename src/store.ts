import fs from 'fs';
import path from 'path';

const STORE_PATH = path.join(__dirname, '..', 'messages.jsonl');
const GROUP_NAMES_PATH = path.join(__dirname, '..', 'groupNames.json');

const groupNamesCache: Record<string, string> = (() => {
  if (!fs.existsSync(GROUP_NAMES_PATH)) return {};
  try { return JSON.parse(fs.readFileSync(GROUP_NAMES_PATH, 'utf8')); } catch { return {}; }
})();

export function saveGroupName(chatId: string, name: string): void {
  if (groupNamesCache[chatId] === name) return;
  groupNamesCache[chatId] = name;
  fs.writeFileSync(GROUP_NAMES_PATH, JSON.stringify(groupNamesCache, null, 2), 'utf8');
}

export function getGroupNames(): Record<string, string> {
  return groupNamesCache;
}

export function getUnnamedGroupChats(): string[] {
  if (!fs.existsSync(STORE_PATH)) return [];
  const chatIds = new Set<string>();
  for (const line of fs.readFileSync(STORE_PATH, 'utf8').trim().split('\n')) {
    try {
      const m = JSON.parse(line) as Message;
      if (m.type === 'group' && !groupNamesCache[m.chat]) chatIds.add(m.chat);
    } catch {}
  }
  return [...chatIds];
}

export interface Message {
  id: string;
  timestamp: number;
  from: string;
  fromMe: boolean;
  chat: string;
  type: 'private' | 'group';
  text: string;
  pushName?: string;
  groupName?: string;
}

const seenIds = new Set<string>();

export function loadSeenIds(): void {
  if (!fs.existsSync(STORE_PATH)) return;
  const lines = fs.readFileSync(STORE_PATH, 'utf8').trim().split('\n');
  for (const line of lines) {
    try {
      const msg = JSON.parse(line) as Message;
      if (msg.id) seenIds.add(msg.id);
    } catch {}
  }
  console.log(`Loaded ${seenIds.size} existing message IDs`);
}

export function saveMessage(msg: Message): boolean {
  if (seenIds.has(msg.id)) return false;
  seenIds.add(msg.id);
  fs.appendFileSync(STORE_PATH, JSON.stringify(msg) + '\n', 'utf8');
  return true;
}
