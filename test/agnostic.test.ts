import assert from 'node:assert/strict';
import {readdir, readFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const root = dirname(dirname(fileURLToPath(import.meta.url)));

async function sourceFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, {withFileTypes: true});
  const files: string[] = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await sourceFiles(path));
    else if (/\.(ts|tsx)$/.test(entry.name)) files.push(path);
  }
  return files;
}

test('the runtime source contains no Solmik-specific vocabulary', async () => {
  const files = await sourceFiles(join(root, 'src'));
  const source = (await Promise.all(files.map((file) => readFile(file, 'utf8')))).join('\n');
  assert.doesNotMatch(source, /solmik|marketplace|admin_tenant|gestion@example/i);
});

test('the package exposes an installable CLI', async () => {
  const packageJson = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as {
    bin?: Record<string, string>;
    engines?: {node?: string};
  };
  assert.equal(packageJson.bin?.['demo-studio'], 'dist/cli.js');
  assert.equal(packageJson.engines?.node, '>=22');
});
