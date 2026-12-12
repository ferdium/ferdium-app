import { dirname, join, normalize } from 'node:path';
import { pathExistsSync } from 'fs-extra';

/**
 * The recipes bundled with the app move to `app.asar.unpacked` as soon as
 * electron-builder is told to unpack the tarballs, but any code running inside
 * the asar still sees the virtual `app.asar` path. Rewrite it so both sides
 * agree on a real directory on disk.
 */
export const asarUnpackedPath = (path: string): string =>
  normalize(path).replace('app.asar', 'app.asar.unpacked');

const hasCatalog = (directory: string): boolean =>
  pathExistsSync(join(directory, 'all.json'));

/**
 * Walks up from the calling module looking for `recipes/all.json`, which is
 * where the archives land both in the package (`app.asar.unpacked/recipes`,
 * next to `app.asar`) and in a development tree (`build/recipes`).
 *
 * Walking up instead of hardcoding a hop count keeps the lookup valid from any
 * depth: the internal server config, the recipe controller and the renderer sit
 * at different levels but must agree on the same directory.
 */
export const findBundledRecipesDirectory = (
  startDirectory: string,
  exists: (directory: string) => boolean = hasCatalog,
  maxLevels = 6,
): string | undefined => {
  let directory = normalize(startDirectory);

  for (let level = 0; level < maxLevels; level += 1) {
    const virtual = normalize(join(directory, 'recipes'));
    const unpacked = asarUnpackedPath(virtual);

    if (exists(unpacked)) return unpacked;
    if (unpacked !== virtual && exists(virtual)) return virtual;

    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }

  return undefined;
};

type RecipeCatalogEntry = {
  id?: string;
  name?: string;
};

/**
 * Matches catalog entries by recipe id or display name, case insensitively.
 * The offline search answers from the catalog shipped with the app, so the
 * matching rules live next to the loader that reads it.
 */
export const filterRecipeCatalog = <T extends RecipeCatalogEntry>(
  catalog: T[],
  needle: string,
): T[] => {
  const needleLower = needle.toLowerCase();

  return catalog.filter(recipe => {
    return (
      String(recipe.name ?? '')
        .toLowerCase()
        .includes(needleLower) ||
      String(recipe.id ?? '')
        .toLowerCase()
        .includes(needleLower)
    );
  });
};
