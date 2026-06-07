import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

/**
 * Handle an incoming task string.
 * This is where you plug in Claude Code or any shell/automation logic.
 *
 * Examples of what you can do here:
 *  - Run `claude` CLI with the task as a prompt
 *  - Execute shell commands
 *  - Trigger GitHub Actions via API
 *  - Call any local script
 */
export async function handleTask(task: string, sender: string): Promise<void> {
  console.log(`🤖 Executing task: "${task}"`);

  try {
    // Option A: Pass directly to Claude Code CLI
    // Requires `claude` to be installed and authenticated on the machine
    const { stdout, stderr } = await execAsync(`claude -p "${task.replace(/"/g, '\\"')}"`, {
      cwd: process.env.WORK_DIR || process.env.HOME,
      timeout: 120_000, // 2 min max
    });

    if (stdout) console.log('✅ Output:\n', stdout);
    if (stderr) console.error('⚠️ Stderr:\n', stderr);
  } catch (err: any) {
    console.error('❌ Task failed:', err.message);
  }
}
