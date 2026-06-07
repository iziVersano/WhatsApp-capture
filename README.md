# WhatsApp Capture

Captures WhatsApp messages and executes them as tasks via Claude Code on your local machine.

## How it works

1. A WhatsApp message arrives from an allowed number
2. Baileys captures it (linked device, no Business API needed)
3. The message is passed to Claude Code CLI as a task prompt
4. Claude Code executes it on your machine

## Setup

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment
```bash
cp .env.example .env
# Edit .env with your allowed number(s) and trigger prefix
```

### 3. Build & run
```bash
npm run build
npm start
```

### 4. Scan QR code
On first run, a QR code will appear in the terminal.  
Open WhatsApp on your phone → Settings → Linked Devices → Link a Device → scan.

### 5. Keep it alive with PM2
```bash
npm install -g pm2
pm2 start dist/index.js --name whatsapp-capture
pm2 save
pm2 startup
```

## Usage

Send a WhatsApp message to your own number (or from an allowed contact):

```
!run check the consoltech-api logs
!run deploy gaming-hub-home
!run what files are in ~/projects
```

If `TRIGGER_PREFIX` is empty, every message from allowed numbers triggers a task.

## Requirements

- Node.js 20+
- `claude` CLI installed and authenticated (`npm install -g @anthropic-ai/claude-code`)
- Always-on machine (or PM2 on your Berlin machine)
