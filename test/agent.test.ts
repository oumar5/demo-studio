import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {startAgent} from '../src/agent.js';
import {initProject} from '../src/project.js';
import {ProjectRegistry} from '../src/registry.js';
import {parseExecutionTask} from '../src/tasks.js';

async function close(server: Awaited<ReturnType<typeof startAgent>>['server']) {
  await new Promise<void>((resolveClose, rejectClose) => server.close((error) => {
    if (error) rejectClose(error);
    else resolveClose();
  }));
}

test('execution tasks are structured and reject arbitrary terminal commands', () => {
  assert.deepEqual(parseExecutionTask({
    version: 1,
    action: 'run_journey',
    projectId: '0123456789abcdef',
    journeyId: 'overview',
  }), {
    version: 1,
    action: 'run_journey',
    projectId: '0123456789abcdef',
    journeyId: 'overview',
    target: 'all',
    resume: true,
    headed: false,
  });
  assert.throws(() => parseExecutionTask({action: 'shell', command: 'rm -rf project'}));
});

test('local agent authenticates requests and does not disclose project paths', async () => {
  const root = await mkdtemp(join(tmpdir(), 'demo-studio-agent-'));
  const registryPath = join(root, 'registry.json');
  const projectRoot = await initProject(join(root, 'project'), {name: 'Private project'});
  await new ProjectRegistry(registryPath).add(projectRoot);
  const agent = await startAgent({port: 0, registryPath, token: 'test-agent-secret', origin: 'https://studio.example'});
  try {
    assert.equal((await fetch(`${agent.url}/health`)).status, 200);
    assert.equal((await fetch(`${agent.url}/v1/projects`)).status, 401);

    const projectsResponse = await fetch(`${agent.url}/v1/projects`, {
      headers: {authorization: 'Bearer test-agent-secret', origin: 'https://studio.example'},
    });
    assert.equal(projectsResponse.status, 200);
    assert.equal(projectsResponse.headers.get('access-control-allow-origin'), 'https://studio.example');
    const payload = await projectsResponse.json() as {projects: Array<Record<string, unknown>>};
    assert.equal(payload.projects[0]?.name, 'Private project');
    assert.equal('path' in (payload.projects[0] ?? {}), false);

    const unsafe = await fetch(`${agent.url}/v1/tasks`, {
      method: 'POST',
      headers: {authorization: 'Bearer test-agent-secret', 'content-type': 'application/json'},
      body: JSON.stringify({action: 'shell', command: 'echo unsafe'}),
    });
    assert.equal(unsafe.status, 400);
  } finally {
    await close(agent.server);
  }
});

test('agent requires an explicit token when exposed outside loopback', async () => {
  await assert.rejects(startAgent({host: '0.0.0.0', port: 0}), /fixed --token/);
});
