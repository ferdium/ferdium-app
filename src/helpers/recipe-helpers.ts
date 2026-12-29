/* eslint-disable import/no-import-module-exports */
/* eslint-disable global-require */
import { join, parse } from 'node:path';
import { pathExistsSync } from 'fs-extra';
import { userDataRecipesPath } from '../environment-remote';

export const getRecipeDirectory = (id: string = ''): string => {
  return userDataRecipesPath(id);
};

export const getDevRecipeDirectory = (id: string = ''): string => {
  return userDataRecipesPath('dev', id);
};

export const loadRecipeConfig = (recipeId: string) => {
  try {
    const configPath = `${recipeId}/package.json`;
    // Delete module from cache
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
    delete require.cache[require.resolve(configPath)];

    // eslint-disable-next-line import/no-dynamic-require
    const config = require(configPath);

    const moduleConfigPath = require.resolve(configPath);
    config.path = parse(moduleConfigPath).dir;

    return config;
  } catch (error) {
    console.error(error);
    return null;
  }
};

export const loadRecipeModule = (recipeId: string) => {
  const recipePath = [
    getDevRecipeDirectory(recipeId),
    getRecipeDirectory(recipeId),
  ].find(directory => pathExistsSync(join(directory, 'package.json')));

  if (!recipePath) {
    throw new Error(`Recipe '${recipeId}' not found`);
  }

  // eslint-disable-next-line import/no-dynamic-require
  return require(recipePath);
};

module.paths.unshift(getDevRecipeDirectory(), getRecipeDirectory());
