import dotenv from 'dotenv';
dotenv.config();

import { startWhatsApp } from './whatsapp';
import { startDashboard } from './server';

console.log('🚀 WhatsApp Capture starting...');

// Baileys fires async events (retry requests, decryption, group metadata) that can
// reject with transient errors like 428 "Connection Closed". These bubble up as
// unhandled rejections and would kill the process — keep running instead; the
// connection.update handler manages reconnection.
process.on('unhandledRejection', (reason) => {
  console.error('⚠️  Unhandled rejection (ignored):', (reason as any)?.message || reason);
});
process.on('uncaughtException', (err) => {
  console.error('⚠️  Uncaught exception (ignored):', err?.message || err);
});

startDashboard();
startWhatsApp().catch((err) => {
  console.error('startWhatsApp failed, reconnect will retry:', err?.message || err);
});
