import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {mkdir, readFile, readdir, rename, stat, writeFile} from 'node:fs/promises';
import {basename, isAbsolute, join, resolve} from 'node:path';
import {parse, stringify} from 'yaml';
import type {ProjectContext} from './project.js';
import {projectConfigSchema, journeySchema, type Journey, type ProjectConfig} from './schema.js';

export class EditConflictError extends Error {
  constructor() {
    super('Ce fichier a été modifié sur le disque. Rechargez la page avant d’enregistrer.');
  }
}

function revision(content: string) {
  return createHash('sha256').update(content).digest('hex');
}

function yaml(value: unknown) {
  return stringify(value, {lineWidth: 0});
}

async function writeDocument(file: string, value: unknown, expectedRevision: string) {
  const previous = await readFile(file, 'utf8');
  if (revision(previous) !== expectedRevision) throw new EditConflictError();
  const temporary = `${file}.${process.pid}.tmp`;
  await writeFile(`${file}.bak`, previous);
  await writeFile(temporary, yaml(value));
  await rename(temporary, file);
  return readDocument(file);
}

async function readDocument(file: string) {
  const content = await readFile(file, 'utf8');
  return {content, revision: revision(content), modifiedAt: (await stat(file)).mtime.toISOString()};
}

export async function readProjectConfig(project: ProjectContext) {
  const document = await readDocument(project.configFile);
  return {config: projectConfigSchema.parse(parse(document.content)), revision: document.revision, modifiedAt: document.modifiedAt};
}

function validateJourneySurfaces(journey: Journey, surfaces: Record<string, unknown>) {
  const known = new Set(Object.keys(surfaces));
  const steps = [...journey.setup, ...journey.chapters.flatMap((chapter) => chapter.steps)];
  for (const step of steps) {
    if (step.action === 'navigate' && !known.has(step.surface)) throw new Error(`Le scénario ${journey.id} utilise la surface inconnue « ${step.surface} ».`);
  }
}

export async function saveProjectConfig(project: ProjectContext, input: unknown, expectedRevision: string) {
  const config = projectConfigSchema.parse(input);
  for (const file of await journeyFiles(project)) {
    const journey = journeySchema.parse(parse(await readFile(join(project.journeysDir, file), 'utf8')));
    validateJourneySurfaces(journey, config.surfaces);
  }
  const document = await writeDocument(project.configFile, config, expectedRevision);
  for (const path of [config.paths.journeys, config.paths.public, config.paths.runs, config.paths.output]) {
    await mkdir(isAbsolute(path) ? path : resolve(project.root, path), {recursive: true});
  }
  return {config, revision: document.revision, modifiedAt: document.modifiedAt};
}

async function journeyFiles(project: ProjectContext) {
  return (await readdir(project.journeysDir)).filter((file) => /\.ya?ml$/i.test(file)).sort();
}

async function journeyFile(project: ProjectContext, id: string) {
  for (const file of await journeyFiles(project)) {
    const candidate = join(project.journeysDir, file);
    const value = journeySchema.parse(parse(await readFile(candidate, 'utf8')));
    if (value.id === id) return candidate;
  }
  throw new Error(`Scénario inconnu : ${id}`);
}

export async function readJourneyDocument(project: ProjectContext, id: string) {
  const file = await journeyFile(project, id);
  const document = await readDocument(file);
  return {
    journey: journeySchema.parse(parse(document.content)),
    file: basename(file),
    revision: document.revision,
    modifiedAt: document.modifiedAt,
  };
}

export async function saveJourneyDocument(project: ProjectContext, id: string, input: unknown, expectedRevision: string) {
  const journey = journeySchema.parse(input);
  if (journey.id !== id) throw new Error('L’identifiant d’un scénario existant ne peut pas être modifié. Dupliquez-le pour créer un nouvel identifiant.');
  validateJourneySurfaces(journey, project.config.surfaces);
  const file = await journeyFile(project, id);
  const document = await writeDocument(file, journey, expectedRevision);
  return {journey, file: basename(file), revision: document.revision, modifiedAt: document.modifiedAt};
}

export async function createJourneyDocument(project: ProjectContext, input: unknown) {
  const journey = journeySchema.parse(input);
  validateJourneySurfaces(journey, project.config.surfaces);
  const existing = await Promise.all((await journeyFiles(project)).map(async (file) => (
    journeySchema.parse(parse(await readFile(join(project.journeysDir, file), 'utf8'))).id
  )));
  if (existing.includes(journey.id)) throw new Error(`Le scénario ${journey.id} existe déjà.`);
  const file = join(project.journeysDir, `${journey.id}.yaml`);
  if (existsSync(file)) throw new Error(`Le fichier ${basename(file)} existe déjà.`);
  await writeFile(file, yaml(journey));
  return readJourneyDocument(project, journey.id);
}

export function newJourney(input: {id: string; title: string; language: string; surface: string}): Journey {
  return journeySchema.parse({
    version: 1,
    id: input.id,
    title: input.title,
    description: 'Décrivez clairement l’objectif de cette démonstration.',
    kind: 'tutorial',
    status: 'draft',
    language: input.language,
    audience: 'Utilisateurs',
    chapters: [{
      id: 'introduction',
      title: 'Introduction',
      narration: 'Présentez ici cette étape du parcours.',
      steps: [{action: 'navigate', surface: input.surface, path: '/', caption: 'Accueil du produit', holdMs: 2500}],
    }],
  });
}

export async function duplicateJourneyDocument(project: ProjectContext, sourceId: string, id: string, title: string) {
  const source = (await readJourneyDocument(project, sourceId)).journey;
  return createJourneyDocument(project, {...source, id, title, status: 'draft'});
}

export type EditableProjectConfig = ProjectConfig;
