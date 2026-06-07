import dotenv from 'dotenv';
dotenv.config();

import { startWhatsApp } from './whatsapp';

console.log('🚀 WhatsApp Capture starting...');
startWhatsApp().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
