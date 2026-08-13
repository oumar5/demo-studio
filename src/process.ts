import {spawn} from 'node:child_process';

export async function runProcess(command: string, args: string[], options: {cwd?: string} = {}) {
  await new Promise<void>((resolveProcess, rejectProcess) => {
    const mcp = process.env.DEMO_STUDIO_MCP_STDIO === 'yes';
    const child = spawn(command, args, {cwd: options.cwd, stdio: mcp ? ['inherit', 'pipe', 'pipe'] : 'inherit', shell: false});
    if (mcp) {
      child.stdout?.on('data', (chunk: Buffer) => process.stderr.write(chunk));
      child.stderr?.on('data', (chunk: Buffer) => process.stderr.write(chunk));
    }
    child.once('error', rejectProcess);
    child.once('exit', (code, signal) => {
      if (code === 0) resolveProcess();
      else rejectProcess(new Error(`${command} failed (${code ?? signal ?? 'unknown'}).`));
    });
  });
}
