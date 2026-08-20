import {createHash} from 'node:crypto';
import type {ProjectContext} from './project.js';
import type {Journey} from './schema.js';
import type {RunPhase, RunState} from './state.js';

function digest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export function captureFingerprint(project: ProjectContext, journey: Journey) {
  return digest({
    version: 1,
    fps: project.config.project.fps,
    surfaces: project.config.surfaces,
    viewport: journey.viewport,
    setup: journey.setup,
    chapters: journey.chapters.map(({id, title, steps}) => ({id, title, steps})),
  });
}

export function narrationFingerprint(
  project: ProjectContext,
  journey: Journey,
  provider = project.config.pipeline.narration.provider,
) {
  return digest({
    version: 1,
    capture: captureFingerprint(project, journey),
    provider,
    language: journey.language,
    chapters: journey.chapters.map(({id, narration}) => ({id, narration})),
    voice: provider === 'chatterbox'
      ? {
          reference: process.env.CHATTERBOX_REFERENCE_AUDIO ?? null,
          exaggeration: process.env.CHATTERBOX_EXAGGERATION ?? '0.55',
          cfgWeight: process.env.CHATTERBOX_CFG_WEIGHT ?? '0.4',
        }
      : provider === 'openvoice'
        ? {reference: process.env.OPENVOICE_REFERENCE_AUDIO ?? null}
        : null,
  });
}

export function avatarFingerprint(
  project: ProjectContext,
  journey: Journey,
  provider = project.config.pipeline.avatar.provider,
) {
  return digest({
    version: 1,
    narration: narrationFingerprint(project, journey),
    provider,
    mouthAssets: journey.presenter?.mouthAssets ?? null,
  });
}

export function renderFingerprint(project: ProjectContext, journey: Journey) {
  return digest({
    version: 1,
    capture: captureFingerprint(project, journey),
    narration: narrationFingerprint(project, journey),
    avatar: avatarFingerprint(project, journey),
    presenter: journey.presenter ?? null,
    soundtrack: journey.soundtrack ?? null,
    theme: project.config.theme,
    fps: project.config.project.fps,
  });
}

export function journeyFingerprints(
  project: ProjectContext,
  journey: Journey,
): Record<RunPhase, string> {
  return {
    capture: captureFingerprint(project, journey),
    narration: narrationFingerprint(project, journey),
    avatar: avatarFingerprint(project, journey),
    render: renderFingerprint(project, journey),
  };
}

export function outdatedPhases(
  project: ProjectContext,
  journey: Journey,
  state: RunState | undefined,
  outputExists: boolean,
) {
  if (!state) return [] as RunPhase[];
  const expected = journeyFingerprints(project, journey);
  const order: RunPhase[] = ['capture', 'narration', 'avatar', 'render'];
  const firstMismatch = order.findIndex((phase) => (
    state.completedPhases.includes(phase)
    && state.phaseFingerprints?.[phase] !== expected[phase]
  ));
  const invalid = firstMismatch < 0 ? [] : order.slice(firstMismatch);
  if (state.completedPhases.includes('render') && !outputExists && !invalid.includes('render')) {
    invalid.push('render');
  }
  return invalid;
}
