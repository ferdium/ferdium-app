const Env = use('Env');

const path = require('node:path');
const fs = require('fs-extra');
const sanitize = require('sanitize-filename');

const {
  findBundledRecipesDirectory,
} = require('../../../../helpers/bundled-recipes-helpers');

/**
 * Icons downloaded for a service live in the user data directory. The ones
 * shipped with the recipes are the fallback: without them every catalog tile
 * renders empty as soon as the app has no network.
 */
const resolveIconPath = id => {
  const userIconPath = path.join(Env.get('USER_PATH'), 'icons', id);
  const bundledDirectory = findBundledRecipesDirectory(__dirname);
  const bundledIconPath = bundledDirectory
    ? path.join(bundledDirectory, 'icons', id)
    : '';

  return [userIconPath, bundledIconPath].find(
    candidate => candidate !== '' && fs.existsSync(candidate),
  );
};

class ImageController {
  async icon({ params, response }) {
    let { id } = params;

    id = sanitize(id);
    if (id === '') {
      return response.status(404).send({
        status: "Icon doesn't exist",
      });
    }

    const iconPath = resolveIconPath(id);

    if (!iconPath) {
      // eslint-disable-next-line no-console
      console.log(`Icon ${id} is neither downloaded nor bundled`);
      // File not available.
      return response.status(404).send({
        status: "Icon doesn't exist",
      });
    }

    return response.download(iconPath);
  }
}

module.exports = ImageController;
