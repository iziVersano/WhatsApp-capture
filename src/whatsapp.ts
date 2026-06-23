import makeWASocket, {
  DisconnectReason,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  isJidGroup,
} from '@whiskeysockets/baileys';
import { Boom } from '@hapi/boom';
import pino from 'pino';
import path from 'path';
import qrcode from 'qrcode-terminal';
import { saveMessage, loadSeenIds, saveGroupName, getGroupNames, getUnnamedGroupChats } from './store';

const logger = pino({ level: process.env.LOG_LEVEL || 'silent' });
const SESSION_PATH = path.join(__dirname, 'session');
const MAX_RETRIES = 10;
const groupNameCache = new Map<string, string>();
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let activeSocket: ReturnType<typeof makeWASocket> | null = null;

export async function startWhatsApp(retryCount = 0) {
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
  if (activeSocket) { try { activeSocket.end(undefined as any); } catch {} activeSocket = null; }
  if (retryCount === 0) {
    loadSeenIds();
    // preload persisted group names into in-memory cache
    for (const [chat, name] of Object.entries(getGroupNames())) {
      groupNameCache.set(chat, name);
    }
  }
  const { state, saveCreds } = await useMultiFileAuthState(SESSION_PATH);
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, logger as any),
    },
    printQRInTerminal: false,
    logger: logger as any,
    syncFullHistory: true,
  });

  activeSocket = sock;
  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
    if (qr) {
      console.log('\n📱 Scan this QR code with WhatsApp (Settings → Linked Devices → Link a Device)\n');
      qrcode.generate(qr, { small: true });
    }

    if (connection === 'close') {
      const statusCode = (lastDisconnect?.error as Boom)?.output?.statusCode;
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
      if (shouldReconnect) {
        if (retryCount >= MAX_RETRIES) {
          console.error(`Max reconnection attempts (${MAX_RETRIES}) reached. Exiting.`);
          process.exit(1);
        }
        const delay = Math.min(1000 * 2 ** retryCount, 60000);
        console.log(`Reconnecting in ${delay / 1000}s (attempt ${retryCount + 1}/${MAX_RETRIES})...`);
        reconnectTimer = setTimeout(() => startWhatsApp(retryCount + 1), delay);
      } else {
        console.log('Logged out. Exiting.');
        process.exit(0);
      }
    } else if (connection === 'open') {
      retryCount = 0;
      console.log('✅ WhatsApp connected — listening for messages');
      // backfill group names for historical messages
      const unnamed = getUnnamedGroupChats();
      if (unnamed.length) {
        console.log(`Resolving group names for ${unnamed.length} chats…`);
        for (const chat of unnamed) {
          sock.groupMetadata(chat).then(meta => {
            groupNameCache.set(chat, meta.subject);
            saveGroupName(chat, meta.subject);
            console.log(`  resolved: ${chat} → ${meta.subject}`);
          }).catch(() => {});
        }
      }
    }
  });

  function processMessages(messages: any[], source: string) {
    let saved = 0;
    for (const msg of messages) {
      const text =
        msg.message?.conversation ||
        msg.message?.extendedTextMessage?.text ||
        '';

      if (!text || !msg.key?.remoteJid) continue;

      const chat = msg.key.remoteJid;
      const isGroup = isJidGroup(chat);

      const entry = {
        id: msg.key.id ?? '',
        timestamp: (msg.messageTimestamp as number) ?? Date.now(),
        from: msg.key.participant ?? msg.key.remoteJid,
        fromMe: msg.key.fromMe ?? false,
        chat,
        type: isGroup ? 'group' as const : 'private' as const,
        text,
        pushName: msg.pushName ?? undefined,
        groupName: groupNameCache.get(chat),
      };

      if (saveMessage(entry)) {
        saved++;
        if (source === 'live') {
          const label = entry.fromMe ? 'me' : (entry.pushName || entry.from);
          console.log(`[${entry.type}] ${label}: ${text}`);
        }

        if (isGroup && !groupNameCache.has(chat)) {
          sock.groupMetadata(chat).then(meta => {
            groupNameCache.set(chat, meta.subject);
            saveGroupName(chat, meta.subject);
          }).catch(() => groupNameCache.set(chat, chat));
        }
      }
    }
    return saved;
  }

  // history sync — fires on connect with messages WhatsApp pushes to linked devices
  sock.ev.on('messaging-history.set', ({ messages, isLatest }) => {
    const saved = processMessages(messages as any[], 'history');
    if (saved > 0) console.log(`📥 History sync: saved ${saved} new messages (isLatest=${isLatest})`);
  });

  sock.ev.on('messages.upsert', ({ messages }) => {
    processMessages(messages, 'live');
  });
}
