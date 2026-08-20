import {copyFile, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {isAbsolute, join, relative, resolve} from 'node:path';
import {chromium, type Locator, type Page} from 'playwright';
import * as OTPAuth from 'otpauth';
import {captureFingerprint} from './fingerprint.js';
import type {ProjectContext} from './project.js';
import {requiredEnv} from './project.js';
import type {CaptureManifest, Journey, JourneyStep, TimelineEvent} from './schema.js';
import {
  completePhase,
  failPhase,
  hasReusablePhase,
  readRunState,
  runDirectory,
  startPhase,
  writeRunState,
} from './state.js';

function publicReference(project: ProjectContext, path: string) {
  return relative(project.publicDir, path).split('\\').join('/');
}

function locatorFor(page: Page, selector: Extract<JourneyStep, {selector: unknown}>['selector']): Locator {
  if (selector.role) {
    return page.getByRole(
      selector.role as never,
      selector.name ? {name: selector.name, exact: selector.exact} : undefined,
    );
  }
  if (selector.label) return page.getByLabel(selector.label, {exact: selector.exact});
  if (selector.text) return page.getByText(selector.text, {exact: selector.exact});
  if (selector.testId) return page.getByTestId(selector.testId);
  if (selector.css) return page.locator(selector.css);
  throw new Error('Empty selector.');
}

async function geometry(locator: Locator, width: number, height: number) {
  const box = await locator.boundingBox();
  if (!box) return {};
  return {
    pointer: {x: (box.x + box.width / 2) / width, y: (box.y + box.height / 2) / height},
    box: {x: box.x / width, y: box.y / height, width: box.width / width, height: box.height / height},
  };
}

function urlFor(project: ProjectContext, surface: string, path: string) {
  const definition = project.config.surfaces[surface];
  if (!definition) throw new Error(`Unknown surface: ${surface}`);
  return new URL(path, `${definition.baseUrl.replace(/\/$/, '')}/`).toString();
}

async function enableWebAccessibility(page: Page) {
  const flutterAccessibility = page.locator('flt-semantics-placeholder[aria-label="Enable accessibility"]');
  const available = await flutterAccessibility.waitFor({state: 'attached', timeout: 3_000})
    .then(() => true)
    .catch(() => false);
  if (!available) return;
  await flutterAccessibility.evaluate((element) => (element as HTMLElement).click());
  await page.waitForTimeout(750);
}

async function runStep(
  project: ProjectContext,
  page: Page,
  step: JourneyStep,
  runDir: string,
  viewport: {width: number; height: number},
) {
  if (step.action === 'navigate') {
    const target = urlFor(project, step.surface, step.path);
    const current = new URL(page.url());
    const next = new URL(target);
    const sameDocument = current.protocol !== 'about:'
      && current.origin === next.origin
      && current.pathname === next.pathname
      && current.search === next.search;
    if (sameDocument) {
      await page.evaluate((url) => window.location.assign(url), target);
      await page.waitForTimeout(750);
    } else {
      await page.goto(target, {waitUntil: 'domcontentloaded'});
    }
    await enableWebAccessibility(page);
    return {};
  }
  if (step.action === 'pause') {
    await page.waitForTimeout(step.durationMs);
    return {};
  }
  if (step.action === 'network') {
    await page.context().setOffline(!step.online);
    return {};
  }
  if (step.action === 'clickAt') {
    await page.mouse.click(step.x, step.y);
    return {pointer: {x: step.x / viewport.width, y: step.y / viewport.height}};
  }
  if (step.action === 'screenshot') {
    await page.screenshot({path: join(runDir, `${step.name}.png`), fullPage: false});
    return {};
  }

  const locator = locatorFor(page, step.selector);
  await locator.waitFor({
    state: 'visible',
    timeout: step.action === 'waitFor' ? step.timeoutMs : 15_000,
  });
  await page.waitForTimeout(250);
  const position = await geometry(locator, viewport.width, viewport.height);

  if (step.action === 'click') await locator.click();
  if (step.action === 'fill') await locator.fill(step.valueFromEnv ? requiredEnv(step.valueFromEnv) : step.value!);
  if (step.action === 'upload') {
    const configured = step.pathFromEnv ? requiredEnv(step.pathFromEnv) : step.path!;
    await locator.setInputFiles(isAbsolute(configured) ? configured : resolve(project.root, configured));
  }
  if (step.action === 'totp') {
    const totp = new OTPAuth.TOTP({
      secret: OTPAuth.Secret.fromBase32(requiredEnv(step.secretFromEnv)),
      digits: 6,
      period: 30,
    });
    await locator.fill(totp.generate());
  }
  if (step.action === 'select') await locator.selectOption(step.option);
  if (step.action === 'press') await locator.press(step.key);
  return position;
}

async function waitForAssets(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.race([
      Promise.all(Array.from(document.images).map((image) => image.complete
        ? Promise.resolve()
        : new Promise<void>((resolveImage) => {
          image.addEventListener('load', () => resolveImage(), {once: true});
          image.addEventListener('error', () => resolveImage(), {once: true});
        }))),
      new Promise<void>((resolveTimeout) => setTimeout(resolveTimeout, 4000)),
    ]);
  });
}

