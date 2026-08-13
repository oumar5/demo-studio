import {existsSync} from 'node:fs';
import {copyFile, mkdir, stat} from 'node:fs/promises';
import {basename, extname, join, relative, resolve} from 'node:path';
import type {ProjectContext} from './project.js';

export type AssetKind = 'music' | 'presenter';

export async function importProjectAsset(project: ProjectContext, source: string, kind: AssetKind) {
  const sourceFile = resolve(source);
  if (!(await stat(sourceFile)).isFile()) throw new Error('Le média sélectionné est introuvable.');
  const extension = extname(sourceFile).toLowerCase();
  const directory = kind === 'music' ? 'music' : 'presenters';
  const allowed = kind === 'music'
    ? new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg'])
    : new Set(['.png', '.jpg', '.jpeg', '.webp']);
  if (!allowed.has(extension)) throw new Error(kind === 'music' ? 'Format audio non pris en charge.' : 'Format d’image non pris en charge.');
  const targetDirectory = join(project.publicDir, directory);
  await mkdir(targetDirectory, {recursive: true});
  const safeName = basename(sourceFile).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9._-]+/g, '-');
  let target = join(targetDirectory, safeName);
  if (resolve(target) !== sourceFile) {
    let suffix = 2;
    while (existsSync(target)) {
      target = join(targetDirectory, `${basename(safeName, extension)}-${suffix}${extension}`);
      suffix += 1;
    }
    await copyFile(sourceFile, target);
  }
  return relative(project.publicDir, target).split('\\').join('/');
}
