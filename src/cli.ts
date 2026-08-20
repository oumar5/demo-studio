#!/usr/bin/env node

import {resolve} from 'node:path';
import {captureJourney} from './capture.js';
import {printDoctor} from './doctor.js';
import {loadJourney, loadJourneys} from './journeys.js';
import {createNarration} from './narration.js';
import {createAvatar} from './avatar.js';
import {initProject, loadProject} from './project.js';
import {renderJourney} from './render.js';
import {describeRunState, readRunState, resetRun} from './state.js';
import {startStudio} from './studio.js';
import {startMcp} from './mcp.js';
import {startAgent} from './agent.js';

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
  demo-studio studio [--port 4173]
  demo-studio agent [--port 4174] [--host 127.0.0.1] [--token <secret>] [--origin <url>]
  demo-studio mcp
  demo-studio list [--project demo.config.yaml]
  demo-studio validate [--project demo.config.yaml]
  demo-studio capture --journey <id> [--headed] [--resume]
  demo-studio narrate --journey <id> [--provider none|chatterbox|openvoice] [--resume]
  demo-studio avatar --journey <id> [--provider none|rhubarb] [--resume]
  demo-studio render --journey <id> [--resume]
  demo-studio all --journey <id> [--headed] [--resume]
  demo-studio status --journey <id>
  demo-studio reset --journey <id>

Chatterbox/OpenVoice narration and Rhubarb lip sync are local optional runtimes.`);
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
  if (command === 'studio') {
    const configuredPort = option('port');
    const port = configuredPort ? Number.parseInt(configuredPort, 10) : 4173;
    if (!Number.isInteger(port) || port < 0 || port > 65_535) throw new Error('Invalid --port value.');
    const studio = await startStudio({port});
    console.log(`Demo Studio is running at ${studio.url}`);
    console.log('Press Ctrl+C to stop.');
    return;
  }
  if (command === 'agent') {
    const configuredPort = option('port');
    const port = configuredPort ? Number.parseInt(configuredPort, 10) : 4174;
    if (!Number.isInteger(port) || port < 0 || port > 65_535) throw new Error('Invalid --port value.');
    const configuredToken = option('token') ?? process.env.DEMO_STUDIO_AGENT_TOKEN;
    const agent = await startAgent({
      port,
      host: option('host'),
      token: configuredToken,
      origin: option('origin') ?? process.env.DEMO_STUDIO_AGENT_ORIGIN,
    });
    console.log(`Demo Studio agent is listening at ${agent.url}`);
    if (!configuredToken) console.log(`Session token: ${agent.token}`);
    else console.log('Authentication token loaded from configuration.');
    console.log('Only structured Demo Studio tasks are accepted. Press Ctrl+C to stop.');
    return;
  }
  if (command === 'mcp') {
    await startMcp();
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
  const resume = process.argv.includes('--resume');
  if (command === 'status') {
    console.log(`${journey.id}: ${describeRunState(await readRunState(project, journey.id))}`);
    return;
  }
  if (command === 'reset') {
    await resetRun(project, journey.id, journey.language);
    console.log(`${journey.id}: reset`);
    return;
  }
  if (command === 'capture') {
    await captureJourney(project, journey, process.argv.includes('--headed'), {resume});
    return;
  }
  if (command === 'narrate') {
    await createNarration(project, journey, option('provider') ?? project.config.pipeline.narration.provider, {resume});
    return;
  }
  if (command === 'avatar') {
    await createAvatar(project, journey, option('provider') ?? project.config.pipeline.avatar.provider, {resume});
    return;
  }
  if (command === 'render') {
    console.log(await renderJourney(project, journey.id, {resume}));
    return;
  }
  if (command === 'all') {
    await captureJourney(project, journey, process.argv.includes('--headed'), {resume});
    await createNarration(project, journey, option('provider') ?? project.config.pipeline.narration.provider, {resume});
    await createAvatar(project, journey, option('avatar') ?? project.config.pipeline.avatar.provider, {resume});
    console.log(await renderJourney(project, journey.id, {resume}));
    return;
  }
  throw new Error(`Unknown command: ${command}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
