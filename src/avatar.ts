import {mkdir, readFile, stat, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {avatarFingerprint} from './fingerprint.js';
import type {NarrationManifest} from './narration.js';
import type {ProjectContext} from './project.js';
import {runProcess} from './process.js';
import type {Journey} from './schema.js';
import {completePhase, failPhase, hasReusablePhase, readRunState, startPhase} from './state.js';

export type AvatarProvider = 'none' | 'rhubarb';
const mouthShapes = new Set(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'X']);

export function normalizeRhubarbCues(input: unknown) {
  if (!Array.isArray(input)) throw new Error('Rhubarb returned no mouth cues.');
  return input.map((cue, index) => {
    if (!cue || typeof cue !== 'object') throw new Error(`Invalid Rhubarb cue at index ${index}.`);
    const item = cue as {start?: unknown; end?: unknown; value?: unknown};
    const startMs = Math.round(Number(item.start) * 1000);
    const endMs = Math.round(Number(item.end) * 1000);
    const value = String(item.value ?? '');
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs || !mouthShapes.has(value)) throw new Error(`Invalid Rhubarb cue at index ${index}.`);
    return {startMs, endMs, value};
  });
}

async function reusableAvatar(project: ProjectContext, journey: Journey, provider: AvatarProvider, fingerprint: string) {
  if (!hasReusablePhase(await readRunState(project, journey.id), 'avatar', fingerprint)) return undefined;
  try {
    const manifest = JSON.parse(await readFile(join(project.runsDir, journey.id, 'narration.json'), 'utf8')) as NarrationManifest;
    return manifest.avatarProvider === provider ? manifest : undefined;
  } catch {
    return undefined;
  }
}

export async function createAvatar(project: ProjectContext, journey: Journey, rawProvider: string = project.config.pipeline.avatar.provider, options: {resume?: boolean} = {}) {
  if (!['none', 'rhubarb'].includes(rawProvider)) throw new Error(`Unknown avatar provider: ${rawProvider}`);
  const provider = rawProvider as AvatarProvider;
  const fingerprint = avatarFingerprint(project, journey, provider);
  if (options.resume) {
    const reusable = await reusableAvatar(project, journey, provider, fingerprint);
    if (reusable) return reusable;
  }
  await startPhase(project, journey.id, 'avatar', fingerprint);
  try {
    const narrationPath = join(project.runsDir, journey.id, 'narration.json');
    const narration = JSON.parse(await readFile(narrationPath, 'utf8')) as NarrationManifest;
    if (provider === 'rhubarb') {
      if (!journey.presenter) throw new Error('Rhubarb requires a presenter in the journey.');
      if (narration.provider === 'none') throw new Error('Rhubarb requires generated narration audio.');
      const command = process.env.RHUBARB_COMMAND || 'rhubarb';
      const workDir = join(project.runsDir, journey.id, 'avatar-work', 'rhubarb');
      await mkdir(workDir, {recursive: true});
      for (const [index, segment] of narration.segments.entries()) {
        if (!segment.audio) throw new Error(`Missing audio for ${segment.chapterId}.`);
        const audio = join(project.publicDir, segment.audio);
        await stat(audio);
        const stem = `${String(index + 1).padStart(2, '0')}-${segment.chapterId}`;
        const dialog = join(workDir, `${stem}.txt`);
        const cues = join(workDir, `${stem}.json`);
        await writeFile(dialog, `${segment.text}\n`);
        await runProcess(command, ['-f', 'json', '-r', 'phonetic', '-d', dialog, '-o', cues, audio]);
        const result = JSON.parse(await readFile(cues, 'utf8')) as {mouthCues?: unknown};
        segment.mouthCues = normalizeRhubarbCues(result.mouthCues);
      }
    } else {
      for (const segment of narration.segments) delete segment.mouthCues;
    }
    narration.avatarProvider = provider;
    await writeFile(narrationPath, `${JSON.stringify(narration, null, 2)}\n`);
    await completePhase(project, journey.id, 'avatar', fingerprint);
    return narration;
  } catch (error) {
    await failPhase(project, journey.id, 'avatar', error);
    throw error;
  }
}
