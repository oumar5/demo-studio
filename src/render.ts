import {existsSync} from 'node:fs';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import type {NarrationManifest} from './narration.js';
import type {ProjectContext} from './project.js';
import type {CaptureManifest} from './schema.js';

function packageRoot() {
  return dirname(dirname(fileURLToPath(import.meta.url)));
}

function remotionEntry() {
  const require = createRequire(import.meta.url);
  try {
    const manifest = require.resolve('@remotion/cli/package.json');
    return join(dirname(manifest), 'remotion-cli.js');
  } catch {
    throw new Error('Remotion executable not found. Install @demo-studio/cli locally or globally.');
  }
}

function videoEntry() {
  const base = dirname(fileURLToPath(import.meta.url));
  const compiled = join(packageRoot(), 'dist', 'video', 'index.js');
  const adjacentCompiled = join(base, 'video', 'index.js');
  const source = join(base, 'video', 'index.ts');
  if (existsSync(compiled)) return compiled;
  if (existsSync(adjacentCompiled)) return adjacentCompiled;
  if (existsSync(source)) return source;
  throw new Error('Demo Studio video entry not found.');
}

export async function renderJourney(project: ProjectContext, journeyId: string) {
  const runDir = join(project.runsDir, journeyId);
  const timeline = JSON.parse(await readFile(join(runDir, 'timeline.json'), 'utf8')) as CaptureManifest;
  const narration = JSON.parse(await readFile(join(runDir, 'narration.json'), 'utf8')) as NarrationManifest;
  await mkdir(project.outputDir, {recursive: true});
  const output = join(project.outputDir, `${journeyId}-${timeline.language}.mp4`);
  const result = spawnSync(process.execPath, [
    remotionEntry(),
    'render',
    videoEntry(),
    'DemoStudio',
    output,
    '--props',
    JSON.stringify({timeline, narration}),
    '--codec',
    'h264',
    '--pixel-format',
    'yuv420p',
    '--public-dir',
    project.publicDir,
  ], {cwd: project.root, stdio: 'inherit', shell: false});
  if (result.status !== 0) throw new Error(`Remotion render failed (${result.status ?? 'signal'}).`);
  return output;
}
