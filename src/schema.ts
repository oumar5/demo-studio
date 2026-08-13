import {z} from 'zod';

const identifier = z.string().regex(/^[a-z0-9][a-z0-9-]*$/);

export const selectorSchema = z.strictObject({
  role: z.string().optional(),
  name: z.string().optional(),
  exact: z.boolean().default(false),
  label: z.string().optional(),
  text: z.string().optional(),
  testId: z.string().optional(),
  css: z.string().optional(),
}).refine(
  (value) => [value.role, value.label, value.text, value.testId, value.css].filter(Boolean).length === 1,
  {message: 'A selector must use exactly one strategy.'},
).refine((value) => !value.name || Boolean(value.role), {
  message: 'An accessible name can only be used with a role selector.',
});

const visualSchema = z.strictObject({
  caption: z.string().optional(),
  focus: z.boolean().default(false),
  holdMs: z.number().int().min(0).max(60_000).default(900),
});

export const stepSchema = z.discriminatedUnion('action', [
  visualSchema.extend({action: z.literal('navigate'), surface: identifier, path: z.string()}),
  visualSchema.extend({action: z.literal('click'), selector: selectorSchema}),
  visualSchema.extend({
    action: z.literal('clickAt'),
    x: z.number().min(0).max(20_000),
    y: z.number().min(0).max(20_000),
  }),
  visualSchema.extend({
    action: z.literal('fill'),
    selector: selectorSchema,
    value: z.string().optional(),
    valueFromEnv: z.string().optional(),
  }).refine((value) => Boolean(value.value) !== Boolean(value.valueFromEnv), {
    message: 'fill requires exactly one of value or valueFromEnv.',
  }),
  visualSchema.extend({
    action: z.literal('upload'),
    selector: selectorSchema,
    path: z.string().optional(),
    pathFromEnv: z.string().optional(),
  }).refine((value) => Boolean(value.path) !== Boolean(value.pathFromEnv), {
    message: 'upload requires exactly one of path or pathFromEnv.',
  }),
  visualSchema.extend({action: z.literal('totp'), selector: selectorSchema, secretFromEnv: z.string()}),
  visualSchema.extend({action: z.literal('select'), selector: selectorSchema, option: z.string()}),
  visualSchema.extend({action: z.literal('press'), selector: selectorSchema, key: z.string()}),
  visualSchema.extend({
    action: z.literal('waitFor'),
    selector: selectorSchema,
    timeoutMs: z.number().int().positive().max(120_000).default(15_000),
  }),
  visualSchema.extend({action: z.literal('pause'), durationMs: z.number().int().min(100).max(120_000)}),
  visualSchema.extend({action: z.literal('network'), online: z.boolean()}),
  visualSchema.extend({action: z.literal('screenshot'), name: identifier}),
]);

export const projectConfigSchema = z.strictObject({
  version: z.literal(1),
  project: z.strictObject({
    name: z.string().min(1),
    language: z.string().min(2).default('en'),
    fps: z.number().int().min(1).max(120).default(30),
  }),
  surfaces: z.record(identifier, z.strictObject({baseUrl: z.string().url()})).refine(
    (surfaces) => Object.keys(surfaces).length > 0,
    {message: 'At least one surface is required.'},
  ),
  paths: z.strictObject({
    journeys: z.string().default('journeys'),
    public: z.string().default('public'),
    runs: z.string().default('public/runs'),
    output: z.string().default('output'),
  }).default({
    journeys: 'journeys',
    public: 'public',
    runs: 'public/runs',
    output: 'output',
  }),
  pipeline: z.strictObject({
    narration: z.strictObject({
      provider: z.enum(['none', 'chatterbox', 'openvoice']).default('none'),
    }).default({provider: 'none'}),
    avatar: z.strictObject({
      provider: z.enum(['none', 'rhubarb']).default('none'),
    }).default({provider: 'none'}),
  }).default({narration: {provider: 'none'}, avatar: {provider: 'none'}}),
  theme: z.strictObject({
    background: z.string().default('#102a43'),
    accent: z.string().default('#2f80ed'),
    text: z.string().default('#ffffff'),
    overlay: z.string().default('rgba(8, 25, 40, 0.88)'),
    logoText: z.string().default('Demo Studio'),
  }).default({
    background: '#102a43',
    accent: '#2f80ed',
    text: '#ffffff',
    overlay: 'rgba(8, 25, 40, 0.88)',
    logoText: 'Demo Studio',
  }),
});

export const journeySchema = z.strictObject({
  version: z.literal(1),
  id: identifier,
  title: z.string().min(3),
  description: z.string().min(10),
  kind: z.enum(['overview', 'commercial', 'tutorial', 'proof']).default('tutorial'),
  status: z.enum(['ready', 'draft', 'planned']),
  language: z.string().min(2).default('en'),
  audience: z.string().min(1),
  persona: z.strictObject({
    key: identifier,
    displayName: z.string().min(1),
    email: z.string().email().optional(),
  }).optional(),
  presenter: z.strictObject({
    name: z.string(),
    initials: z.string().min(1).max(4),
    asset: z.string().optional(),
    mouthAssets: z.strictObject({
      small: z.string(),
      round: z.string(),
      wide: z.string(),
    }).optional(),
    placement: z.enum(['bottom-left', 'bottom-right']).default('bottom-right'),
    visibility: z.enum(['always', 'narration', 'never']).default('always'),
  }).optional(),
  soundtrack: z.strictObject({
    asset: z.string(),
    gainDb: z.number().max(0).default(-25),
    duckingDb: z.number().max(0).default(-8),
    fadeInMs: z.number().int().min(0).max(30_000).default(1200),
    fadeOutMs: z.number().int().min(0).max(30_000).default(1800),
    loop: z.boolean().default(true),
    license: z.string().min(3),
  }).optional(),
  viewport: z.strictObject({
    width: z.number().int().min(320).max(7680),
    height: z.number().int().min(320).max(4320),
  }).default({width: 1920, height: 1080}),
  setup: z.array(stepSchema).default([]),
  chapters: z.array(z.strictObject({
    id: identifier,
    title: z.string().min(1),
    narration: z.string().min(1),
    steps: z.array(stepSchema).min(1),
  })).min(1),
});

export type ProjectConfig = z.infer<typeof projectConfigSchema>;
export type Journey = z.infer<typeof journeySchema>;
export type JourneyStep = Journey['chapters'][number]['steps'][number];

export type TimelineEvent = {
  type: 'chapter' | 'action';
  chapterId: string;
  chapterTitle: string;
  action?: JourneyStep['action'];
  atMs: number;
  endMs?: number;
  caption?: string;
  focus?: boolean;
  snapshot?: string;
  pointer?: {x: number; y: number};
  box?: {x: number; y: number; width: number; height: number};
};

export type CaptureManifest = {
  journeyId: string;
  title: string;
  language: string;
  width: number;
  height: number;
  fps: number;
  durationMs: number;
  video?: string;
  presenter?: Journey['presenter'];
  soundtrack?: Journey['soundtrack'];
  theme: ProjectConfig['theme'];
  events: TimelineEvent[];
};
