const Env = use('Env');
const {
  findBundledRecipesDirectory,
} = require('../../helpers/bundled-recipes-helpers');

// `__dirname` lives inside the asar (`<app>/internal-server/config`), so the
// bundled archives are reachable only after rewriting `app.asar` to
// `app.asar.unpacked`; the helper walks up until it finds `recipes/all.json`.
const bundledRecipesDirectory =
  findBundledRecipesDirectory(__dirname) || `${__dirname}/../recipes`;

module.exports = {
  /*
  |--------------------------------------------------------------------------
  | Default disk
  |--------------------------------------------------------------------------
  |
  | The default disk is used when you interact with the file system without
  | defining a disk name
  |
  */
  default: 'local',

  disks: {
    /*
    |--------------------------------------------------------------------------
    | Local
    |--------------------------------------------------------------------------
    |
    | Local disk interacts with the a local folder inside your application
    |
    */
    local: {
      root: bundledRecipesDirectory,
      driver: 'local',
    },

    /*
    |--------------------------------------------------------------------------
    | S3
    |--------------------------------------------------------------------------
    |
    | S3 disk interacts with a bucket on aws s3
    |
    */
    s3: {
      driver: 's3',
      key: Env.get('S3_KEY'),
      secret: Env.get('S3_SECRET'),
      bucket: Env.get('S3_BUCKET'),
      region: Env.get('S3_REGION'),
    },
  },
};
