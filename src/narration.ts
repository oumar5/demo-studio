import {spawnSync} from 'node:child_process';
import {mkdir, readFile, rename, rm, stat, writeFile} from 'node:fs/promises';
import {dirname, join, relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {narrationFingerprint} from './fingerprint.js';
import type {ProjectContext} from './project.js';
import {requiredEnv} from './project.js';
import {runProcess} from './process.js';
import type {CaptureManifest, Journey} from './schema.js';
import {completePhase, failPhase, hasReusablePhase, readRunState, startPhase} from './state.js';

export type NarrationProvider = 'none' | 'chatterbox' | 'openvoice';
export type MouthCue = {startMs: number; endMs: number; value: string};

export type NarrationSegment = {
  chapterId: string;
  startMs: number;
  endMs: number;
  text: string;
  audio?: string;
  mouthCues?: MouthCue[];
};

export type NarrationManifest = {
  provider: NarrationProvider;
  avatarProvider?: 'none' | 'rhubarb';
  language: string;
  segments: NarrationSegment[];
};

function packageRoot() {
  return dirname(dirname(fileURLToPath(import.meta.url)));
}

function publicPath(project: ProjectContext, path: string) {
  const value = relative(project.publicDir, path);
  if (value.startsWith('..')) throw new Error('The runs directory must be inside the public directory for audio rendering.');
  return value.split('\\').join('/');
}

function audioDurationMs(path: string) {
  const result = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', path], {encoding: 'utf8', shell: false});
  const milliseconds = Number.parseFloat(result.stdout.trim()) * 1000;
  if (result.status !== 0 || !Number.isFinite(milliseconds) || milliseconds <= 0) throw new Error(`Audio duration cannot be read: ${path}`);
  return Math.ceil(milliseconds);
}

async function normalizeSpeech(path: string) {
  const temporary = `${path}.normalized.wav`;
  try {
    await runProcess('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', path, '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-ar', '48000', '-c:a', 'pcm_s16le', temporary]);
    await rename(temporary, path);
  } finally {
    await rm(temporary, {force: true});
  }
}

function srtTime(milliseconds: number) {
  const safe = Math.max(0, Math.round(milliseconds));
  const hours = Math.floor(safe / 3_600_000);
  const minutes = Math.floor((safe % 3_600_000) / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1000);
  const millis = safe % 1000;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
}

async function generateLocalSpeech(project: ProjectContext, provider: Exclude<NarrationProvider, 'none'>, requests: Array<{text: string; output: string}>, language: string) {
  const reference = process.env[provider === 'chatterbox' ? 'CHATTERBOX_REFERENCE_AUDIO' : 'OPENVOICE_REFERENCE_AUDIO']?.trim();
  if (reference && process.env.VOICE_REFERENCE_CONSENT !== 'yes') {
    throw new Error('A reference voice requires VOICE_REFERENCE_CONSENT=yes after explicit authorization.');
  }
  const requestFile = join(project.runsDir, `.${provider}-request.json`);
  await writeFile(requestFile, `${JSON.stringify({language: provider === 'openvoice' ? language.toUpperCase() : language.toLowerCase(), reference: reference || null, exaggeration: Number(process.env.CHATTERBOX_EXAGGERATION ?? '0.55'), cfgWeight: Number(process.env.CHATTERBOX_CFG_WEIGHT ?? '0.4'), requests}, null, 2)}\n`);
  try {
    if (provider === 'chatterbox') {
      await runProcess(requiredEnv('CHATTERBOX_PYTHON'), [join(packageRoot(), 'tools', 'chatterbox_tts.py'), '--request', requestFile]);
    } else {
      await runProcess(process.env.OPENVOICE_PYTHON || 'python3', [join(packageRoot(), 'tools', 'openvoice_tts.py'), '--root', requiredEnv('OPENVOICE_ROOT'), '--request', requestFile]);
    }
  } finally {
    await rm(requestFile, {force: true});
  }
}

async function reusableNarration(project: ProjectContext, journey: Journey, provider: NarrationProvider, fingerprint: string) {
  if (!hasReusablePhase(await readRunState(project, journey.id), 'narration', fingerprint)) return undefined;
  try {
    const manifest = JSON.parse(await readFile(join(project.runsDir, journey.id, 'narration.json'), 'utf8')) as NarrationManifest;
    if (manifest.provider !== provider) return undefined;
    if (manifest.segments.length !== journey.chapters.length) return undefined;
    if (manifest.segments.some((segment, index) => segment.chapterId !== journey.chapters[index]?.id || segment.text !== journey.chapters[index]?.narration)) return undefined;
    for (const segment of manifest.segments) if (segment.audio) await stat(join(project.publicDir, segment.audio));
    return manifest;
  } catch {
    return undefined;
  }
}

export async function createNarration(project: ProjectContext, journey: Journey, rawProvider: string = project.config.pipeline.narration.provider, options: {resume?: boolean} = {}) {
  if (!['none', 'chatterbox', 'openvoice'].includes(rawProvider)) throw new Error(`Unknown narration provider: ${rawProvider}`);
  const provider = rawProvider as NarrationProvider;
  const fingerprint = narrationFingerprint(project, journey, provider);
  if (options.resume) {
    const reusable = await reusableNarration(project, journey, provider, fingerprint);
    if (reusable) return reusable;
  }
  await startPhase(project, journey.id, 'narration', fingerprint);
  try {
    const runDir = join(project.runsDir, journey.id);
    const timeline = JSON.parse(await readFile(join(runDir, 'timeline.json'), 'utf8')) as CaptureManifest;
    const chapterEvents = timeline.events.filter((event) => event.type === 'chapter');
    const audioDir = join(runDir, 'audio');
    await mkdir(audioDir, {recursive: true});
    const outputs: string[] = [];
    const requests: Array<{text: string; output: string}> = [];
    const segments = journey.chapters.map((chapter, index): NarrationSegment => {
      const startMs = chapterEvents.find((event) => event.chapterId === chapter.id)?.atMs ?? 0;
      const nextStartMs = chapterEvents[index + 1]?.atMs ?? timeline.durationMs;
      const estimated = Math.max(1800, chapter.narration.split(/\s+/).length * 390);
      const segment: NarrationSegment = {chapterId: chapter.id, startMs, endMs: Math.max(nextStartMs, startMs + estimated), text: chapter.narration};
      if (provider !== 'none') {
        const output = join(audioDir, `${String(index + 1).padStart(2, '0')}-${chapter.id}.wav`);
        outputs.push(output);
        requests.push({text: chapter.narration, output});
        segment.audio = publicPath(project, output);
      }
      return segment;
    });
    if (provider !== 'none') {
      await generateLocalSpeech(project, provider, requests, journey.language);
      for (const output of outputs) await normalizeSpeech(output);
      let previousEnd = 0;
      for (const [index, segment] of segments.entries()) {
        segment.startMs = Math.max(segment.startMs, index === 0 ? 0 : previousEnd + 160);
        segment.endMs = segment.startMs + audioDurationMs(outputs[index]!);
        previousEnd = segment.endMs;
      }
    }
    const manifest: NarrationManifest = {provider, language: journey.language, segments};
    await writeFile(join(runDir, 'narration.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    const subtitles = segments.map((segment, index) => `${index + 1}\n${srtTime(segment.startMs)} --> ${srtTime(segment.endMs)}\n${segment.text}\n`).join('\n');
    await writeFile(join(runDir, `${journey.language}.srt`), subtitles);
    await completePhase(project, journey.id, 'narration', fingerprint);
    return manifest;
  } catch (error) {
    await failPhase(project, journey.id, 'narration', error);
    throw error;
  }
}
