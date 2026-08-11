import assert from 'node:assert/strict';
import {mkdtemp, readFile} from 'node:fs/promises';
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

test('init creates a standalone valid project', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'demo-studio-test-'));
  const root = await initProject(join(parent, 'project'));
  const project = await loadProject(root);
  const journeys = await loadJourneys(project);
  assert.equal(journeys.length, 1);
  assert.equal(journeys[0]?.id, 'overview');
  assert.equal(parse(await readFile(join(root, 'demo.config.yaml'), 'utf8')).version, 1);
});
