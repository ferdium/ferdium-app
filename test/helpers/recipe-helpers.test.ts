import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdtempSync, outputFileSync, removeSync } from 'fs-extra';

import type * as RecipeHelpersModule from '../../src/helpers/recipe-helpers';

let mockRecipesPath = '';

jest.mock('../../src/environment-remote', () => ({
  userDataRecipesPath: (...segments: string[]) =>
    jest
      .requireActual<typeof import('node:path')>('node:path')
      .join(mockRecipesPath, ...segments),
}));

const { loadRecipeModule } = jest.requireActual(
  '../../src/helpers/recipe-helpers',
) as typeof RecipeHelpersModule;

const addRecipe = (directory: string, result: string) => {
  const recipePath = join(mockRecipesPath, directory);
  outputFileSync(join(recipePath, 'package.json'), '{}');
  outputFileSync(
    join(recipePath, 'index.js'),
    `module.exports = () => '${result}';`,
  );
};

describe('loadRecipeModule', () => {
  beforeEach(() => {
    mockRecipesPath = mkdtempSync(join(tmpdir(), 'ferdium-recipes-'));
  });

  afterEach(() => {
    removeSync(mockRecipesPath);
  });

  it('loads a recipe whose id matches a Node.js built-in module', () => {
    addRecipe('buffer', 'buffer recipe');

    expect(loadRecipeModule('buffer')()).toBe('buffer recipe');
  });

  it('prefers the dev version of a recipe', () => {
    addRecipe('slack', 'installed');
    addRecipe('dev/slack', 'dev');

    expect(loadRecipeModule('slack')()).toBe('dev');
  });

  it('throws when the recipe is not installed', () => {
    expect(() => loadRecipeModule('buffer')).toThrow(
      "Recipe 'buffer' not found",
    );
  });
});
