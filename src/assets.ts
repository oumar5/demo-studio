import {existsSync} from 'node:fs';
import {copyFile, mkdir, readdir, stat} from 'node:fs/promises';
import {basename, extname, isAbsolute, join, relative, resolve} from 'node:path';
import type {ProjectContext} from './project.js';

export type AssetKind = 'music' | 'presenter';
export type ProjectAssetKind = AssetKind | 'narration';

export type ProjectAsset = {
  path: string;
  name: string;
  kind: ProjectAssetKind;
  size: number;
  modifiedAt: string;
};

const audioExtensions = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg']);
const imageExtensions = new Set(['.png', '.jpg', '.jpeg', '.webp']);

async function assetsIn(
  project: ProjectContext,
  directory: string,
  kind: ProjectAssetKind,
  extensions: Set<string>,
) {
  const root = join(project.publicDir, directory);
  if (!existsSync(root)) return [] as ProjectAsset[];
  const assets: ProjectAsset[] = [];
  const visit = async (current: string): Promise<void> => {
    for (const entry of await readdir(current, {withFileTypes: true})) {
      const target = join(current, entry.name);
      if (entry.isDirectory()) await visit(target);
      else if (entry.isFile() && extensions.has(extname(entry.name).toLowerCase())) {
        const file = await stat(target);
        assets.push({
          path: relative(project.publicDir, target).split('\\').join('/'),
          name: basename(target),
          kind,
          size: file.size,
          modifiedAt: file.mtime.toISOString(),
        });
      }
    }
  };
  await visit(root);
  return assets;
}

export async function listProjectAssets(project: ProjectContext) {
  const [music, presenters, narration] = await Promise.all([
    assetsIn(project, 'music', 'music', audioExtensions),
    assetsIn(project, 'presenters', 'presenter', imageExtensions),
    assetsIn(project, 'runs', 'narration', audioExtensions),
  ]);
  return [...music, ...presenters, ...narration].sort((a, b) => (
    b.modifiedAt.localeCompare(a.modifiedAt) || a.path.localeCompare(b.path)
  ));
}

export function resolveProjectAsset(project: ProjectContext, path: string) {
  const target = resolve(project.publicDir, path);
  const fromRoot = relative(project.publicDir, target);
  if (fromRoot.startsWith('..') || isAbsolute(fromRoot)) {
    throw new Error('Chemin de média invalide.');
  }
  const extension = extname(target).toLowerCase();
  if (!audioExtensions.has(extension) && !imageExtensions.has(extension)) {
    throw new Error('Format de média non pris en charge.');
  }
  return target;
}

export async function importProjectAsset(project: ProjectContext, source: string, kind: AssetKind) {
  const sourceFile = resolve(source);
  if (!(await stat(sourceFile)).isFile()) throw new Error('Le média sélectionné est introuvable.');
  const extension = extname(sourceFile).toLowerCase();
  const directory = kind === 'music' ? 'music' : 'presenters';
  const allowed = kind === 'music' ? audioExtensions : imageExtensions;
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
