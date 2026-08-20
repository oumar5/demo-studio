import {existsSync} from 'node:fs';
import {mkdir, readFile, rename, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import type {ProjectContext} from './project.js';

export type RunPhase = 'capture' | 'narration' | 'avatar' | 'render';
export type RunStatus = 'running' | 'failed' | 'cancelled' | 'completed';

export type RunState = {
  version: 1;
  journeyId: string;
  phase: RunPhase;
  status: RunStatus;
  completedPhases: RunPhase[];
  completedChapters: number;
  phaseFingerprints?: Partial<Record<RunPhase, string>>;
  chapterId?: string;
  chapterIndex?: number;
  stepIndex?: number;
  error?: string;
  processId?: number;
  updatedAt: string;
};

export function runDirectory(project: ProjectContext, journeyId: string) {
  return join(project.runsDir, journeyId);
}

export function statePath(project: ProjectContext, journeyId: string) {
  return join(runDirectory(project, journeyId), 'run-state.json');
}

export async function readRunState(project: ProjectContext, journeyId: string) {
  const path = statePath(project, journeyId);
  if (!existsSync(path)) return undefined;
  return JSON.parse(await readFile(path, 'utf8')) as RunState;
}

export async function writeRunState(
  project: ProjectContext,
  journeyId: string,
  update: Partial<RunState> & Pick<RunState, 'phase' | 'status'>,
) {
  const directory = runDirectory(project, journeyId);
  await mkdir(directory, {recursive: true});
  const previous = await readRunState(project, journeyId);
  const state: RunState = {
    version: 1,
    journeyId,
    completedPhases: [],
    completedChapters: 0,
    ...previous,
    ...update,
    processId: update.status === 'running' ? process.pid : undefined,
    updatedAt: new Date().toISOString(),
  };
  const target = statePath(project, journeyId);
  const temporary = `${target}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(state, null, 2)}\n`);
  await rename(temporary, target);
  return state;
}

export function hasCompleted(state: RunState | undefined, phase: RunPhase) {
  return state?.completedPhases.includes(phase) ?? false;
}

export async function startPhase(
  project: ProjectContext,
  journeyId: string,
  phase: RunPhase,
  fingerprint?: string,
) {
  const previous = await readRunState(project, journeyId);
  const order: RunPhase[] = ['capture', 'narration', 'avatar', 'render'];
  const completedPhases = (previous?.completedPhases ?? []).filter((item) => order.indexOf(item) < order.indexOf(phase));
  const phaseFingerprints = Object.fromEntries(
    Object.entries(previous?.phaseFingerprints ?? {}).filter(([item]) => (
      order.indexOf(item as RunPhase) < order.indexOf(phase)
    )),
  );
  if (fingerprint) phaseFingerprints[phase] = fingerprint;
  return writeRunState(project, journeyId, {
    phase,
    status: 'running',
    completedPhases,
    phaseFingerprints,
    error: undefined,
  });
}

export async function completePhase(
  project: ProjectContext,
  journeyId: string,
  phase: RunPhase,
  fingerprint?: string,
) {
  const previous = await readRunState(project, journeyId);
  const completedPhases = [...new Set([...(previous?.completedPhases ?? []), phase])];
  const phaseFingerprints = {...previous?.phaseFingerprints};
  if (fingerprint) phaseFingerprints[phase] = fingerprint;
  return writeRunState(project, journeyId, {
    phase,
    status: 'completed',
    completedPhases,
    phaseFingerprints,
    error: undefined,
  });
}

export function hasReusablePhase(
  state: RunState | undefined,
  phase: RunPhase,
  fingerprint: string,
) {
  return hasCompleted(state, phase) && state?.phaseFingerprints?.[phase] === fingerprint;
}

export async function failPhase(project: ProjectContext, journeyId: string, phase: RunPhase, error: unknown) {
  return writeRunState(project, journeyId, {
    phase,
    status: 'failed',
    error: error instanceof Error ? error.message : String(error),
  });
}

export async function cancelPhase(project: ProjectContext, journeyId: string, phase: RunPhase) {
  return writeRunState(project, journeyId, {
    phase,
    status: 'cancelled',
    error: 'Execution stopped by the user.',
  });
}

export async function resetRun(project: ProjectContext, journeyId: string, language?: string) {
  await rm(runDirectory(project, journeyId), {recursive: true, force: true});
  if (language) await rm(join(project.outputDir, `${journeyId}-${language}.mp4`), {force: true});
}

export function effectiveRunStatus(state: RunState | undefined): RunStatus | 'interrupted' | 'outdated' | 'not-started' {
  if (!state) return 'not-started';
  let status: RunStatus | 'interrupted' = state.status;
  if (state.status === 'running' && state.processId) {
    try {
      process.kill(state.processId, 0);
    } catch {
      status = 'interrupted';
    }
  }
  return status;
}

export function describeRunState(state: RunState | undefined) {
  if (!state) return 'not-started';
  const status = effectiveRunStatus(state);
  const progress = state.phase === 'capture'
    ? [
      `, ${state.completedChapters} chapter(s) completed`,
      state.chapterId ? `, current chapter: ${state.chapterId}` : '',
      state.stepIndex !== undefined ? `, step: ${state.stepIndex + 1}` : '',
    ].join('')
    : '';
  const error = state.error ? `, error: ${state.error}` : '';
  return `${status} (${state.phase}${progress}${error}, updated ${state.updatedAt})`;
}
