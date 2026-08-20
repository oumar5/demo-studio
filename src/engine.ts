import {JobManager, type TaskResolver} from './jobs.js';
import {loadJourneys} from './journeys.js';
import {loadProject} from './project.js';
import {ProjectRegistry} from './registry.js';

export function projectTaskResolver(registry: ProjectRegistry): TaskResolver {
  return async (task) => {
    const entry = await registry.get(task.projectId);
    if (!entry) throw new Error(`Unknown project: ${task.projectId}`);
    const project = await loadProject(entry.path);
    const journey = (await loadJourneys(project)).find((item) => item.id === task.journeyId);
    if (!journey) throw new Error(`Unknown journey: ${task.journeyId}`);
    if (journey.status !== 'ready') throw new Error(`Journey ${task.journeyId} must be ready before execution.`);
    return {project, journey};
  };
}

export function createProjectJobManager(registry: ProjectRegistry) {
  return new JobManager(projectTaskResolver(registry));
}
