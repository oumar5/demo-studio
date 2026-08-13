import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdir, mkdtemp, readFile, stat, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {stringify} from 'yaml';
import {captureJourney} from '../src/capture.js';
import {loadJourney} from '../src/journeys.js';
import {createNarration} from '../src/narration.js';
import {loadProject} from '../src/project.js';
import {renderJourney} from '../src/render.js';
import {hasCompleted, readRunState, writeRunState} from '../src/state.js';

const enabled = process.env.DEMO_STUDIO_E2E === '1';

test('capture, subtitles and render work end to end', {skip: !enabled}, async () => {
  const html = await readFile(join(import.meta.dirname, '..', 'examples', 'basic', 'index.html'));
  const server = createServer((_request, response) => {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
    response.end(html);
  });
  await new Promise<void>((resolveServer) => server.listen(0, '127.0.0.1', resolveServer));
  const address = server.address();
  assert.ok(address && typeof address === 'object');

  try {
    const root = await mkdtemp(join(tmpdir(), 'demo-studio-e2e-'));
    await writeFile(join(root, 'demo.config.yaml'), stringify({
      version: 1,
      project: {name: 'E2E', language: 'en', fps: 12},
      surfaces: {website: {baseUrl: `http://127.0.0.1:${address.port}`}},
      theme: {logoText: 'E2E'},
    }));
    await mkdir(join(root, 'journeys'), {recursive: true});
    await writeFile(join(root, 'journeys', 'overview.yaml'), stringify({
      version: 1,
      id: 'overview',
      title: 'Portable overview',
      description: 'A short end-to-end portable demonstration.',
      kind: 'overview',
      status: 'ready',
      language: 'en',
      audience: 'Test users',
      viewport: {width: 960, height: 600},
      chapters: [
        {
          id: 'home',
          title: 'Home',
          narration: 'A portable product demonstration.',
          steps: [
            {action: 'navigate', surface: 'website', path: '/', caption: 'Home', holdMs: 300},
          ],
        },
        {
          id: 'action',
          title: 'Action',
          narration: 'Continue from the checkpoint.',
          steps: [
            {action: 'click', selector: {role: 'button', name: 'Commencer'}, caption: 'Action', holdMs: 300},
          ],
        },
      ],
    }));
    const project = await loadProject(root);
    const journey = await loadJourney(project, 'overview');
    const timeline = await captureJourney(project, journey);
    await createNarration(project, journey);
    const output = await renderJourney(project, journey.id);
    assert.equal(timeline.events.filter((event) => event.type === 'action').length, 2);
    assert.ok((await stat(output)).size > 10_000);
    const resumedTimeline = await captureJourney(project, journey, false, {resume: true});
    assert.deepEqual(resumedTimeline, JSON.parse(JSON.stringify(timeline)));
    const state = await readRunState(project, journey.id);
    assert.equal(hasCompleted(state, 'capture'), true);
    assert.equal(hasCompleted(state, 'narration'), true);
    assert.equal(hasCompleted(state, 'render'), true);

    const completedEvents = timeline.events.filter((event) => event.chapterId === 'home');
    const completedDuration = completedEvents.at(-1)?.endMs ?? 0;
    await writeFile(join(project.runsDir, journey.id, 'timeline.json'), JSON.stringify({
      ...timeline,
      durationMs: completedDuration,
      video: undefined,
      events: completedEvents,
    }));
    await writeRunState(project, journey.id, {
      phase: 'capture',
      status: 'running',
      completedPhases: [],
      completedChapters: 1,
      chapterId: 'action',
      chapterIndex: 1,
      stepIndex: 0,
    });
    const checkpointResume = await captureJourney(project, journey, false, {resume: true});
    assert.equal(checkpointResume.events.filter((event) => event.type === 'action').length, 2);
    assert.equal(hasCompleted(await readRunState(project, journey.id), 'capture'), true);
  } finally {
    await new Promise<void>((resolveServer, rejectServer) => server.close((error) => {
      if (error) rejectServer(error);
      else resolveServer();
    }));
  }
});
