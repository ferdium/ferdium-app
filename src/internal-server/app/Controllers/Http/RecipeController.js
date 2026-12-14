const Recipe = use('App/Models/Recipe');
const Drive = use('Drive');
const { validateAll } = use('Validator');
const Env = use('Env');

const { readFileSync } = require('node:fs');

const debug = require('../../../../preload-safe-debug')(
  'Ferdium:internalServer:RecipeController',
);
const { LIVE_FERDIUM_API } = require('../../../../config');
const { convertToJSON } = require('../../../../jsUtils');
const { API_VERSION } = require('../../../../environment-remote');
const {
  findBundledRecipesDirectory,
  filterRecipeCatalog,
  attachBundledIcons,
} = require('../../../../helpers/bundled-recipes-helpers');

const RECIPES_URL = `${LIVE_FERDIUM_API}/${API_VERSION}/recipes`;

const bundledIconsDirectory = () => {
  const directory = findBundledRecipesDirectory(__dirname);
  return directory ? `${directory}/icons` : undefined;
};

// Same origin the app uses for the icons it downloads, so the renderer can load
// them with a plain <img> tag while offline.
const iconUrlBase = () =>
  `http://${Env.get('HOST')}:${Env.get('PORT')}/${API_VERSION}/icon`;

// The catalog entries carry CDN URLs; swap them for the archived copies.
const withBundledIcons = recipes =>
  attachBundledIcons(recipes, bundledIconsDirectory(), iconUrlBase());

// The archives shipped with the app must answer when the remote catalog is
// unreachable, otherwise a fresh install with no network has no recipes at all.
const readBundledCatalog = () => {
  const directory = findBundledRecipesDirectory(__dirname);
  if (!directory) return [];

  try {
    return JSON.parse(readFileSync(`${directory}/all.json`, 'utf8'));
  } catch (error) {
    debug('Could not read bundled recipe catalog:', error);
    return [];
  }
};

class RecipeController {
  // List official and custom recipes
  async list({ response }) {
    let officialRecipes = [];

    try {
      const recipesUrlFetch = await fetch(RECIPES_URL);
      officialRecipes = convertToJSON(await recipesUrlFetch.text());
    } catch (error) {
      // No network: fall back to the catalog bundled with the app so that
      // "Add service" keeps working offline.
      debug('Remote recipe catalog unavailable, using bundled catalog:', error);
      officialRecipes = readBundledCatalog();
    }

    const allRecipes = await Recipe.all();
    const customRecipesArray = allRecipes.rows;
    const customRecipes = customRecipesArray.map(recipe => ({
      id: recipe.recipeId,
      name: recipe.name,
      ...convertToJSON(recipe.data),
    }));

    const recipes = [...officialRecipes, ...customRecipes];

    return response.send(withBundledIcons(recipes));
  }

  // Search official and custom recipes
  async search({ request, response }) {
    // Validate user input
    const validation = await validateAll(request.all(), {
      needle: 'required',
    });
    if (validation.fails()) {
      return response.status(401).send({
        message: 'Please provide a needle',
        messages: validation.messages(),
        status: 401,
      });
    }

    const needle = request.input('needle');

    // Get results
    let results;

    if (needle === 'ferdium:custom') {
      const allRecipes = await Recipe.all();
      const dbResults = allRecipes.toJSON();
      results = dbResults.map(recipe => ({
        id: recipe.recipeId,
        name: recipe.name,
        ...convertToJSON(recipe.data),
      }));
    } else {
      let remoteResults = [];

      if (Env.get('CONNECT_WITH_FRANZ') === 'true') {
        try {
          const recipesUrlFetch = await fetch(
            `${RECIPES_URL}/search?needle=${encodeURIComponent(needle)}`,
          );
          remoteResults = convertToJSON(await recipesUrlFetch.text());
        } catch (error) {
          // No network: the bundled catalog below answers the search.
          debug('Remote recipe search unavailable:', error);
        }
      }

      debug('remoteResults:', remoteResults);

      const recipeQuery = await Recipe.query()
        .where('name', 'LIKE', `%${needle}%`)
        .fetch();
      const localResultsArray = recipeQuery.toJSON();
      const localResults = localResultsArray.map(recipe => ({
        id: recipe.recipeId,
        name: recipe.name,
        ...convertToJSON(recipe.data),
      }));

      debug('localResults:', localResults);

      const bundledResults =
        (remoteResults || []).length > 0
          ? []
          : filterRecipeCatalog(readBundledCatalog(), needle);

      results = [...localResults, ...(remoteResults || []), ...bundledResults];
    }

    return response.send(withBundledIcons(results));
  }

  // Return an empty array
  update({ response }) {
    return response.send([]);
  }

  async popularRecipes({ response }) {
    try {
      const recipesUrlFetch = await fetch(`${RECIPES_URL}/popular`);
      return response.send(
        withBundledIcons(convertToJSON(await recipesUrlFetch.text())),
      );
    } catch (error) {
      debug(
        'Remote popular recipes unavailable, using bundled catalog:',
        error,
      );
      return response.send(withBundledIcons(readBundledCatalog().slice(0, 20)));
    }
  }

  // Download a recipe
  async download({ response, params }) {
    // Validate user input
    const validation = await validateAll(params, {
      recipe: 'required|accepted',
    });
    if (validation.fails()) {
      return response.status(401).send({
        message: 'Please provide a recipe ID',
        messages: validation.messages(),
        status: 401,
      });
    }

    const service = params.recipe;

    // Check for invalid characters
    if (/\.+/.test(service) || /\/+/.test(service)) {
      return response.send('Invalid recipe name');
    }

    // Check if recipe exists in recipes folder
    if (await Drive.exists(`${service}.tar.gz`)) {
      return response.send(await Drive.get(`${service}.tar.gz`));
    }

    if (Env.get('CONNECT_WITH_FRANZ') === 'true') {
      return response.redirect(`${RECIPES_URL}/download/${service}`);
    }
    return response.status(400).send({
      message: 'Recipe not found',
      code: 'recipe-not-found',
    });
  }
}

module.exports = RecipeController;
