import {spawn} from 'node:child_process';

export async function runProcess(command: string, args: string[], options: {cwd?: string} = {}) {
  await new Promise<void>((resolveProcess, rejectProcess) => {
    const child = spawn(command, args, {cwd: options.cwd, stdio: 'inherit', shell: false});
    child.once('error', rejectProcess);
    child.once('exit', (code, signal) => {
      if (code === 0) resolveProcess();
      else rejectProcess(new Error(`${command} failed (${code ?? signal ?? 'unknown'}).`));
    });
  });
}
