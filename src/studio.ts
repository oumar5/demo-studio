import {createReadStream, existsSync} from 'node:fs';
import {stat} from 'node:fs/promises';
import {createServer, type IncomingMessage, type ServerResponse} from 'node:http';
import {dirname, extname, isAbsolute, join, normalize, relative, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import type {JobTarget} from './tasks.js';
import {createProjectJobManager} from './engine.js';
import {outdatedPhases} from './fingerprint.js';
import {importProjectAsset, listProjectAssets, resolveProjectAsset} from './assets.js';
import {chooseDirectory, chooseFile} from './directory-picker.js';
import {loadJourneys} from './journeys.js';
import {initProject, loadProject} from './project.js';
import {ProjectRegistry} from './registry.js';
import {RecorderManager} from './recorder.js';
import {effectiveRunStatus, readRunState, resetRun} from './state.js';
import {systemSnapshot, SystemTaskManager, type SystemTask} from './system.js';
import {
  createJourneyDocument,
  duplicateJourneyDocument,
  newJourney,
  readJourneyDocument,
  readProjectConfig,
  saveJourneyDocument,
  saveProjectConfig,
} from './editor.js';

const mimeTypes: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.aac': 'audio/aac',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',
  '.webp': 'image/webp',
};

function packageRoot() {
  return dirname(dirname(fileURLToPath(import.meta.url)));
}

function json(response: ServerResponse, status: number, value: unknown) {
  response.writeHead(status, {'content-type': 'application/json; charset=utf-8'});
  response.end(`${JSON.stringify(value)}\n`);
}

async function body(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.from(chunk);
    size += buffer.length;
    if (size > 1_000_000) throw new Error('Request body is too large.');
    chunks.push(buffer);
  }
  if (chunks.length === 0) return {} as Record<string, unknown>;
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
}

async function projectSummary(entry: Awaited<ReturnType<ProjectRegistry['get']>>) {
  if (!entry) return undefined;
  try {
    const project = await loadProject(entry.path);
    const journeys = await loadJourneys(project);
    return {
      ...entry,
      available: true,
      language: project.config.project.language,
      surfaces: Object.keys(project.config.surfaces).length,
      journeys: await Promise.all(journeys.map(async (journey) => {
        const run = await readRunState(project, journey.id);
        const output = existsSync(join(project.outputDir, `${journey.id}-${journey.language}.mp4`));
        const outdated = outdatedPhases(project, journey, run, output);
        return {
          id: journey.id,
          title: journey.title,
          description: journey.description,
          kind: journey.kind,
          status: journey.status,
          language: journey.language,
          audience: journey.audience,
          chapters: journey.chapters.map((chapter) => ({
            id: chapter.id,
            title: chapter.title,
            steps: chapter.steps.length,
          })),
          run: run ? {
            ...run,
            status: outdated.length ? 'outdated' : effectiveRunStatus(run),
            outdatedPhases: outdated,
          } : undefined,
          output,
        };
      })),
    };
  } catch (error) {
    return {...entry, available: false, error: error instanceof Error ? error.message : String(error), journeys: []};
  }
}

async function staticFile(pathname: string, response: ServerResponse) {
  const root = join(packageRoot(), 'studio');
  const requested = pathname === '/' ? 'index.html' : pathname.slice(1);
  const target = normalize(join(root, requested));
  const fromRoot = relative(root, target);
  if (fromRoot.startsWith('..') || isAbsolute(fromRoot) || !existsSync(target) || !(await stat(target)).isFile()) {
    json(response, 404, {error: 'Not found'});
    return;
  }
  response.writeHead(200, {
    'content-type': mimeTypes[extname(target)] ?? 'application/octet-stream',
    'cache-control': 'no-store',
  });
  createReadStream(target).pipe(response);
}

export type StudioOptions = {
  host?: string;
  port?: number;
  registryPath?: string;
};

