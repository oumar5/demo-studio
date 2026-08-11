import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright';

export type Diagnostic = {
  name: string;
  status: 'ok' | 'missing' | 'optional';
  detail: string;
};

function commandAvailable(command: string, args: string[]) {
  const result = spawnSync(command, args, {encoding: 'utf8', shell: false});
  return result.status === 0;
}

export function diagnostics(): Diagnostic[] {
  const nodeMajor = Number.parseInt(process.versions.node.split('.')[0] ?? '0', 10);
  const browserPath = chromium.executablePath();
  return [
    {
      name: 'Node.js',
      status: nodeMajor >= 22 ? 'ok' : 'missing',
      detail: `${process.version} (${process.platform}/${process.arch})`,
    },
    {
      name: 'Playwright Chromium',
      status: existsSync(browserPath) ? 'ok' : 'missing',
      detail: existsSync(browserPath) ? browserPath : 'Run: npx playwright install chromium',
    },
    {
      name: 'FFmpeg',
      status: commandAvailable('ffmpeg', ['-version']) ? 'ok' : 'optional',
      detail: 'Required for audio inspection and external narration providers.',
    },
    {
      name: 'FFprobe',
      status: commandAvailable('ffprobe', ['-version']) ? 'ok' : 'optional',
      detail: 'Required for precise external audio timing.',
    },
  ];
}

export function printDoctor() {
  const results = diagnostics();
  for (const result of results) {
    const icon = result.status === 'ok' ? '✓' : result.status === 'optional' ? '○' : '✗';
    console.log(`${icon} ${result.name}: ${result.detail}`);
  }
  return results.every((result) => result.status !== 'missing');
}
