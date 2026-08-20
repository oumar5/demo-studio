import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {mkdir, mkdtemp, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {stringify} from 'yaml';
import {loadProject} from '../src/project.js';
import {
  completePhase,
  describeRunState,
  failPhase,
  hasCompleted,
  hasReusablePhase,
  readRunState,
  resetRun,
  startPhase,
} from '../src/state.js';

async function temporaryProject() {
  const root = await mkdtemp(join(tmpdir(), 'demo-studio-state-'));
  await writeFile(join(root, 'demo.config.yaml'), stringify({
    version: 1,
    project: {name: 'State test'},
    surfaces: {website: {baseUrl: 'https://example.com'}},
  }));
  return loadProject(root);
}

test('run state persists phase completion and failures', async () => {
  const project = await temporaryProject();
  await startPhase(project, 'overview', 'capture');
  let state = await readRunState(project, 'overview');
  assert.equal(state?.status, 'running');
  assert.equal(state?.processId, process.pid);

  await completePhase(project, 'overview', 'capture', 'capture-v1');
  state = await readRunState(project, 'overview');
  assert.equal(state?.status, 'completed');
  assert.equal(hasCompleted(state, 'capture'), true);
  assert.equal(hasReusablePhase(state, 'capture', 'capture-v1'), true);
  assert.equal(hasReusablePhase(state, 'capture', 'capture-v2'), false);

  await startPhase(project, 'overview', 'narration');
  await failPhase(project, 'overview', 'narration', new Error('provider unavailable'));
  state = await readRunState(project, 'overview');
  assert.equal(state?.status, 'failed');
  assert.match(describeRunState(state), /provider unavailable/);

  await completePhase(project, 'overview', 'narration');
  await completePhase(project, 'overview', 'avatar');
  await startPhase(project, 'overview', 'narration');
  state = await readRunState(project, 'overview');
  assert.deepEqual(state?.completedPhases, ['capture']);
});

test('reset removes run artifacts and the rendered video', async () => {
  const project = await temporaryProject();
  await startPhase(project, 'overview', 'capture');
  await mkdir(project.outputDir, {recursive: true});
  await writeFile(join(project.outputDir, 'overview-en.mp4'), 'video');
  await resetRun(project, 'overview', 'en');
  assert.equal(await readRunState(project, 'overview'), undefined);
  assert.equal(existsSync(join(project.outputDir, 'overview-en.mp4')), false);
});
