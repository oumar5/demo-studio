import assert from 'node:assert/strict';
import {mkdtemp, stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {createDemoStudioMcp} from '../src/mcp.js';
import {initProject} from '../src/project.js';
import {ProjectRegistry} from '../src/registry.js';

type ToolResponse = {isError?: boolean; structuredContent?: Record<string, unknown>};

test('MCP exposes project and scenario workflows without leaking secrets', async () => {
  const root = await mkdtemp(join(tmpdir(), 'demo-studio-mcp-'));
  const registryPath = join(root, 'registry.json');
  const projectRoot = await initProject(join(root, 'existing'), {
    name: 'Projet MCP', language: 'fr', baseUrl: 'https://example.com',
  });
  const entry = await new ProjectRegistry(registryPath).add(projectRoot);
  const instance = createDemoStudioMcp({registryPath});
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({name: 'demo-studio-test', version: '1.0.0'});

  await instance.server.connect(serverTransport);
  await client.connect(clientTransport);
  try {
    const tools = await client.listTools();
    const names = new Set(tools.tools.map((tool) => tool.name));
    for (const expected of [
      'list_projects', 'create_project', 'import_project', 'unregister_project',
      'get_project_config', 'update_project_config', 'list_scenarios', 'get_scenario',
      'create_scenario', 'update_scenario', 'import_asset', 'system_diagnostics',
      'run_scenario', 'list_jobs', 'get_job', 'stop_job', 'get_run_status', 'reset_scenario',
    ]) assert.ok(names.has(expected), `missing MCP tool: ${expected}`);

    const projects = await client.callTool({name: 'list_projects', arguments: {}}) as ToolResponse;
    assert.equal((projects.structuredContent?.projects as Array<{id: string}>)[0]?.id, entry.id);

    const config = await client.callTool({
      name: 'get_project_config', arguments: {projectId: entry.id},
    }) as ToolResponse;
    assert.equal((config.structuredContent?.config as {project: {name: string}}).project.name, 'Projet MCP');
    assert.equal(JSON.stringify(config.structuredContent).includes('DEMO_ACCOUNT_PASSWORD'), false);

    const created = await client.callTool({
      name: 'create_scenario',
      arguments: {projectId: entry.id, id: 'mcp-flow', title: 'Parcours depuis MCP'},
    }) as ToolResponse;
    assert.equal(created.isError, undefined);
    assert.ok((await stat(join(projectRoot, 'journeys', 'mcp-flow.yaml'))).isFile());

    const scenarios = await client.callTool({
      name: 'list_scenarios', arguments: {projectId: entry.id},
    }) as ToolResponse;
    assert.ok((scenarios.structuredContent?.scenarios as Array<{id: string}>).some((item) => item.id === 'mcp-flow'));

    const refusedReset = await client.callTool({
      name: 'reset_scenario',
      arguments: {projectId: entry.id, journeyId: 'overview', confirmJourneyId: 'wrong-id'},
    }) as ToolResponse;
    assert.equal(refusedReset.isError, true);
    assert.ok((await stat(join(projectRoot, 'journeys', 'overview.yaml'))).isFile());

    const newProject = await client.callTool({
      name: 'create_project',
      arguments: {parentPath: root, name: 'Créé par MCP', language: 'fr', baseUrl: 'https://demo.example.com'},
    }) as ToolResponse;
    assert.equal(newProject.isError, undefined);
    assert.ok((await stat(join(root, 'cree-par-mcp', 'demo.config.yaml'))).isFile());
  } finally {
    await client.close();
    await instance.server.close();
  }
});
