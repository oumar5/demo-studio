import assert from 'node:assert/strict';
import {mkdtemp, readFile, stat, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {ProjectRegistry} from '../src/registry.js';
import {startStudio} from '../src/studio.js';
import {systemSnapshot} from '../src/system.js';

async function close(server: Awaited<ReturnType<typeof startStudio>>['server']) {
  await new Promise<void>((resolveClose, rejectClose) => server.close((error) => {
    if (error) rejectClose(error);
    else resolveClose();
  }));
}

test('project registry imports each valid project once', async () => {
  const root = await mkdtemp(join(tmpdir(), 'demo-studio-registry-'));
  const registry = new ProjectRegistry(join(root, 'registry.json'));
  const {initProject} = await import('../src/project.js');
  const projectRoot = await initProject(join(root, 'project'), {name: 'Imported project'});
  const first = await registry.add(projectRoot);
  const second = await registry.add(projectRoot);
  assert.equal(first.id, second.id);
  assert.equal((await registry.read()).projects.length, 1);
  assert.equal((await registry.get(first.id))?.name, 'Imported project');
  assert.equal(await registry.remove(first.id), true);
  assert.equal((await registry.read()).projects.length, 0);
});

test('studio API creates, lists, imports and unregisters projects', async () => {
  const root = await mkdtemp(join(tmpdir(), 'demo-studio-api-'));
  const studio = await startStudio({port: 0, registryPath: join(root, 'registry.json')});
  try {
    const page = await fetch(studio.url);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Demo Studio/);

    const createdResponse = await fetch(`${studio.url}/api/projects`, {
      method: 'POST',
      headers: {'content-type': 'application/json'},
      body: JSON.stringify({
        parentPath: root,
        name: 'Created from UI',
        language: 'fr',
        baseUrl: 'https://example.com',
      }),
    });
    assert.equal(createdResponse.status, 201);
    const created = await createdResponse.json() as {project: {id: string}};

    const projectsResponse = await fetch(`${studio.url}/api/projects`);
    const projects = await projectsResponse.json() as {projects: Array<{name: string; journeys: unknown[]}>};
    assert.equal(projects.projects[0]?.name, 'Created from UI');
    assert.equal(projects.projects[0]?.journeys.length, 1);
    const createdRoot = join(root, 'created-from-ui');
    assert.ok((await stat(join(createdRoot, 'public', 'assets'))).isDirectory());
    assert.ok((await stat(join(createdRoot, 'public', 'music'))).isDirectory());
    assert.ok((await stat(join(createdRoot, 'public', 'presenters'))).isDirectory());
    assert.ok((await stat(join(createdRoot, 'public', 'runs'))).isDirectory());
    assert.ok((await stat(join(createdRoot, 'media', 'voices'))).isDirectory());
    assert.ok((await stat(join(createdRoot, 'output'))).isDirectory());
    assert.match(await readFile(join(createdRoot, 'README.md'), 'utf8'), /Projet Demo Studio/);
    assert.match(await readFile(join(createdRoot, 'journeys', 'overview.yaml'), 'utf8'), /Présentation du produit/);

    const configResponse = await fetch(`${studio.url}/api/projects/${created.project.id}/config`);
    assert.equal(configResponse.status, 200);
    const configDocument = await configResponse.json() as {config: Record<string, any>; revision: string};
    configDocument.config.project.name = 'Projet configuré';
    const savedConfigResponse = await fetch(`${studio.url}/api/projects/${created.project.id}/config`, {
      method: 'PUT', headers: {'content-type': 'application/json'},
      body: JSON.stringify(configDocument),
    });
    assert.equal(savedConfigResponse.status, 200);
    assert.equal((await readFile(join(createdRoot, 'demo.config.yaml'), 'utf8')).includes('Projet configuré'), true);
    assert.ok((await stat(join(createdRoot, 'demo.config.yaml.bak'))).isFile());
    const conflictingConfig = await fetch(`${studio.url}/api/projects/${created.project.id}/config`, {
      method: 'PUT', headers: {'content-type': 'application/json'},
      body: JSON.stringify(configDocument),
    });
    assert.equal(conflictingConfig.status, 400);
    assert.match((await conflictingConfig.json() as {error: string}).error, /modifié sur le disque/);

    const journeyResponse = await fetch(`${studio.url}/api/projects/${created.project.id}/journeys/overview`);
    const journeyDocument = await journeyResponse.json() as {journey: Record<string, any>; revision: string};
    journeyDocument.journey.title = 'Parcours visuel';
    const savedJourney = await fetch(`${studio.url}/api/projects/${created.project.id}/journeys/overview`, {
      method: 'PUT', headers: {'content-type': 'application/json'}, body: JSON.stringify(journeyDocument),
    });
    assert.equal(savedJourney.status, 200);
    const duplicatedJourney = await fetch(`${studio.url}/api/projects/${created.project.id}/journeys`, {
      method: 'POST', headers: {'content-type': 'application/json'},
      body: JSON.stringify({sourceId: 'overview', id: 'overview-copy', title: 'Copie du parcours'}),
    });
    assert.equal(duplicatedJourney.status, 201);
    assert.ok((await stat(join(createdRoot, 'journeys', 'overview-copy.yaml'))).isFile());

    await writeFile(join(createdRoot, 'public', 'music', 'theme.mp3'), 'audio');
    await writeFile(join(createdRoot, 'public', 'presenters', 'guide.png'), 'image');
    const assetsResponse = await fetch(`${studio.url}/api/projects/${created.project.id}/assets`);
    assert.equal(assetsResponse.status, 200);
    const assets = await assetsResponse.json() as {assets: Array<{path: string; kind: string}>};
    assert.deepEqual(assets.assets.map((asset) => [asset.path, asset.kind]).sort(), [
      ['music/theme.mp3', 'music'],
      ['presenters/guide.png', 'presenter'],
    ]);
    const mediaResponse = await fetch(`${studio.url}/api/projects/${created.project.id}/assets/file?path=${encodeURIComponent('music/theme.mp3')}`);
    assert.equal(mediaResponse.status, 200);
    assert.equal(await mediaResponse.text(), 'audio');
    const escapedMedia = await fetch(`${studio.url}/api/projects/${created.project.id}/assets/file?path=${encodeURIComponent('../README.md')}`);
    assert.equal(escapedMedia.status, 400);

    const systemResponse = await fetch(`${studio.url}/api/system`);
    assert.equal(systemResponse.status, 200);
    const system = await systemResponse.json() as {system: {components: Array<{id: string}>}};
    assert.ok(system.system.components.some((component) => component.id === 'chromium'));
    assert.ok(system.system.components.some((component) => component.id === 'remotion-browser'));

    const importedResponse = await fetch(`${studio.url}/api/projects/import`, {
      method: 'POST',
      headers: {'content-type': 'application/json'},
      body: JSON.stringify({path: join(root, 'created-from-ui')}),
    });
    assert.equal(importedResponse.status, 201);

    const removed = await fetch(`${studio.url}/api/projects/${created.project.id}`, {method: 'DELETE'});
    assert.equal(removed.status, 200);
    assert.deepEqual(await removed.json(), {removed: true});
  } finally {
    await close(studio.server);
  }
});

