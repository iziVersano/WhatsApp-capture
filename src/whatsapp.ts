import makeWASocket, {
  DisconnectReason,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
} from '@whiskeysockets/baileys';
import { Boom } from '@hapi/boom';
import pino from 'pino';
import path from 'path';
import { handleTask } from './tasks';

const logger = pino({ level: process.env.LOG_LEVEL || 'info' });
const SESSION_PATH = path.join(__dirname, 'session');
const ALLOWED_NUMBERS = (process.env.ALLOWED_NUMBERS || '')
  .split(',')
  .map((n) => n.trim().replace('+', '') + '@s.whatsapp.net');
const TRIGGER_PREFIX = process.env.TRIGGER_PREFIX || '';

export async function startWhatsApp() {
  const { state, saveCreds } = await useMultiFileAuthState(SESSION_PATH);
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, logger as any),
    },
    printQRInTerminal: true,
    logger: logger as any,
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
    if (qr) {
      console.log('\n📱 Scan this QR code with WhatsApp (Settings → Linked Devices → Link a Device)\n');
    }

    if (connection === 'close') {
      const shouldReconnect =
        (lastDisconnect?.error as Boom)?.output?.statusCode !== DisconnectReason.loggedOut;
      console.log('Connection closed. Reconnecting:', shouldReconnect);
      if (shouldReconnect) startWhatsApp();
    } else if (connection === 'open') {
      console.log('✅ WhatsApp connected!');
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;

    for (const msg of messages) {
      if (!msg.message || msg.key.fromMe) continue;

      const sender = msg.key.remoteJid || '';
      const text =
        msg.message.conversation ||
        msg.message.extendedTextMessage?.text ||
        '';

      if (!text) continue;

      // Check allowlist
      if (ALLOWED_NUMBERS.length > 0 && !ALLOWED_NUMBERS.includes(sender)) {
        logger.debug({ sender }, 'Message from non-allowed number, ignoring');
        continue;
      }

      // Check trigger prefix
      if (TRIGGER_PREFIX && !text.startsWith(TRIGGER_PREFIX)) {
        logger.debug({ text }, 'No trigger prefix, ignoring');
        continue;
      }

      const task = TRIGGER_PREFIX ? text.slice(TRIGGER_PREFIX.length).trim() : text;

      console.log(`\n📩 Task received from ${sender}:\n"${task}"\n`);
      await handleTask(task, sender);
    }
  });
}
