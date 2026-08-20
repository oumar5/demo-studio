import * as z from 'zod/v4';

export const jobTargetSchema = z.enum(['all', 'capture', 'narration', 'avatar', 'render']);

export const executionTaskSchema = z.object({
  version: z.literal(1),
  action: z.literal('run_journey'),
  projectId: z.string().regex(/^[a-f0-9]{16}$/),
  journeyId: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  target: jobTargetSchema.default('all'),
  resume: z.boolean().default(true),
  headed: z.boolean().default(false),
});

export type JobTarget = z.infer<typeof jobTargetSchema>;
export type ExecutionTask = z.infer<typeof executionTaskSchema>;

export function parseExecutionTask(input: unknown): ExecutionTask {
  return executionTaskSchema.parse(input);
}