test('studio interface provides explicit modal controls and directory interactions', async () => {
  const root = join(import.meta.dirname, '..', 'studio');
  const [html, script] = await Promise.all([
    readFile(join(root, 'index.html'), 'utf8'),
    readFile(join(root, 'app.js'), 'utf8'),
  ]);
  assert.match(html, /data-close/);
  assert.match(html, /data-drop="import"/);
  assert.match(html, /data-browse="import"/);
  assert.match(html, /id="mobile-projects"/);
  assert.match(html, /data-action="system"/);
  assert.match(html, /id="journey-dialog"/);
  assert.match(html, /id="step-dialog"/);
  assert.match(script, /event\.target === dialog/);
  assert.match(script, /addEventListener\('cancel'/);
  assert.match(script, /event\.key !== 'Escape'/);
  assert.match(script, /button:not\(\[data-close\]\)/);
  assert.match(script, /const payload = Object\.fromEntries\(new FormData\(form\)\);\n  setFormBusy/);
  assert.match(script, /text\/uri-list/);
  assert.match(script, /install-remotion-browser/);
  assert.match(script, /Mettre en pause/);
  assert.match(script, /data-stop-mode="pause"/);
  assert.match(script, /partial \? 'Continuer'/);
  assert.match(script, /Synchronisation de la bouche/);
  assert.match(script, /Chatterbox — local recommandé/);
  assert.match(script, /data-asset-import/);
  assert.match(script, /assets\/import/);
  assert.match(script, /renderJourneyEditor/);
  assert.match(script, /data-project-tab/);
  assert.match(script, /data-ready-journey/);
  assert.match(script, /Enregistrer et rendre prêt/);
  assert.match(script, /makeJourneyReady/);
  assert.match(script, /renderMediaLibrary/);
  assert.match(script, /renderRecorder/);
  assert.match(script, /recorder-start-form/);
  assert.match(script, /data-drag-step/);
  assert.match(script, /outdatedPhases/);
  assert.doesNotMatch(script, /Passez son champ <code>status<\/code>/);
  assert.doesNotMatch(script, /\bconfirm\(/);
});

test('system diagnostics report runtime, disk and required engines', async () => {
  const snapshot = await systemSnapshot();
  assert.match(snapshot.nodeVersion, /^v\d+/);
  assert.ok(snapshot.totalBytes > 0);
  assert.ok(snapshot.freeBytes > 0);
  assert.ok(snapshot.components.some((component) => component.id === 'node' && component.status === 'ready'));
  assert.ok(snapshot.components.some((component) => component.id === 'playwright'));
  assert.ok(snapshot.components.some((component) => component.id === 'ffmpeg'));
});
