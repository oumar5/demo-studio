import {copyFile, mkdir, rm, writeFile} from 'node:fs/promises';
import {isAbsolute, join, relative, resolve} from 'node:path';
import {chromium, type Locator, type Page} from 'playwright';
import * as OTPAuth from 'otpauth';
import type {ProjectContext} from './project.js';
import {requiredEnv} from './project.js';
import type {CaptureManifest, Journey, JourneyStep, TimelineEvent} from './schema.js';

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

async function runStep(
  project: ProjectContext,
  page: Page,
  step: JourneyStep,
  runDir: string,
  viewport: {width: number; height: number},
) {
  if (step.action === 'navigate') {
    await page.goto(urlFor(project, step.surface, step.path), {waitUntil: 'domcontentloaded'});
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
  await locator.scrollIntoViewIfNeeded();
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

export async function captureJourney(project: ProjectContext, journey: Journey, headed = false) {
  if (journey.status !== 'ready') throw new Error(`Journey ${journey.id} is not marked ready.`);
  const runDir = join(project.runsDir, journey.id);
  await rm(runDir, {recursive: true, force: true});
  const framesDir = join(runDir, 'frames');
  await mkdir(framesDir, {recursive: true});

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
  let startedAt = Date.now();
  const events: TimelineEvent[] = [];
  let frameIndex = 0;

  try {
    for (const step of journey.setup) {
      await runStep(project, page, step, runDir, journey.viewport);
      await page.waitForTimeout(350);
    }
    startedAt = Date.now();
    for (const chapter of journey.chapters) {
      events.push({
        type: 'chapter',
        chapterId: chapter.id,
        chapterTitle: chapter.title,
        atMs: Date.now() - startedAt,
      });
      for (const step of chapter.steps) {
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
    }
  } finally {
    await context.close();
    await browser.close();
  }

  let capturedVideo: string | undefined;
  if (video && journey.setup.length === 0) {
    const target = join(runDir, 'capture.webm');
    await copyFile(await video.path(), target);
    capturedVideo = publicReference(project, target);
  }
  const manifest: CaptureManifest = {
    journeyId: journey.id,
    title: journey.title,
    language: journey.language,
    width: journey.viewport.width,
    height: journey.viewport.height,
    fps: project.config.project.fps,
    durationMs: Date.now() - startedAt,
    video: capturedVideo,
    presenter: journey.presenter,
    soundtrack: journey.soundtrack,
    theme: project.config.theme,
    events,
  };
  await writeFile(join(runDir, 'timeline.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}
