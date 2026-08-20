import {existsSync} from 'node:fs';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {renderFingerprint} from './fingerprint.js';
import type {NarrationManifest} from './narration.js';
import type {ProjectContext} from './project.js';
import type {CaptureManifest} from './schema.js';
import {completePhase, failPhase, hasReusablePhase, readRunState, startPhase} from './state.js';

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

export async function renderJourney(
  project: ProjectContext,
  journeyId: string,
  options: {resume?: boolean; signal?: AbortSignal; onLog?: (line: string) => void} = {},
) {
  const runDir = join(project.runsDir, journeyId);
  const timeline = JSON.parse(await readFile(join(runDir, 'timeline.json'), 'utf8')) as CaptureManifest;
  const narration = JSON.parse(await readFile(join(runDir, 'narration.json'), 'utf8')) as NarrationManifest;
  await mkdir(project.outputDir, {recursive: true});
  const output = join(project.outputDir, `${journeyId}-${timeline.language}.mp4`);
  const {loadJourney} = await import('./journeys.js');
  const journey = await loadJourney(project, journeyId);
  const fingerprint = renderFingerprint(project, journey);
  if (options.resume && hasReusablePhase(await readRunState(project, journeyId), 'render', fingerprint) && existsSync(output)) {
    return output;
  }
  await startPhase(project, journeyId, 'render', fingerprint);
  let result: {code: number | null; signal: NodeJS.Signals | null};
  try {
    result = await new Promise((resolveProcess, rejectProcess) => {
      const child = spawn(process.execPath, [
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
      ], {cwd: project.root, shell: false, signal: options.signal});
      const forward = (chunk: Buffer) => {
        const text = chunk.toString();
        (process.env.DEMO_STUDIO_MCP_STDIO === 'yes' ? process.stderr : process.stdout).write(text);
        for (const line of text.split(/\r?\n/).filter(Boolean)) options.onLog?.(line);
      };
      child.stdout?.on('data', forward);
      child.stderr?.on('data', forward);
      child.once('error', rejectProcess);
      child.once('exit', (code, signal) => resolveProcess({code, signal}));
    });
  } catch (error) {
    await failPhase(project, journeyId, 'render', error);
    throw error;
  }
  if (result.code !== 0) {
    const error = new Error(`Remotion render failed (${result.code ?? result.signal ?? 'signal'}).`);
    await failPhase(project, journeyId, 'render', error);
    throw error;
  }
  await completePhase(project, journeyId, 'render', fingerprint);
  return output;
}
