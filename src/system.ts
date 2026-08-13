import {spawn, spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {statfs} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';

export type SystemComponent = {
  id: string;
  name: string;
  status: 'ready' | 'missing' | 'optional';
  version?: string;
  detail: string;
  installable: boolean;
};

export type SystemSnapshot = {
  platform: string;
  architecture: string;
  demoStudioVersion: string;
  nodeVersion: string;
  freeBytes: number;
  totalBytes: number;
  components: SystemComponent[];
};

export type SystemTask = {
  id: string;
  action: 'install-all' | 'install-chromium' | 'install-remotion-browser';
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  progress: number;
  message: string;
  logs: string[];
  createdAt: string;
  finishedAt?: string;
  error?: string;
};

function packageRoot() {
  return dirname(dirname(fileURLToPath(import.meta.url)));
}

function packageVersion(name: string) {
  const require = createRequire(import.meta.url);
  try {
    return (require(`${name}/package.json`) as {version: string}).version;
  } catch {
    return undefined;
  }
}

function executableVersion(executable: string, args: string[]) {
  const result = spawnSync(executable, args, {encoding: 'utf8', shell: false});
  if (result.status !== 0) return undefined;
  return `${result.stdout || result.stderr}`.split(/\r?\n/).map((line) => line.trim()).find(Boolean);
}

export async function systemSnapshot(): Promise<SystemSnapshot> {
  const disk = await statfs(packageRoot());
  const nodeMajor = Number.parseInt(process.versions.node.split('.')[0] ?? '0', 10);
  const chromiumPath = chromium.executablePath();
  const remotionBrowserPath = join(packageRoot(), 'node_modules', '.remotion', 'chrome-headless-shell');
  const ffmpeg = executableVersion('ffmpeg', ['-version']);
  const ffprobe = executableVersion('ffprobe', ['-version']);
  const chatterboxPython = process.env.CHATTERBOX_PYTHON;
  const openvoicePython = process.env.OPENVOICE_PYTHON;
  const openvoiceRoot = process.env.OPENVOICE_ROOT;
  const rhubarbCommand = process.env.RHUBARB_COMMAND || 'rhubarb';
  const rhubarb = executableVersion(rhubarbCommand, ['--version']);
  const playwrightVersion = packageVersion('playwright');
  const remotionVersion = packageVersion('remotion');
  return {
    platform: process.platform,
    architecture: process.arch,
    demoStudioVersion: packageVersion('@demo-studio/cli') ?? packageVersionFromRoot(),
    nodeVersion: process.version,
    freeBytes: disk.bavail * disk.bsize,
    totalBytes: disk.blocks * disk.bsize,
    components: [
      {
        id: 'node', name: 'Node.js', status: nodeMajor >= 22 ? 'ready' : 'missing',
        version: process.version, detail: nodeMajor >= 22 ? 'Runtime compatible.' : 'Node.js 22 or newer is required.', installable: false,
      },
      {
        id: 'playwright', name: 'Playwright', status: playwrightVersion ? 'ready' : 'missing',
        version: playwrightVersion, detail: 'Capture and browser automation engine.', installable: false,
      },
      {
        id: 'chromium', name: 'Chromium Playwright', status: existsSync(chromiumPath) ? 'ready' : 'missing',
        detail: existsSync(chromiumPath) ? chromiumPath : 'Required to capture product interfaces.', installable: true,
      },
      {
        id: 'remotion', name: 'Remotion', status: remotionVersion ? 'ready' : 'missing',
        version: remotionVersion, detail: 'Video composition and encoding engine.', installable: false,
      },
      {
        id: 'remotion-browser', name: 'Remotion Headless Shell', status: existsSync(remotionBrowserPath) ? 'ready' : 'missing',
        detail: existsSync(remotionBrowserPath) ? remotionBrowserPath : 'Required by Remotion to render frames.', installable: true,
      },
      {
        id: 'ffmpeg', name: 'FFmpeg', status: ffmpeg ? 'ready' : 'optional',
        version: ffmpeg?.replace(/^ffmpeg version\s+/i, '').split(' ')[0],
        detail: ffmpeg ? 'Available for audio and media processing.' : installHint('ffmpeg'), installable: false,
      },
      {
        id: 'ffprobe', name: 'FFprobe', status: ffprobe ? 'ready' : 'optional',
        version: ffprobe?.replace(/^ffprobe version\s+/i, '').split(' ')[0],
        detail: ffprobe ? 'Available for media inspection.' : installHint('ffmpeg'), installable: false,
      },
      {
        id: 'chatterbox', name: 'Chatterbox Multilingual', status: chatterboxPython && existsSync(chatterboxPython) ? 'ready' : 'optional',
        detail: chatterboxPython && existsSync(chatterboxPython) ? chatterboxPython : 'Optional local narration. Configure CHATTERBOX_PYTHON.', installable: false,
      },
      {
        id: 'openvoice', name: 'OpenVoice V2', status: openvoicePython && openvoiceRoot && existsSync(openvoicePython) && existsSync(openvoiceRoot) ? 'ready' : 'optional',
        detail: openvoicePython && openvoiceRoot ? `${openvoicePython} · ${openvoiceRoot}` : 'Optional local narration. Configure OPENVOICE_PYTHON and OPENVOICE_ROOT.', installable: false,
      },
      {
        id: 'rhubarb', name: 'Rhubarb Lip Sync', status: rhubarb ? 'ready' : 'optional',
        version: rhubarb, detail: rhubarb ? rhubarbCommand : 'Optional 2D lip sync. Configure RHUBARB_COMMAND.', installable: false,
      },
    ],
  };
}

function packageVersionFromRoot() {
  const require = createRequire(import.meta.url);
  try {
    return (require(join(packageRoot(), 'package.json')) as {version: string}).version;
  } catch {
    return 'unknown';
  }
}

function installHint(tool: string) {
  if (process.platform === 'darwin') return `Optional. Install with: brew install ${tool}`;
  if (process.platform === 'win32') return `Optional. Install with: winget install Gyan.FFmpeg`;
  return `Optional. Install with your distribution package manager (for example: apt install ${tool}).`;
}

function cliPath(packageName: string, file: string) {
  const require = createRequire(import.meta.url);
  return join(dirname(require.resolve(`${packageName}/package.json`)), file);
}

export class SystemTaskManager {
  private readonly tasks = new Map<string, SystemTask>();
  private current?: {task: SystemTask; controller: AbortController};

  list() {
    return [...this.tasks.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  start(action: SystemTask['action']) {
    if (this.current?.task.status === 'running') throw new Error('A system installation is already running.');
    const task: SystemTask = {
      id: randomUUID(), action, status: 'queued', progress: 0,
      message: 'Waiting to start', logs: [], createdAt: new Date().toISOString(),
    };
    const controller = new AbortController();
    this.tasks.set(task.id, task);
    this.current = {task, controller};
    void this.run(task, controller);
    return task;
  }

  cancel(id: string) {
    if (this.current?.task.id !== id) return false;
    this.current.controller.abort();
    return true;
  }

  private log(task: SystemTask, message: string) {
    task.message = message;
    task.logs.push(message);
    if (task.logs.length > 150) task.logs.splice(0, task.logs.length - 150);
  }

  private command(task: SystemTask, executable: string, args: string[], progress: number) {
    task.progress = progress;
    return new Promise<void>((resolveCommand, rejectCommand) => {
      const child = spawn(executable, args, {cwd: packageRoot(), shell: false, signal: this.current?.controller.signal});
      const output = (chunk: Buffer) => {
        for (const line of chunk.toString().split(/[\r\n]+/).filter(Boolean)) this.log(task, line);
      };
      child.stdout?.on('data', output);
      child.stderr?.on('data', output);
      child.once('error', rejectCommand);
      child.once('exit', (code, signal) => code === 0 ? resolveCommand() : rejectCommand(new Error(`Installation failed (${code ?? signal ?? 'signal'}).`)));
    });
  }

  private async run(task: SystemTask, controller: AbortController) {
    task.status = 'running';
    try {
      if (task.action === 'install-all' || task.action === 'install-chromium') {
        this.log(task, 'Installing Chromium for Playwright…');
        await this.command(task, process.execPath, [cliPath('playwright', 'cli.js'), 'install', 'chromium'], task.action === 'install-all' ? 10 : 20);
      }
      controller.signal.throwIfAborted();
      if (task.action === 'install-all' || task.action === 'install-remotion-browser') {
        this.log(task, 'Preparing Remotion Headless Shell…');
        await this.command(task, process.execPath, [cliPath('@remotion/cli', 'remotion-cli.js'), 'browser', 'ensure'], task.action === 'install-all' ? 55 : 20);
      }
      task.progress = 100;
      task.status = 'completed';
      this.log(task, 'System components are ready.');
    } catch (error) {
      if (controller.signal.aborted) {
        task.status = 'cancelled';
        this.log(task, 'Installation cancelled.');
      } else {
        task.status = 'failed';
        task.error = error instanceof Error ? error.message : String(error);
        this.log(task, task.error);
      }
    } finally {
      task.finishedAt = new Date().toISOString();
      if (this.current?.task.id === task.id) this.current = undefined;
    }
  }
}
