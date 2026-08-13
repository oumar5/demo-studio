import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readFile, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {parse} from 'yaml';
import {initProject, loadProject} from '../src/project.js';
import {loadJourneys} from '../src/journeys.js';
import {journeySchema, projectConfigSchema} from '../src/schema.js';

test('configuration accepts arbitrary named surfaces', () => {
  const config = projectConfigSchema.parse({
    version: 1,
    project: {name: 'Portable demo'},
    surfaces: {
      storefront: {baseUrl: 'https://example.com'},
      backoffice: {baseUrl: 'https://admin.example.com'},
    },
  });
  assert.deepEqual(Object.keys(config.surfaces), ['storefront', 'backoffice']);
  assert.equal(config.pipeline.narration.provider, 'none');
  assert.equal(config.pipeline.avatar.provider, 'none');
});

test('journeys support upload and network actions without product vocabulary', () => {
  const journey = journeySchema.parse({
    version: 1,
    id: 'offline-upload',
    title: 'Offline upload',
    description: 'A portable upload and network scenario.',
    kind: 'tutorial',
    status: 'ready',
    language: 'en',
    audience: 'Operators',
    chapters: [{
      id: 'flow',
      title: 'Run flow',
      narration: 'Upload a file while changing network state.',
      steps: [
        {action: 'network', online: false},
        {action: 'upload', selector: {label: 'Document'}, pathFromEnv: 'DEMO_FILE'},
      ],
    }],
  });
  assert.equal(journey.chapters[0]?.steps.length, 2);
});

test('journeys preserve generic personas and validate complete mouth assets', () => {
  const base = {
    version: 1,
    id: 'persona-demo',
    title: 'Persona demonstration',
    description: 'A journey with reusable persona metadata.',
    status: 'ready',
    audience: 'Operators',
    persona: {key: 'operator', displayName: 'Demo operator', email: 'demo@example.com'},
    presenter: {name: 'Guide', initials: 'DG', visibility: 'narration'},
    chapters: [{id: 'home', title: 'Home', narration: 'Welcome.', steps: [{action: 'navigate', surface: 'website', path: '/'}]}],
  };
  assert.equal(journeySchema.parse(base).persona?.key, 'operator');
  assert.throws(() => journeySchema.parse({...base, presenter: {...base.presenter, mouthAssets: {small: 'mouth.png'}}}));
  const journey = journeySchema.parse({...base, presenter: {...base.presenter, asset: 'presenter.png', mouthAssets: {
    small: 'mouth-small.png', round: 'mouth-round.png', wide: 'mouth-wide.png',
  }}});
  assert.equal(journey.presenter?.mouthAssets?.round, 'mouth-round.png');
});

test('init creates a standalone valid project', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'demo-studio-test-'));
  const root = await initProject(join(parent, 'project'));
  const project = await loadProject(root);
  const journeys = await loadJourneys(project);
  assert.equal(journeys.length, 1);
  assert.equal(journeys[0]?.id, 'overview');
  assert.equal(parse(await readFile(join(root, 'demo.config.yaml'), 'utf8')).version, 1);
});

test('init refuses to overwrite a non-empty directory', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'demo-studio-safe-init-'));
  const root = join(parent, 'existing');
  await mkdir(root);
  await writeFile(join(root, 'important.txt'), 'keep me');
  await assert.rejects(() => initProject(root), /not empty/);
  assert.equal(await readFile(join(root, 'important.txt'), 'utf8'), 'keep me');
});