function captureManifest(
  project: ProjectContext,
  journey: Journey,
  durationMs: number,
  events: TimelineEvent[],
  video?: string,
): CaptureManifest {
  return {
    journeyId: journey.id,
    title: journey.title,
    language: journey.language,
    width: journey.viewport.width,
    height: journey.viewport.height,
    fps: project.config.project.fps,
    durationMs,
    video,
    presenter: journey.presenter,
    soundtrack: journey.soundtrack,
    theme: project.config.theme,
    events,
  };
}

async function writeTimeline(runDir: string, manifest: CaptureManifest) {
  await writeFile(join(runDir, 'timeline.json'), `${JSON.stringify(manifest, null, 2)}\n`);
}

export async function captureJourney(
  project: ProjectContext,
  journey: Journey,
  headed = false,
  options: {
    resume?: boolean;
    signal?: AbortSignal;
    onProgress?: (progress: {
      completedChapters: number;
      chapterIndex: number;
      totalChapters: number;
      stepIndex: number;
      totalSteps: number;
    }) => void;
  } = {},
) {
  if (journey.status !== 'ready') throw new Error(`Journey ${journey.id} is not marked ready.`);
  const runDir = runDirectory(project, journey.id);
  const fingerprint = captureFingerprint(project, journey);
  let previousState = options.resume ? await readRunState(project, journey.id) : undefined;
  const timelinePath = join(runDir, 'timeline.json');
  if (options.resume && hasReusablePhase(previousState, 'capture', fingerprint)) {
    const manifest = JSON.parse(await readFile(timelinePath, 'utf8')) as CaptureManifest;
    const refreshed: CaptureManifest = {
      ...manifest,
      title: journey.title,
      language: journey.language,
      fps: project.config.project.fps,
      presenter: journey.presenter,
      soundtrack: journey.soundtrack,
      theme: project.config.theme,
    };
    await writeTimeline(runDir, refreshed);
    return refreshed;
  }
  if (options.resume && previousState?.phaseFingerprints?.capture !== fingerprint) {
    await rm(runDir, {recursive: true, force: true});
    previousState = undefined;
  }
  if (!options.resume) {
    await rm(runDir, {recursive: true, force: true});
    previousState = undefined;
  }
  const framesDir = join(runDir, 'frames');
  await mkdir(framesDir, {recursive: true});

  const completedChapters = Math.min(previousState?.completedChapters ?? 0, journey.chapters.length);
  let previousManifest: CaptureManifest | undefined;
  if (options.resume && completedChapters > 0) {
    previousManifest = JSON.parse(await readFile(timelinePath, 'utf8')) as CaptureManifest;
  }
  const completedChapterIds = new Set(
    journey.chapters.slice(0, completedChapters).map((chapter) => chapter.id),
  );
  const events = (previousManifest?.events ?? []).filter(
    (event) => completedChapterIds.has(event.chapterId),
  );
  const previousDurationMs = events.reduce(
    (maximum, event) => Math.max(maximum, event.endMs ?? event.atMs),
    0,
  );
  let frameIndex = events.filter((event) => event.type === 'action').length;
  await startPhase(project, journey.id, 'capture', fingerprint);

  const browser = await chromium.launch({headless: !headed});
  const context = await browser.newContext({
    viewport: journey.viewport,
    recordVideo: {dir: runDir, size: journey.viewport},
    locale: journey.language,
    colorScheme: 'light',
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  const video = page.video();
  let startedAt = Date.now() - previousDurationMs;

  try {
    for (const step of journey.setup) {
      options.signal?.throwIfAborted();
      await runStep(project, page, step, runDir, journey.viewport);
      await page.waitForTimeout(350);
    }
    if (completedChapters > 0) {
      const nextChapter = journey.chapters[Math.min(completedChapters, journey.chapters.length - 1)]!;
      options.onProgress?.({
        completedChapters,
        chapterIndex: Math.min(completedChapters, journey.chapters.length - 1),
        totalChapters: journey.chapters.length,
        stepIndex: 0,
        totalSteps: nextChapter.steps.length,
      });
    }
    for (let chapterIndex = 0; chapterIndex < completedChapters; chapterIndex += 1) {
      const chapter = journey.chapters[chapterIndex]!;
      for (const step of chapter.steps) {
        options.signal?.throwIfAborted();
        await runStep(project, page, step, runDir, journey.viewport);
        await page.waitForTimeout(100);
      }
    }
    startedAt = Date.now() - previousDurationMs;
    for (let chapterIndex = completedChapters; chapterIndex < journey.chapters.length; chapterIndex += 1) {
      const chapter = journey.chapters[chapterIndex]!;
      await writeRunState(project, journey.id, {
        phase: 'capture',
        status: 'running',
        completedChapters: chapterIndex,
        chapterId: chapter.id,
        chapterIndex,
        stepIndex: 0,
      });
      events.push({
        type: 'chapter',
        chapterId: chapter.id,
        chapterTitle: chapter.title,
        atMs: Date.now() - startedAt,
      });
      for (let stepIndex = 0; stepIndex < chapter.steps.length; stepIndex += 1) {
        options.signal?.throwIfAborted();
        const step = chapter.steps[stepIndex]!;
        await writeRunState(project, journey.id, {
          phase: 'capture',
          status: 'running',
          completedChapters: chapterIndex,
          chapterId: chapter.id,
          chapterIndex,
          stepIndex,
        });
        options.onProgress?.({
          completedChapters: chapterIndex,
          chapterIndex,
          totalChapters: journey.chapters.length,
          stepIndex,
          totalSteps: chapter.steps.length,
        });
        const atMs = Date.now() - startedAt;
        const position = await runStep(project, page, step, runDir, journey.viewport);
        await page.waitForTimeout(350);
        await waitForAssets(page);
        frameIndex += 1;
        const framePath = join(framesDir, `${String(frameIndex).padStart(3, '0')}.png`);
        await page.screenshot({path: framePath, fullPage: false, animations: 'disabled'});
        await page.waitForTimeout(step.holdMs);
        events.push({
          type: 'action',
          chapterId: chapter.id,
          chapterTitle: chapter.title,
          action: step.action,
          atMs,
          endMs: Date.now() - startedAt,
          caption: step.caption,
          focus: step.focus,
          snapshot: publicReference(project, framePath),
          ...position,
        });
      }
      const checkpoint = captureManifest(project, journey, Date.now() - startedAt, events);
      await writeTimeline(runDir, checkpoint);
      await writeRunState(project, journey.id, {
        phase: 'capture',
        status: 'running',
        completedChapters: chapterIndex + 1,
        chapterId: undefined,
        chapterIndex: undefined,
        stepIndex: undefined,
      });
      options.onProgress?.({
        completedChapters: chapterIndex + 1,
        chapterIndex,
        totalChapters: journey.chapters.length,
        stepIndex: chapter.steps.length,
        totalSteps: chapter.steps.length,
      });
    }
  } catch (error) {
    await failPhase(project, journey.id, 'capture', error);
    throw error;
  } finally {
    await context.close();
    await browser.close();
  }

  let capturedVideo: string | undefined;
  if (video && journey.setup.length === 0 && completedChapters === 0) {
    const target = join(runDir, 'capture.webm');
    await copyFile(await video.path(), target);
    capturedVideo = publicReference(project, target);
  }
  const manifest = captureManifest(project, journey, Date.now() - startedAt, events, capturedVideo);
  await writeTimeline(runDir, manifest);
  await completePhase(project, journey.id, 'capture', fingerprint);
  return manifest;
}
