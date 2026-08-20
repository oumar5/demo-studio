import {randomUUID} from 'node:crypto';
import {mkdir, rm} from 'node:fs/promises';
import {join, relative} from 'node:path';
import {chromium, type Browser, type BrowserContext, type Page} from 'playwright';
import type {ProjectContext} from './project.js';
import {journeySchema, type Journey, type JourneyStep} from './schema.js';

type RecordedSelector = {
  role?: string;
  name?: string;
  exact?: boolean;
  label?: string;
  text?: string;
  testId?: string;
  css?: string;
};

type BrowserAction = {
  action: 'click' | 'fill' | 'select' | 'upload';
  selector: RecordedSelector;
  value?: string;
  valueFromEnv?: string;
  option?: string;
  pathFromEnv?: string;
};

type RecordingChapter = {
  id: string;
  title: string;
  narration: string;
  steps: JourneyStep[];
};

type RecordingPreview = {
  path: string;
  chapterIndex: number;
  stepIndex: number;
  createdAt: string;
};

type RecordingSession = {
  id: string;
  projectId: string;
  project: ProjectContext;
  surface: string;
  baseUrl: string;
  status: 'recording' | 'paused' | 'stopped' | 'interrupted';
  startedAt: string;
  updatedAt: string;
  chapters: RecordingChapter[];
  browser: Browser;
  context: BrowserContext;
  page: Page;
  lastInteractionAt: number;
  previews: RecordingPreview[];
  previewQueue: Promise<void>;
};

const recorderScript = `(() => {
  if (window.__demoStudioRecorderInstalled) return;
  window.__demoStudioRecorderInstalled = true;
  const clean = (value) => String(value || '').replace(/\\s+/g, ' ').trim().slice(0, 120);
  const selectorFor = (raw) => {
    const element = raw instanceof Element ? raw.closest('button,a,input,select,textarea,[role],[data-testid]') || raw : null;
    if (!element) return null;
    const testId = element.getAttribute('data-testid');
    if (testId) return {testId};
    const aria = clean(element.getAttribute('aria-label'));
    const labels = 'labels' in element && element.labels ? [...element.labels] : [];
    const label = clean(labels[0]?.innerText || aria);
    if (label && ['INPUT','SELECT','TEXTAREA'].includes(element.tagName)) return {label, exact: true};
    const role = element.getAttribute('role') || ({BUTTON: 'button', A: 'link'}[element.tagName]);
    const name = clean(aria || element.innerText || element.getAttribute('title'));
    if (role && name) return {role, name, exact: true};
    if (element.id && /^[A-Za-z][\\w:.-]*$/.test(element.id)) return {css: '#' + CSS.escape(element.id)};
    if (name) return {text: name, exact: true};
    const fieldName = element.getAttribute('name');
    if (fieldName) return {css: element.tagName.toLowerCase() + '[name="' + CSS.escape(fieldName) + '"]'};
    return null;
  };
  const send = (value) => window.__demoStudioRecord(value).catch(() => {});
  document.addEventListener('click', (event) => {
    const selector = selectorFor(event.target);
    if (selector) send({action: 'click', selector});
  }, true);
  document.addEventListener('change', (event) => {
    const element = event.target;
    const selector = selectorFor(element);
    if (!selector) return;
    if (element instanceof HTMLSelectElement) return send({action: 'select', selector, option: element.value});
    if (element instanceof HTMLInputElement && element.type === 'file') return send({action: 'upload', selector, pathFromEnv: 'DEMO_UPLOAD_FILE'});
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      const secret = element instanceof HTMLInputElement && (element.type === 'password' || /password|secret|token|otp/i.test(element.autocomplete + ' ' + element.name));
      send(secret
        ? {action: 'fill', selector, valueFromEnv: 'DEMO_SECRET_VALUE'}
        : {action: 'fill', selector, value: element.value});
    }
  }, true);
})();`;

function slugify(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'chapitre';
}

function serializable(session: RecordingSession) {
  return {
    id: session.id,
    projectId: session.projectId,
    surface: session.surface,
    baseUrl: session.baseUrl,
    status: session.status,
    startedAt: session.startedAt,
    updatedAt: session.updatedAt,
    chapters: session.chapters,
    previews: session.previews,
    actionCount: session.chapters.reduce((total, chapter) => total + chapter.steps.length, 0),
  };
}

export class RecorderManager {
  private readonly sessions = new Map<string, RecordingSession>();

  list() {
    return [...this.sessions.values()].map(serializable);
  }

  get(id: string) {
    const session = this.sessions.get(id);
    return session ? serializable(session) : undefined;
  }

  private queuePreview(session: RecordingSession) {
    const chapterIndex = session.chapters.length - 1;
    const stepIndex = session.chapters[chapterIndex]!.steps.length - 1;
    session.previewQueue = session.previewQueue.then(async () => {
      if (session.page.isClosed()) return;
      await session.page.waitForTimeout(250);
      const directory = join(session.project.publicDir, 'runs', '.recordings', session.id);
      await mkdir(directory, {recursive: true});
      const filename = `${String(session.previews.length + 1).padStart(4, '0')}.png`;
      const absolutePath = join(directory, filename);
      await session.page.screenshot({path: absolutePath, animations: 'disabled'});
      session.previews.push({
        path: relative(session.project.publicDir, absolutePath).replaceAll('\\', '/'),
        chapterIndex,
        stepIndex,
        createdAt: new Date().toISOString(),
      });
      session.updatedAt = new Date().toISOString();
    }).catch(() => {});
  }

