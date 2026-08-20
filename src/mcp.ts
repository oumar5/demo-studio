import {existsSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import * as z from 'zod/v4';
import {importProjectAsset} from './assets.js';
import {
  createJourneyDocument,
  newJourney,
  readJourneyDocument,
  readProjectConfig,
  saveJourneyDocument,
  saveProjectConfig,
} from './editor.js';
import type {JobTarget} from './tasks.js';
import {createProjectJobManager} from './engine.js';
import {loadJourneys} from './journeys.js';
import {initProject, loadProject, type ProjectContext} from './project.js';
import {ProjectRegistry} from './registry.js';
import {effectiveRunStatus, readRunState, resetRun} from './state.js';
import {systemSnapshot} from './system.js';

type JsonObject = Record<string, unknown>;

function result(value: JsonObject) {
  return {
    content: [{type: 'text' as const, text: JSON.stringify(value, null, 2)}],
    structuredContent: value,
  };
}

function failure(error: unknown) {
  return {
    isError: true,
    content: [{type: 'text' as const, text: error instanceof Error ? error.message : String(error)}],
  };
}

function safe<T extends JsonObject>(handler: () => Promise<T>) {
  return async () => {
    try {
      return result(await handler());
    } catch (error) {
      return failure(error);
    }
  };
}

export type McpOptions = {registryPath?: string};

export function createDemoStudioMcp(options: McpOptions = {}) {
  const registry = new ProjectRegistry(options.registryPath);
  const jobs = createProjectJobManager(registry);
  const server = new McpServer({name: 'demo-studio', version: '0.2.0'});

  async function project(projectId: string): Promise<ProjectContext> {
    const entry = await registry.get(projectId);
    if (!entry) throw new Error(`Projet inconnu : ${projectId}`);
    return loadProject(entry.path);
  }

  async function journey(projectId: string, journeyId: string) {
    const context = await project(projectId);
    const value = (await loadJourneys(context)).find((item) => item.id === journeyId);
    if (!value) throw new Error(`Scénario inconnu : ${journeyId}`);
    return {context, value};
  }

  async function assertIdle(projectId: string, journeyId?: string) {
    const active = jobs.list().find((job) => job.projectId === projectId
      && (!journeyId || job.journeyId === journeyId)
      && ['queued', 'running'].includes(job.status));
    if (active) throw new Error(`Une exécution est active : ${active.id}`);
    if (journeyId) {
      const state = await readRunState(await project(projectId), journeyId);
      if (effectiveRunStatus(state) === 'running') throw new Error('Ce scénario est exécuté par un autre processus Demo Studio.');
    }
  }

  server.registerTool('list_projects', {
    description: 'Liste les projets Demo Studio enregistrés. Ne lit aucun secret.',
    inputSchema: {},
  }, safe(async () => ({projects: (await registry.read()).projects})));

  server.registerTool('create_project', {
    description: 'Crée un projet Demo Studio complet dans un nouveau sous-dossier du dossier parent, puis l’enregistre.',
    inputSchema: {
      parentPath: z.string().min(1),
      name: z.string().min(1),
      language: z.string().min(2).default('fr'),
      baseUrl: z.string().url().default('http://127.0.0.1:3000'),
    },
  }, async ({parentPath, name, language, baseUrl}) => {
    try {
      const projectName = name.trim();
      const slug = projectName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
        .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'demo-project';
      const root = await initProject(join(resolve(parentPath.trim()), slug), {
        name: projectName,
        language,
        baseUrl,
      });
      return result({project: await registry.add(root)});
    } catch (error) { return failure(error); }
  });

  server.registerTool('import_project', {
    description: 'Enregistre un projet Demo Studio existant à partir de son dossier ou de demo.config.yaml, sans copier ni supprimer de fichiers.',
    inputSchema: {path: z.string().min(1)},
  }, async ({path}) => {
    try { return result({project: await registry.add(path)}); } catch (error) { return failure(error); }
  });

  server.registerTool('unregister_project', {
    description: 'Retire un projet du registre Demo Studio sans supprimer ni modifier son dossier.',
    inputSchema: {projectId: z.string().length(16)},
  }, async ({projectId}) => result({removed: await registry.remove(projectId)}));

  server.registerTool('get_project_config', {
    description: 'Retourne la configuration structurée et sa révision, sans les variables du fichier .env.',
    inputSchema: {projectId: z.string().length(16)},
  }, async ({projectId}) => {
    try { return result(await readProjectConfig(await project(projectId))); } catch (error) { return failure(error); }
  });

  server.registerTool('update_project_config', {
    description: 'Valide et enregistre une configuration complète. La révision évite d’écraser une modification concurrente.',
    inputSchema: {projectId: z.string().length(16), revision: z.string().min(1), config: z.record(z.string(), z.unknown())},
  }, async ({projectId, revision, config}) => {
    try {
      await assertIdle(projectId);
      return result(await saveProjectConfig(await project(projectId), config, revision));
    } catch (error) { return failure(error); }
  });

  server.registerTool('list_scenarios', {
    description: 'Liste les scénarios, leur structure, leur statut durable et la présence d’une vidéo finale.',
    inputSchema: {projectId: z.string().length(16)},
  }, async ({projectId}) => {
    try {
      const context = await project(projectId);
      const scenarios = await Promise.all((await loadJourneys(context)).map(async (item) => {
        const state = await readRunState(context, item.id);
        return {
          id: item.id, title: item.title, description: item.description, status: item.status,
          chapters: item.chapters.length, steps: item.chapters.reduce((sum, chapter) => sum + chapter.steps.length, 0),
          run: state ? {...state, status: effectiveRunStatus(state)} : null,
          output: existsSync(join(context.outputDir, `${item.id}-${item.language}.mp4`)),
        };
      }));
      return result({scenarios});
    } catch (error) { return failure(error); }
  });

  server.registerTool('get_scenario', {
    description: 'Retourne la structure complète d’un scénario et sa révision YAML.',
    inputSchema: {projectId: z.string().length(16), journeyId: z.string().min(1)},
  }, async ({projectId, journeyId}) => {
    try { return result(await readJourneyDocument(await project(projectId), journeyId)); } catch (error) { return failure(error); }
  });

  server.registerTool('create_scenario', {
    description: 'Crée un scénario brouillon minimal, validé, avec un premier chapitre.',
    inputSchema: {
      projectId: z.string().length(16), id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
      title: z.string().min(3), language: z.string().min(2).optional(), surface: z.string().optional(),
    },
  }, async ({projectId, id, title, language, surface}) => {
    try {
      await assertIdle(projectId);
      const context = await project(projectId);
      const selectedSurface = surface ?? Object.keys(context.config.surfaces)[0];
      if (!selectedSurface) throw new Error('Le projet ne contient aucune surface.');
      return result(await createJourneyDocument(context, newJourney({id, title, language: language ?? context.config.project.language, surface: selectedSurface})));
    } catch (error) { return failure(error); }
  });

  server.registerTool('update_scenario', {
    description: 'Valide et enregistre la structure complète d’un scénario. La révision protège les modifications concurrentes.',
    inputSchema: {
      projectId: z.string().length(16), journeyId: z.string().min(1), revision: z.string().min(1),
      scenario: z.record(z.string(), z.unknown()),
    },
  }, async ({projectId, journeyId, revision, scenario}) => {
    try {
      await assertIdle(projectId, journeyId);
      return result(await saveJourneyDocument(await project(projectId), journeyId, scenario, revision));
    } catch (error) { return failure(error); }
  });

  server.registerTool('import_asset', {
    description: 'Copie une image de présentateur ou une musique locale dans le dossier public d’un projet, sans écraser un fichier existant.',
    inputSchema: {projectId: z.string().length(16), sourcePath: z.string().min(1), kind: z.enum(['music', 'presenter'])},
  }, async ({projectId, sourcePath, kind}) => {
    try { return result({asset: await importProjectAsset(await project(projectId), sourcePath, kind)}); } catch (error) { return failure(error); }
  });

  server.registerTool('system_diagnostics', {
    description: 'Vérifie Node.js, navigateurs, FFmpeg, Chatterbox, OpenVoice et Rhubarb pour un projet.',
    inputSchema: {projectId: z.string().length(16)},
  }, async ({projectId}) => {
    try { await project(projectId); return result({system: await systemSnapshot()}); } catch (error) { return failure(error); }
  });

  server.registerTool('run_scenario', {
    description: 'Ajoute une exécution asynchrone à la file et retourne immédiatement son identifiant. Utilisez get_job pour suivre la progression.',
    inputSchema: {
      projectId: z.string().length(16), journeyId: z.string().min(1),
      target: z.enum(['all', 'capture', 'narration', 'avatar', 'render']).default('all'),
      resume: z.boolean().default(true), headed: z.boolean().default(false),
    },
  }, async ({projectId, journeyId, target, resume, headed}) => {
    try {
      const {value} = await journey(projectId, journeyId);
      if (value.status !== 'ready') throw new Error('Le scénario doit être au statut ready avant son exécution.');
      return result({job: jobs.enqueue({version: 1, action: 'run_journey', projectId, journeyId, target: target as JobTarget, resume, headed})});
    } catch (error) { return failure(error); }
  });

  server.registerTool('list_jobs', {
    description: 'Liste les tâches créées par ce processus MCP.',
    inputSchema: {projectId: z.string().length(16).optional()},
  }, async ({projectId}) => result({jobs: jobs.list().filter((job) => !projectId || job.projectId === projectId)}));

  server.registerTool('get_job', {
    description: 'Retourne la progression, le bloc courant, les journaux et l’erreur éventuelle d’une tâche MCP.',
    inputSchema: {jobId: z.string().uuid()},
  }, async ({jobId}) => {
    const job = jobs.get(jobId);
    return job ? result({job}) : failure(new Error(`Tâche inconnue : ${jobId}`));
  });

  server.registerTool('stop_job', {
    description: 'Arrête une tâche en file ou en cours. Le checkpoint durable permet une reprise ultérieure.',
    inputSchema: {jobId: z.string().uuid()},
  }, async ({jobId}) => result({cancelled: await jobs.cancel(jobId)}));

  server.registerTool('get_run_status', {
    description: 'Retourne le checkpoint durable d’un scénario, y compris après redémarrage du serveur MCP.',
    inputSchema: {projectId: z.string().length(16), journeyId: z.string().min(1)},
  }, async ({projectId, journeyId}) => {
    try {
      const state = await readRunState(await project(projectId), journeyId);
      return result({run: state ? {...state, status: effectiveRunStatus(state)} : null});
    } catch (error) { return failure(error); }
  });

  server.registerTool('reset_scenario', {
    description: 'Supprime les checkpoints, captures et la vidéo finale, mais conserve le YAML. confirmJourneyId doit correspondre exactement au scénario.',
    inputSchema: {projectId: z.string().length(16), journeyId: z.string().min(1), confirmJourneyId: z.string().min(1)},
  }, async ({projectId, journeyId, confirmJourneyId}) => {
    try {
      if (confirmJourneyId !== journeyId) throw new Error('Confirmation incorrecte : aucun fichier supprimé.');
      await assertIdle(projectId, journeyId);
      const {context, value} = await journey(projectId, journeyId);
      await resetRun(context, journeyId, value.language);
      return result({reset: true, journeyId});
    } catch (error) { return failure(error); }
  });

  return {server, registry, jobs};
}

export async function startMcp(options: McpOptions = {}) {
  process.env.DEMO_STUDIO_MCP_STDIO = 'yes';
  const instance = createDemoStudioMcp(options);
  await instance.server.connect(new StdioServerTransport());
  return instance;
}