export async function startStudio(options: StudioOptions = {}) {
  const host = options.host ?? '127.0.0.1';
  const port = options.port ?? 4173;
  const registry = new ProjectRegistry(options.registryPath);
  const jobs = createProjectJobManager(registry);
  const recorders = new RecorderManager();
  const systemTasks = new SystemTaskManager();

  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? '/', `http://${host}:${port}`);
      const pathname = decodeURIComponent(url.pathname);

      if (request.method === 'GET' && pathname === '/api/projects') {
        const entries = (await registry.read()).projects;
        json(response, 200, {projects: await Promise.all(entries.map(projectSummary))});
        return;
      }
      if (request.method === 'GET' && pathname === '/api/recordings') {
        json(response, 200, {recordings: recorders.list()});
        return;
      }
      if (request.method === 'POST' && pathname === '/api/system/select-directory') {
        const input = await body(request);
        const title = typeof input.title === 'string' ? input.title.slice(0, 120) : undefined;
        const selectedPath = await chooseDirectory(title);
        json(response, 200, selectedPath ? {path: selectedPath} : {cancelled: true});
        return;
      }
      const assetImportMatch = pathname.match(/^\/api\/projects\/([a-f0-9]{16})\/assets\/import$/);
      if (request.method === 'POST' && assetImportMatch) {
        const entry = await registry.get(assetImportMatch[1]!);
        if (!entry) return json(response, 404, {error: 'Unknown project'});
        const project = await loadProject(entry.path);
        const input = await body(request);
        const kind = input.kind === 'music' ? 'music' : input.kind === 'presenter' ? 'presenters' : undefined;
        if (!kind) throw new Error('Unknown asset type.');
        const source = await chooseFile(kind === 'music' ? 'Choisir une musique de fond' : 'Choisir une image de présentateur');
        if (!source) return json(response, 200, {cancelled: true});
        json(response, 201, {asset: await importProjectAsset(project, source, kind === 'music' ? 'music' : 'presenter')});
        return;
      }
      const assetsMatch = pathname.match(/^\/api\/projects\/([a-f0-9]{16})\/assets$/);
      if (request.method === 'GET' && assetsMatch) {
        const entry = await registry.get(assetsMatch[1]!);
        if (!entry) return json(response, 404, {error: 'Unknown project'});
        const project = await loadProject(entry.path);
        json(response, 200, {assets: await listProjectAssets(project)});
        return;
      }
      const assetFileMatch = pathname.match(/^\/api\/projects\/([a-f0-9]{16})\/assets\/file$/);
      if (request.method === 'GET' && assetFileMatch) {
        const entry = await registry.get(assetFileMatch[1]!);
        if (!entry) return json(response, 404, {error: 'Unknown project'});
        const project = await loadProject(entry.path);
        const path = url.searchParams.get('path');
        if (!path) throw new Error('Un chemin de média est requis.');
        const target = resolveProjectAsset(project, path);
        if (!existsSync(target) || !(await stat(target)).isFile()) {
          return json(response, 404, {error: 'Média introuvable'});
        }
        const file = await stat(target);
        response.writeHead(200, {
          'content-type': mimeTypes[extname(target).toLowerCase()] ?? 'application/octet-stream',
          'content-length': String(file.size),
          'cache-control': 'no-store',
        });
        createReadStream(target).pipe(response);
        return;
      }
      if (request.method === 'GET' && pathname === '/api/system') {
        json(response, 200, {system: await systemSnapshot(), tasks: systemTasks.list()});
        return;
      }
      if (request.method === 'POST' && pathname === '/api/system/tasks') {
        const input = await body(request);
        const allowed = new Set<SystemTask['action']>(['install-all', 'install-chromium', 'install-remotion-browser']);
        if (typeof input.action !== 'string' || !allowed.has(input.action as SystemTask['action'])) {
          throw new Error('Unknown system action.');
        }
        json(response, 202, {task: systemTasks.start(input.action as SystemTask['action'])});
        return;
      }
      const systemTaskMatch = pathname.match(/^\/api\/system\/tasks\/([a-f0-9-]+)$/);
      if (request.method === 'DELETE' && systemTaskMatch) {
        json(response, 200, {cancelled: systemTasks.cancel(systemTaskMatch[1]!)});
        return;
      }
      if (request.method === 'POST' && pathname === '/api/projects/import') {
        const input = await body(request);
        if (typeof input.path !== 'string' || !input.path.trim()) throw new Error('A project path is required.');
        json(response, 201, {project: await registry.add(input.path)});
        return;
      }
      if (request.method === 'POST' && pathname === '/api/projects') {
        const input = await body(request);
        const name = typeof input.name === 'string' && input.name.trim() ? input.name.trim() : 'My product demos';
        const slug = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
          .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'demo-project';
        const target = typeof input.parentPath === 'string' && input.parentPath.trim()
          ? join(resolve(input.parentPath.trim()), slug)
          : typeof input.path === 'string' && input.path.trim()
            ? resolve(input.path.trim())
            : undefined;
        if (!target) throw new Error('A parent directory is required.');
        const root = await initProject(target, {
          name,
          language: typeof input.language === 'string' ? input.language : undefined,
          baseUrl: typeof input.baseUrl === 'string' ? input.baseUrl : undefined,
        });
        json(response, 201, {project: await registry.add(root)});
        return;
      }
      const projectMatch = pathname.match(/^\/api\/projects\/([a-f0-9]{16})$/);
      if (request.method === 'DELETE' && projectMatch) {
        json(response, 200, {removed: await registry.remove(projectMatch[1]!)});
        return;
      }
      const recordingCollectionMatch = pathname.match(/^\/api\/projects\/([a-f0-9]{16})\/recordings$/);
      if (request.method === 'POST' && recordingCollectionMatch) {
        const entry = await registry.get(recordingCollectionMatch[1]!);
        if (!entry) return json(response, 404, {error: 'Unknown project'});
        const project = await loadProject(entry.path);
        const input = await body(request);
        const surface = typeof input.surface === 'string' ? input.surface : Object.keys(project.config.surfaces)[0]!;
        const recording = await recorders.start({
          projectId: entry.id,
          project,
          surface,
          chapterTitle: typeof input.chapterTitle === 'string' ? input.chapterTitle : undefined,
          narration: typeof input.narration === 'string' ? input.narration : undefined,
        });
        json(response, 201, {recording});
        return;
      }
      const recordingMatch = pathname.match(/^\/api\/recordings\/([a-f0-9-]+)$/);
      if (request.method === 'PATCH' && recordingMatch) {
        const input = await body(request);
        const action = String(input.action ?? '');
        const recording = action === 'pause'
          ? recorders.pause(recordingMatch[1]!, true)
          : action === 'resume'
            ? recorders.pause(recordingMatch[1]!, false)
            : action === 'chapter'
              ? recorders.addChapter(recordingMatch[1]!, String(input.title ?? ''), String(input.narration ?? ''))
              : undefined;
        if (!recording) throw new Error('Action d’enregistrement inconnue.');
        json(response, 200, {recording});
        return;
      }
      if (request.method === 'DELETE' && recordingMatch) {
        await recorders.stop(recordingMatch[1]!, true);
        json(response, 200, {stopped: true});
        return;
      }
      const recordingFinishMatch = pathname.match(/^\/api\/recordings\/([a-f0-9-]+)\/finish$/);
      if (request.method === 'POST' && recordingFinishMatch) {
        const session = recorders.get(recordingFinishMatch[1]!);
        if (!session) return json(response, 404, {error: 'Unknown recording'});
        const entry = await registry.get(session.projectId);
        if (!entry) return json(response, 404, {error: 'Unknown project'});
        const project = await loadProject(entry.path);
        const input = await body(request);
        const journey = recorders.journey(recordingFinishMatch[1]!, {
          id: String(input.id ?? ''),
          title: String(input.title ?? ''),
          audience: typeof input.audience === 'string' ? input.audience : undefined,
          language: typeof input.language === 'string' ? input.language : project.config.project.language,
        });
        const created = await createJourneyDocument(project, journey);
        await recorders.stop(recordingFinishMatch[1]!);
        json(response, 201, created);
        return;
      }
      if (request.method === 'GET' && projectMatch) {
        const summary = await projectSummary(await registry.get(projectMatch[1]!));
        if (!summary) return json(response, 404, {error: 'Unknown project'});
        json(response, 200, {project: summary});
        return;
      }
      const configMatch = pathname.match(/^\/api\/projects\/([a-f0-9]{16})\/config$/);
      if (configMatch && (request.method === 'GET' || request.method === 'PUT')) {
        const entry = await registry.get(configMatch[1]!);
        if (!entry) return json(response, 404, {error: 'Unknown project'});
        const project = await loadProject(entry.path);
        if (request.method === 'GET') return json(response, 200, await readProjectConfig(project));
        const input = await body(request);
        if (typeof input.revision !== 'string') throw new Error('A document revision is required.');
        if (jobs.list().some((job) => job.projectId === entry.id && ['queued', 'running'].includes(job.status))) {
          throw new Error('La configuration ne peut pas être modifiée pendant une exécution.');
        }
        const saved = await saveProjectConfig(project, input.config, input.revision);
        await registry.add(project.root);
        return json(response, 200, saved);
      }
      const journeyDocumentMatch = pathname.match(/^\/api\/projects\/([a-f0-9]{16})\/journeys\/([a-z0-9-]+)$/);
      if (journeyDocumentMatch && (request.method === 'GET' || request.method === 'PUT')) {
        const entry = await registry.get(journeyDocumentMatch[1]!);
        if (!entry) return json(response, 404, {error: 'Unknown project'});
        const project = await loadProject(entry.path);
        const journeyId = journeyDocumentMatch[2]!;
        if (request.method === 'GET') return json(response, 200, await readJourneyDocument(project, journeyId));
        const input = await body(request);
        if (typeof input.revision !== 'string') throw new Error('A document revision is required.');
        if (jobs.list().some((job) => job.projectId === entry.id && job.journeyId === journeyId && ['queued', 'running'].includes(job.status))) {
          throw new Error('Ce scénario ne peut pas être modifié pendant son exécution.');
        }
        return json(response, 200, await saveJourneyDocument(project, journeyId, input.journey, input.revision));
      }
      const journeysCollectionMatch = pathname.match(/^\/api\/projects\/([a-f0-9]{16})\/journeys$/);
      if (request.method === 'POST' && journeysCollectionMatch) {
        const entry = await registry.get(journeysCollectionMatch[1]!);
        if (!entry) return json(response, 404, {error: 'Unknown project'});
        const project = await loadProject(entry.path);
        const input = await body(request);
        const created = input.sourceId
          ? await duplicateJourneyDocument(project, String(input.sourceId), String(input.id), String(input.title))
          : await createJourneyDocument(project, newJourney({
            id: String(input.id),
            title: String(input.title),
            language: typeof input.language === 'string' ? input.language : project.config.project.language,
            surface: Object.keys(project.config.surfaces)[0]!,
          }));
        return json(response, 201, created);
      }
      const resetMatch = pathname.match(/^\/api\/projects\/([a-f0-9]{16})\/journeys\/([a-z0-9-]+)\/reset$/);
      if (request.method === 'POST' && resetMatch) {
        const entry = await registry.get(resetMatch[1]!);
        if (!entry) return json(response, 404, {error: 'Unknown project'});
        const project = await loadProject(entry.path);
        const journey = (await loadJourneys(project)).find((item) => item.id === resetMatch[2]);
        if (!journey) return json(response, 404, {error: 'Unknown journey'});
        await resetRun(project, journey.id, journey.language);
        json(response, 200, {reset: true});
        return;
      }
      const runMatch = pathname.match(/^\/api\/projects\/([a-f0-9]{16})\/journeys\/([a-z0-9-]+)\/run$/);
      if (request.method === 'POST' && runMatch) {
        const input = await body(request);
        const entry = await registry.get(runMatch[1]!);
        if (!entry) return json(response, 404, {error: 'Unknown project'});
        const project = await loadProject(entry.path);
        const journey = (await loadJourneys(project)).find((item) => item.id === runMatch[2]);
        if (!journey) return json(response, 404, {error: 'Unknown journey'});
        const allowedTargets = new Set<JobTarget>(['all', 'capture', 'narration', 'avatar', 'render']);
        const target = typeof input.target === 'string' && allowedTargets.has(input.target as JobTarget)
          ? input.target as JobTarget
          : 'all';
        const job = jobs.enqueue({
          version: 1,
          action: 'run_journey',
          projectId: entry.id,
          journeyId: journey.id,
          target,
          resume: input.resume !== false,
          headed: input.headed === true,
        });
        json(response, 202, {job});
        return;
      }
      if (request.method === 'GET' && pathname === '/api/jobs') {
        json(response, 200, {jobs: jobs.list()});
        return;
      }
      const jobMatch = pathname.match(/^\/api\/jobs\/([a-f0-9-]+)$/);
      if (request.method === 'DELETE' && jobMatch) {
        json(response, 200, {cancelled: await jobs.cancel(jobMatch[1]!)});
        return;
      }
      const outputMatch = pathname.match(/^\/api\/projects\/([a-f0-9]{16})\/journeys\/([a-z0-9-]+)\/video$/);
      if (request.method === 'GET' && outputMatch) {
        const entry = await registry.get(outputMatch[1]!);
        if (!entry) return json(response, 404, {error: 'Unknown project'});
        const project = await loadProject(entry.path);
        const journey = (await loadJourneys(project)).find((item) => item.id === outputMatch[2]);
        if (!journey) return json(response, 404, {error: 'Unknown journey'});
        const target = join(project.outputDir, `${journey.id}-${journey.language}.mp4`);
        if (!existsSync(target)) return json(response, 404, {error: 'Video not generated'});
        const file = await stat(target);
        const range = request.headers.range?.match(/^bytes=(\d*)-(\d*)$/);
        if (range) {
          const start = range[1] ? Number.parseInt(range[1], 10) : 0;
          const end = range[2] ? Math.min(Number.parseInt(range[2], 10), file.size - 1) : file.size - 1;
          if (start > end || start >= file.size) {
            response.writeHead(416, {'content-range': `bytes */${file.size}`});
            response.end();
            return;
          }
          response.writeHead(206, {
            'content-type': 'video/mp4',
            'accept-ranges': 'bytes',
            'content-range': `bytes ${start}-${end}/${file.size}`,
            'content-length': String(end - start + 1),
          });
          createReadStream(target, {start, end}).pipe(response);
          return;
        }
        response.writeHead(200, {
          'content-type': 'video/mp4',
          'accept-ranges': 'bytes',
          'content-length': String(file.size),
        });
        createReadStream(target).pipe(response);
        return;
      }
      if (pathname.startsWith('/api/')) {
        json(response, 404, {error: 'Unknown API route'});
        return;
      }
      await staticFile(pathname, response);
    } catch (error) {
      json(response, 400, {error: error instanceof Error ? error.message : String(error)});
    }
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(port, host, resolveListen);
  });
  const address = server.address();
  const actualPort = address && typeof address === 'object' ? address.port : port;
  return {server, url: `http://${host}:${actualPort}`, registry, jobs, systemTasks};
}
