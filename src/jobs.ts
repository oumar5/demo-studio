import {randomUUID} from 'node:crypto';
import {captureJourney} from './capture.js';
import {createNarration} from './narration.js';
import {createAvatar} from './avatar.js';
import type {ProjectContext} from './project.js';
import {renderJourney} from './render.js';
import {cancelPhase, readRunState, type RunPhase} from './state.js';
import type {Journey} from './schema.js';

export type JobTarget = 'all' | RunPhase;
export type JobStatus = 'queued' | 'running' | 'cancelled' | 'completed' | 'failed';

export type StudioJob = {
  id: string;
  projectId: string;
  journeyId: string;
  target: JobTarget;
  resume: boolean;
  headed: boolean;
  status: JobStatus;
  progress: number;
  phase?: RunPhase;
  message: string;
  logs: string[];
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  error?: string;
  chapterIndex?: number;
  totalChapters?: number;
  stepIndex?: number;
  totalSteps?: number;
};

type JobInput = {
  projectId: string;
  project: ProjectContext;
  journey: Journey;
  target?: JobTarget;
  resume?: boolean;
  headed?: boolean;
};

type QueuedJob = {job: StudioJob; input: JobInput; controller: AbortController};

export class JobManager {
  private readonly jobs = new Map<string, StudioJob>();
  private readonly queue: QueuedJob[] = [];
  private current?: QueuedJob;

  list() {
    return [...this.jobs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  get(id: string) {
    return this.jobs.get(id);
  }

  enqueue(input: JobInput) {
    const duplicate = this.list().find((job) => (
      job.projectId === input.projectId
      && job.journeyId === input.journey.id
      && (job.status === 'queued' || job.status === 'running')
    ));
    if (duplicate) throw new Error(`Journey ${input.journey.id} already has an active execution.`);
    const job: StudioJob = {
      id: randomUUID(),
      projectId: input.projectId,
      journeyId: input.journey.id,
      target: input.target ?? 'all',
      resume: input.resume ?? true,
      headed: input.headed ?? false,
      status: 'queued',
      progress: 0,
      message: 'Waiting in queue',
      logs: [],
      createdAt: new Date().toISOString(),
    };
    this.jobs.set(job.id, job);
    this.queue.push({job, input, controller: new AbortController()});
    void this.drain();
    return job;
  }

  async cancel(id: string) {
    const queuedIndex = this.queue.findIndex((item) => item.job.id === id);
    if (queuedIndex >= 0) {
      const [item] = this.queue.splice(queuedIndex, 1);
      if (!item) return false;
      item.job.status = 'cancelled';
      item.job.message = 'Cancelled before execution';
      item.job.finishedAt = new Date().toISOString();
      return true;
    }
    if (this.current?.job.id !== id) return false;
    this.current.controller.abort();
    return true;
  }

  private log(job: StudioJob, message: string) {
    job.message = message;
    job.logs.push(`[${new Date().toLocaleTimeString()}] ${message}`);
    if (job.logs.length > 100) job.logs.splice(0, job.logs.length - 100);
  }

  private async phase(item: QueuedJob, phase: RunPhase, index: number, total: number) {
    const {job, input, controller} = item;
    controller.signal.throwIfAborted();
    job.phase = phase;
    job.progress = Math.round(index / total * 100);
    this.log(job, `${phase} started`);
    if (phase === 'capture') {
      await captureJourney(input.project, input.journey, input.headed, {
        resume: input.resume,
        signal: controller.signal,
        onProgress: (capture) => {
          job.chapterIndex = capture.chapterIndex;
          job.totalChapters = capture.totalChapters;
          job.stepIndex = capture.stepIndex;
          job.totalSteps = capture.totalSteps;
          const chapterShare = capture.completedChapters / Math.max(capture.totalChapters, 1);
          const stepShare = capture.stepIndex / Math.max(capture.totalSteps, 1) / Math.max(capture.totalChapters, 1);
          job.progress = Math.round((index + chapterShare + stepShare) / total * 100);
          job.message = `Chapter ${capture.chapterIndex + 1}/${capture.totalChapters} · step ${Math.min(capture.stepIndex + 1, capture.totalSteps)}/${capture.totalSteps}`;
        },
      });
    } else if (phase === 'narration') {
      await createNarration(input.project, input.journey, input.project.config.pipeline.narration.provider, {resume: input.resume});
    } else if (phase === 'avatar') {
      await createAvatar(input.project, input.journey, input.project.config.pipeline.avatar.provider, {resume: input.resume});
    } else {
      await renderJourney(input.project, input.journey.id, {
        resume: input.resume,
        signal: controller.signal,
        onLog: (line) => {
          this.log(job, line);
          const rendered = line.match(/(?:Rendered|Encoded)\s+(\d+)\/(\d+)/i);
          if (rendered) {
            const current = Number(rendered[1]);
            const frames = Math.max(Number(rendered[2]), 1);
            job.progress = Math.round((index + current / frames) / total * 100);
          }
        },
      });
    }
    job.progress = Math.round((index + 1) / total * 100);
    this.log(job, `${phase} completed`);
  }

  private async run(item: QueuedJob) {
    const {job, input, controller} = item;
    job.status = 'running';
    job.startedAt = new Date().toISOString();
    const phases: RunPhase[] = job.target === 'all'
      ? ['capture', 'narration', 'avatar', 'render']
      : [job.target];
    try {
      for (let index = 0; index < phases.length; index += 1) {
        await this.phase(item, phases[index]!, index, phases.length);
      }
      job.status = 'completed';
      job.progress = 100;
      this.log(job, 'Execution completed');
    } catch (error) {
      if (controller.signal.aborted) {
        job.status = 'cancelled';
        this.log(job, 'Execution stopped');
        const state = await readRunState(input.project, input.journey.id);
        await cancelPhase(input.project, input.journey.id, state?.phase ?? job.phase ?? 'capture');
      } else {
        job.status = 'failed';
        job.error = error instanceof Error ? error.message : String(error);
        this.log(job, job.error);
      }
    } finally {
      job.finishedAt = new Date().toISOString();
    }
  }

  private async drain() {
    if (this.current) return;
    while (this.queue.length > 0) {
      const item = this.queue.shift();
      if (!item || item.job.status === 'cancelled') continue;
      this.current = item;
      await this.run(item);
      this.current = undefined;
    }
  }
}
