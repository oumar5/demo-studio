import assert from 'node:assert/strict';
import {mkdtemp, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {stringify} from 'yaml';
import {captureFingerprint, outdatedPhases, renderFingerprint} from '../src/fingerprint.js';
import {loadProject} from '../src/project.js';
import {journeySchema} from '../src/schema.js';
import type {RunState} from '../src/state.js';

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'demo-studio-fingerprint-'));
  await writeFile(join(root, 'demo.config.yaml'), stringify({
    version: 1,
    project: {name: 'Fingerprint'},
    surfaces: {website: {baseUrl: 'https://example.com'}},
  }));
  const project = await loadProject(root);
  const journey = journeySchema.parse({
    version: 1,
    id: 'overview',
    title: 'Overview',
    description: 'A deterministic product overview.',
    status: 'ready',
    audience: 'Users',
    chapters: [{
      id: 'home',
      title: 'Home',
      narration: 'Welcome to the product.',
      steps: [{action: 'navigate', surface: 'website', path: '/'}],
    }],
  });
  return {project, journey};
}

test('phase fingerprints invalidate capture and downstream output after a journey change', async () => {
  const {project, journey} = await fixture();
  const capture = captureFingerprint(project, journey);
  const render = renderFingerprint(project, journey);
  const changed = structuredClone(journey);
  const firstStep = changed.chapters[0]!.steps[0]!;
  assert.equal(firstStep.action, 'navigate');
  if (firstStep.action === 'navigate') firstStep.path = '/changed';
  const state: RunState = {
    version: 1 as const,
    journeyId: journey.id,
    phase: 'render' as const,
    status: 'completed' as const,
    completedPhases: ['capture', 'narration', 'avatar', 'render'],
    completedChapters: 1,
    phaseFingerprints: {capture, render},
    updatedAt: new Date().toISOString(),
  };
  assert.deepEqual(outdatedPhases(project, changed, state, true), [
    'capture', 'narration', 'avatar', 'render',
  ]);
});

test('a missing rendered file invalidates only the render phase', async () => {
  const {project, journey} = await fixture();
  const capture = captureFingerprint(project, journey);
  const render = renderFingerprint(project, journey);
  const state: RunState = {
    version: 1 as const,
    journeyId: journey.id,
    phase: 'render' as const,
    status: 'completed' as const,
    completedPhases: ['capture', 'render'],
    completedChapters: 1,
    phaseFingerprints: {capture, render},
    updatedAt: new Date().toISOString(),
  };
  assert.deepEqual(outdatedPhases(project, journey, state, false), ['render']);
});
