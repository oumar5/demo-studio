import {readdir, readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {parse} from 'yaml';
import type {ProjectContext} from './project.js';
import {journeySchema, type Journey} from './schema.js';

function validateSurfaces(project: ProjectContext, journey: Journey) {
  const known = new Set(Object.keys(project.config.surfaces));
  const steps = [...journey.setup, ...journey.chapters.flatMap((chapter) => chapter.steps)];
  for (const step of steps) {
    if (step.action === 'navigate' && !known.has(step.surface)) {
      throw new Error(`Journey ${journey.id} references unknown surface: ${step.surface}`);
    }
  }
}

export async function loadJourneys(project: ProjectContext) {
  const files = (await readdir(project.journeysDir)).filter((file) => /\.ya?ml$/i.test(file)).sort();
  const journeys: Journey[] = [];
  for (const file of files) {
    const journey = journeySchema.parse(parse(await readFile(join(project.journeysDir, file), 'utf8')));
    validateSurfaces(project, journey);
    journeys.push(journey);
  }
  const ids = new Set(journeys.map((journey) => journey.id));
  if (ids.size !== journeys.length) throw new Error('Journey identifiers must be unique.');
  return journeys;
}

export async function loadJourney(project: ProjectContext, id: string) {
  const journey = (await loadJourneys(project)).find((item) => item.id === id);
  if (!journey) throw new Error(`Unknown journey: ${id}`);
  return journey;
}
