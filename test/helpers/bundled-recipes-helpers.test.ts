import { join, normalize } from 'node:path';

import {
  asarUnpackedPath,
  filterRecipeCatalog,
  findBundledRecipesDirectory,
} from '../../src/helpers/bundled-recipes-helpers';

describe('bundled recipes directory', () => {
  it('rewrites app.asar to app.asar.unpacked', () => {
    expect(
      asarUnpackedPath('/opt/Ferdium/resources/app.asar/recipes/all.json'),
    ).toBe('/opt/Ferdium/resources/app.asar.unpacked/recipes/all.json');
  });

  it('finds the unpacked archives from the internal server controller', () => {
    const controller = '/opt/Ferdium/resources/app.asar/internal-server/app/Controllers/Http';
    const expected = '/opt/Ferdium/resources/app.asar.unpacked/recipes';

    expect(
      findBundledRecipesDirectory(controller, path => path === expected),
    ).toBe(expected);
  });

  it('finds build/recipes in a development tree, with or without an asar path', () => {
    const controller = join(
      process.cwd(),
      'build',
      'internal-server',
      'app',
      'Controllers',
      'Http',
    );
    const expected = normalize(join(process.cwd(), 'build', 'recipes'));

    expect(
      findBundledRecipesDirectory(controller, path => path === expected),
    ).toBe(expected);
  });

  it('returns undefined when the app was built without bundled recipes', () => {
    expect(
      findBundledRecipesDirectory('/opt/Ferdium/resources/app.asar', () => false),
    ).toBeUndefined();
  });

  it('resolves a real bundled directory on this checkout', () => {
    const resolved = findBundledRecipesDirectory(join(process.cwd(), 'build'));

    expect(resolved).toBe(join(process.cwd(), 'build', 'recipes'));
  });
});

describe('bundled recipe catalog search', () => {
  const catalog = [
    {id: 'telegram', name: 'Telegram'},
    {id: 'whatsapp', name: 'WhatsApp'},
    {id: 'slack', name: 'Slack'},
    {id: 'teamspeak', name: 'TeamSpeak'},
  ];

  it('matches the display name case insensitively', () => {
    expect(filterRecipeCatalog(catalog, 'TELEGRAM').map(r => r.id)).toEqual([
      'telegram',
    ]);
    expect(filterRecipeCatalog(catalog, 'team').map(r => r.id)).toEqual([
      'teamspeak',
    ]);
  });

  it('matches the recipe id', () => {
    expect(filterRecipeCatalog(catalog, 'whats').map(r => r.id)).toEqual([
      'whatsapp',
    ]);
  });

  it('returns an empty list when nothing matches', () => {
    expect(filterRecipeCatalog(catalog, 'zzz')).toEqual([]);
  });

  it('keeps entries that have no name', () => {
    expect(
      filterRecipeCatalog([{id: 'x'}, {id: 'telegram', name: 'Telegram'}], 'tele'),
    ).toEqual([{id: 'telegram', name: 'Telegram'}]);
  });
});
