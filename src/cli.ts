#!/usr/bin/env node

import {resolve} from 'node:path';
import {captureJourney} from './capture.js';
import {printDoctor} from './doctor.js';
import {loadJourney, loadJourneys} from './journeys.js';
import {createNarration} from './narration.js';
import {initProject, loadProject} from './project.js';
import {renderJourney} from './render.js';

function option(name: string) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function requiredOption(name: string) {
  const value = option(name);
  if (!value) throw new Error(`Missing --${name} <value>.`);
  return value;
}

function projectOption() {
  return option('project');
}

function help() {
  console.log(`Demo Studio

Usage:
  demo-studio init [directory]
  demo-studio doctor
  demo-studio list [--project demo.config.yaml]
  demo-studio validate [--project demo.config.yaml]
  demo-studio capture --journey <id> [--headed]
  demo-studio narrate --journey <id> [--provider none]
  demo-studio render --journey <id>
  demo-studio all --journey <id> [--headed]

The portable core ships with subtitle-only narration. Voice and avatar engines are optional provider packages.`);
}

async function main() {
  const command = process.argv[2] ?? 'help';
  if (command === 'help' || command === '--help' || command === '-h') {
    help();
    return;
  }
  if (command === 'init') {
    const candidate = process.argv[3];
    const target = candidate && !candidate.startsWith('--') ? candidate : '.';
    console.log(`Created Demo Studio project: ${await initProject(resolve(target))}`);
    return;
  }
  if (command === 'doctor') {
    if (!printDoctor()) process.exitCode = 1;
    return;
  }

  const project = await loadProject(process.cwd(), projectOption());
  if (command === 'list') {
    for (const journey of await loadJourneys(project)) {
      console.log(`${journey.status.padEnd(7)} ${journey.id.padEnd(28)} ${journey.title}`);
    }
    return;
  }
  if (command === 'validate') {
    const journeys = await loadJourneys(project);
    console.log(`${journeys.length} valid journey${journeys.length === 1 ? '' : 's'}.`);
    return;
  }

  const journey = await loadJourney(project, requiredOption('journey'));
  if (command === 'capture') {
    await captureJourney(project, journey, process.argv.includes('--headed'));
    return;
  }
  if (command === 'narrate') {
    await createNarration(project, journey, option('provider') ?? 'none');
    return;
  }
  if (command === 'render') {
    console.log(await renderJourney(project, journey.id));
    return;
  }
  if (command === 'all') {
    await captureJourney(project, journey, process.argv.includes('--headed'));
    await createNarration(project, journey, option('provider') ?? 'none');
    console.log(await renderJourney(project, journey.id));
    return;
  }
  throw new Error(`Unknown command: ${command}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
