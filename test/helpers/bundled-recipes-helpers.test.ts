import { join, normalize } from 'node:path';

import {
  asarUnpackedPath,
  attachBundledIcons,
  bundledIconUrl,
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
    const controller =
      '/opt/Ferdium/resources/app.asar/internal-server/app/Controllers/Http';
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
      findBundledRecipesDirectory(
        '/opt/Ferdium/resources/app.asar',
        () => false,
      ),
    ).toBeUndefined();
  });

  it('resolves a real bundled directory on this checkout', () => {
    const resolved = findBundledRecipesDirectory(join(process.cwd(), 'build'));

    expect(resolved).toBe(join(process.cwd(), 'build', 'recipes'));
  });
});

describe('bundled recipe catalog search', () => {
  const catalog = [
    { id: 'telegram', name: 'Telegram' },
    { id: 'whatsapp', name: 'WhatsApp' },
    { id: 'slack', name: 'Slack' },
    { id: 'teamspeak', name: 'TeamSpeak' },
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
      filterRecipeCatalog(
        [{ id: 'x' }, { id: 'telegram', name: 'Telegram' }],
        'tele',
      ),
    ).toEqual([{ id: 'telegram', name: 'Telegram' }]);
  });
});

describe('bundled recipe icons', () => {
  const iconsDirectory =
    '/opt/Ferdium/resources/app.asar.unpacked/recipes/icons';
  const iconUrlBase = 'http://localhost:46569/v1/icon';

  it('points the preview at the archived icon matching the declared format', () => {
    expect(
      bundledIconUrl(
        {
          id: 'telegram',
          icons: {
            svg: 'https://cdn.jsdelivr.net/gh/ferdium/ferdium-recipes@main/recipes/telegram/icon.svg',
          },
        },
        iconsDirectory,
        iconUrlBase,
        () => true,
      ),
    ).toBe(`${iconUrlBase}/telegram.svg`);
  });

  it('falls back to the other format when only that one was bundled', () => {
    expect(
      bundledIconUrl(
        { id: 'whatsapp', icons: { svg: 'https://cdn.example/whatsapp.svg' } },
        iconsDirectory,
        iconUrlBase,
        file => file.endsWith('whatsapp.png'),
      ),
    ).toBe(`${iconUrlBase}/whatsapp.png`);
  });

  it('keeps the entry untouched when no icon was bundled', () => {
    const catalog = [
      {
        id: 'custom',
        icons: { svg: 'https://cdn.example/custom.svg' },
      },
      { id: 'nameless' },
    ];

    expect(
      attachBundledIcons(catalog, iconsDirectory, iconUrlBase, () => false),
    ).toEqual(catalog);
  });

  it('rewrites every entry that has a bundled icon', () => {
    const catalog = [
      { id: 'telegram', icons: { svg: 'https://cdn.example/telegram.svg' } },
      { id: 'slack', icons: { svg: 'https://cdn.example/slack.svg' } },
    ];

    expect(
      attachBundledIcons(catalog, iconsDirectory, iconUrlBase, file =>
        file.endsWith('telegram.svg'),
      ),
    ).toEqual([
      { id: 'telegram', icons: { svg: `${iconUrlBase}/telegram.svg` } },
      { id: 'slack', icons: { svg: 'https://cdn.example/slack.svg' } },
    ]);
  });

  it('does nothing without a bundled icons directory', () => {
    expect(
      bundledIconUrl({ id: 'telegram' }, undefined, iconUrlBase),
    ).toBeUndefined();
  });
});