  private recordNavigation(session: RecordingSession, url: string) {
    if (session.status !== 'recording') return;
    const current = new URL(url);
    const base = new URL(session.baseUrl);
    if (current.origin !== base.origin) return;
    if (Date.now() - session.lastInteractionAt < 1_500) return;
    const path = `${current.pathname}${current.search}${current.hash}` || '/';
    const chapter = session.chapters.at(-1)!;
    const previous = chapter.steps.at(-1);
    if (previous?.action === 'navigate' && previous.path === path) return;
    chapter.steps.push({action: 'navigate', surface: session.surface, path, holdMs: 900, focus: false});
    session.updatedAt = new Date().toISOString();
    this.queuePreview(session);
  }

  private recordAction(session: RecordingSession, action: BrowserAction) {
    if (session.status !== 'recording') return;
    session.lastInteractionAt = Date.now();
    const common = {selector: action.selector, holdMs: 900, focus: false};
    const step = action.action === 'click'
      ? {action: 'click' as const, ...common}
      : action.action === 'select'
        ? {action: 'select' as const, ...common, option: action.option ?? ''}
        : action.action === 'upload'
          ? {action: 'upload' as const, ...common, pathFromEnv: action.pathFromEnv ?? 'DEMO_UPLOAD_FILE'}
          : action.valueFromEnv
            ? {action: 'fill' as const, ...common, valueFromEnv: action.valueFromEnv}
            : {action: 'fill' as const, ...common, value: action.value ?? ''};
    session.chapters.at(-1)!.steps.push(step as JourneyStep);
    session.updatedAt = new Date().toISOString();
    this.queuePreview(session);
  }

  async start(input: {
    projectId: string;
    project: ProjectContext;
    surface: string;
    chapterTitle?: string;
    narration?: string;
  }) {
    const definition = input.project.config.surfaces[input.surface];
    if (!definition) throw new Error(`Surface inconnue : ${input.surface}`);
    const browser = await chromium.launch({headless: false});
    const context = await browser.newContext();
    const page = await context.newPage();
    const now = new Date().toISOString();
    const session: RecordingSession = {
      id: randomUUID(),
      projectId: input.projectId,
      project: input.project,
      surface: input.surface,
      baseUrl: definition.baseUrl,
      status: 'recording',
      startedAt: now,
      updatedAt: now,
      chapters: [{
        id: slugify(input.chapterTitle ?? 'Introduction'),
        title: input.chapterTitle?.trim() || 'Introduction',
        narration: input.narration?.trim() || 'Présentez ce chapitre.',
        steps: [],
      }],
      browser,
      context,
      page,
      lastInteractionAt: 0,
      previews: [],
      previewQueue: Promise.resolve(),
    };
    this.sessions.set(session.id, session);
    await context.exposeBinding('__demoStudioRecord', (_source, action: BrowserAction) => {
      this.recordAction(session, action);
    });
    await context.addInitScript(recorderScript);
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) this.recordNavigation(session, frame.url());
    });
    page.on('close', () => {
      if (session.status === 'recording' || session.status === 'paused') {
        session.status = 'interrupted';
        session.updatedAt = new Date().toISOString();
        this.sessions.delete(session.id);
        void browser.close().catch(() => {});
        void rm(join(session.project.publicDir, 'runs', '.recordings', session.id), {recursive: true, force: true});
      }
    });
    try {
      await page.goto(definition.baseUrl, {waitUntil: 'domcontentloaded'});
      this.recordNavigation(session, page.url());
      return serializable(session);
    } catch (error) {
      this.sessions.delete(session.id);
      await context.close().catch(() => {});
      await browser.close().catch(() => {});
      throw error;
    }
  }

  pause(id: string, paused: boolean) {
    const session = this.sessions.get(id);
    if (!session) throw new Error('Session d’enregistrement inconnue.');
    session.status = paused ? 'paused' : 'recording';
    session.updatedAt = new Date().toISOString();
    return serializable(session);
  }

  addChapter(id: string, title: string, narration: string) {
    const session = this.sessions.get(id);
    if (!session) throw new Error('Session d’enregistrement inconnue.');
    const base = slugify(title);
    const identifiers = new Set(session.chapters.map((chapter) => chapter.id));
    let chapterId = base;
    let suffix = 2;
    while (identifiers.has(chapterId)) chapterId = `${base}-${suffix++}`;
    session.chapters.push({
      id: chapterId,
      title: title.trim() || `Chapitre ${session.chapters.length + 1}`,
      narration: narration.trim() || 'Présentez ce chapitre.',
      steps: [],
    });
    session.updatedAt = new Date().toISOString();
    return serializable(session);
  }

  journey(id: string, input: {id: string; title: string; audience?: string; language: string}) {
    const session = this.sessions.get(id);
    if (!session) throw new Error('Session d’enregistrement inconnue.');
    const chapters = session.chapters
      .filter((chapter) => chapter.steps.length > 0)
      .map((chapter) => ({
        id: chapter.id,
        title: chapter.title,
        narration: chapter.narration,
        steps: chapter.steps,
      }));
    if (chapters.length === 0) throw new Error('Aucune action n’a été enregistrée.');
    return journeySchema.parse({
      version: 1,
      id: input.id,
      title: input.title,
      description: 'Scénario généré depuis un parcours guidé et prêt à être relu.',
      kind: 'tutorial',
      status: 'draft',
      language: input.language,
      audience: input.audience?.trim() || 'Utilisateurs',
      chapters,
    }) as Journey;
  }

  async stop(id: string, discard = false) {
    const session = this.sessions.get(id);
    if (!session) return;
    session.status = 'stopped';
    session.updatedAt = new Date().toISOString();
    await session.previewQueue;
    await session.context.close().catch(() => {});
    await session.browser.close().catch(() => {});
    this.sessions.delete(id);
    if (discard) {
      await rm(join(session.project.publicDir, 'runs', '.recordings', session.id), {recursive: true, force: true});
    }
  }
}
