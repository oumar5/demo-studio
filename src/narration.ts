import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import type {ProjectContext} from './project.js';
import type {CaptureManifest, Journey} from './schema.js';

export type NarrationSegment = {
  chapterId: string;
  startMs: number;
  endMs: number;
  text: string;
  audio?: string;
};

export type NarrationManifest = {
  provider: string;
  language: string;
  segments: NarrationSegment[];
};

function srtTime(milliseconds: number) {
  const safe = Math.max(0, Math.round(milliseconds));
  const hours = Math.floor(safe / 3_600_000);
  const minutes = Math.floor((safe % 3_600_000) / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1000);
  const millis = safe % 1000;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
}

export async function createNarration(project: ProjectContext, journey: Journey, provider = 'none') {
  if (provider !== 'none') {
    throw new Error(`Narration provider ${provider} is not installed. The core package only ships the portable "none" provider.`);
  }
  const runDir = join(project.runsDir, journey.id);
  await mkdir(runDir, {recursive: true});
  const timeline = JSON.parse(await readFile(join(runDir, 'timeline.json'), 'utf8')) as CaptureManifest;
  const chapterEvents = timeline.events.filter((event) => event.type === 'chapter');
  const segments = journey.chapters.map((chapter, index): NarrationSegment => {
    const startMs = chapterEvents.find((event) => event.chapterId === chapter.id)?.atMs ?? 0;
    const nextStartMs = chapterEvents[index + 1]?.atMs ?? timeline.durationMs;
    const estimatedDurationMs = Math.max(1800, chapter.narration.split(/\s+/).length * 390);
    return {
      chapterId: chapter.id,
      startMs,
      endMs: Math.max(nextStartMs, startMs + estimatedDurationMs),
      text: chapter.narration,
    };
  });
  const manifest: NarrationManifest = {provider, language: journey.language, segments};
  await writeFile(join(runDir, 'narration.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  const subtitles = segments.map((segment, index) => [
    String(index + 1),
    `${srtTime(segment.startMs)} --> ${srtTime(segment.endMs)}`,
    segment.text,
    '',
  ].join('\n')).join('\n');
  await writeFile(join(runDir, `${journey.language}.srt`), subtitles);
  return manifest;
}
