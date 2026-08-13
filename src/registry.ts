import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {homedir} from 'node:os';
import {basename, dirname, join, resolve} from 'node:path';
import {mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import {loadProject} from './project.js';

export type RegisteredProject = {
  id: string;
  path: string;
  name: string;
  addedAt: string;
  lastOpenedAt: string;
};

type RegistryFile = {version: 1; projects: RegisteredProject[]};

export function defaultRegistryPath() {
  return process.env.DEMO_STUDIO_REGISTRY
    ? resolve(process.env.DEMO_STUDIO_REGISTRY)
    : join(homedir(), '.demo-studio', 'projects.json');
}

function projectId(path: string) {
  return createHash('sha256').update(path).digest('hex').slice(0, 16);
}

export class ProjectRegistry {
  constructor(readonly path = defaultRegistryPath()) {}

  async read(): Promise<RegistryFile> {
    if (!existsSync(this.path)) return {version: 1, projects: []};
    const parsed = JSON.parse(await readFile(this.path, 'utf8')) as RegistryFile;
    return {version: 1, projects: parsed.projects ?? []};
  }

  private async write(registry: RegistryFile) {
    await mkdir(dirname(this.path), {recursive: true});
    const temporary = `${this.path}.${process.pid}.tmp`;
    await writeFile(temporary, `${JSON.stringify(registry, null, 2)}\n`);
    await rename(temporary, this.path);
  }

  async add(projectPath: string) {
    const candidate = resolve(projectPath.trim());
    const project = await loadProject(basename(candidate) === 'demo.config.yaml' ? dirname(candidate) : candidate);
    const registry = await this.read();
    const now = new Date().toISOString();
    const id = projectId(project.root);
    const previous = registry.projects.find((item) => item.id === id);
    const entry: RegisteredProject = {
      id,
      path: project.root,
      name: project.config.project.name,
      addedAt: previous?.addedAt ?? now,
      lastOpenedAt: now,
    };
    registry.projects = [entry, ...registry.projects.filter((item) => item.id !== id)];
    await this.write(registry);
    return entry;
  }

  async remove(id: string) {
    const registry = await this.read();
    const before = registry.projects.length;
    registry.projects = registry.projects.filter((item) => item.id !== id);
    await this.write(registry);
    return registry.projects.length !== before;
  }

  async get(id: string) {
    return (await this.read()).projects.find((item) => item.id === id);
  }
}
