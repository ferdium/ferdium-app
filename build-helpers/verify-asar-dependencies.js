/*
 * Fails the packaging step when a module inside app.asar cannot resolve one
 * of its runtime dependencies.
 *
 * electron-builder collects production node_modules from the pnpm store. When
 * the same `name@version` is installed under its real name and under an npm
 * alias (e.g. `string-width` and `string-width-cjs: npm:string-width@4.2.3`),
 * the collector can keep only one of the two folders. The packaged app then
 * crashes at runtime with "Cannot find module ..." (sqlite3 -> npmlog -> gauge
 * -> string-width broke the internal server this way), so we check every
 * packaged package.json against Node's resolution algorithm right after
 * packing.
 *
 * Used as the electron-builder `afterPack` hook. It can also be run by hand:
 *   node build-helpers/verify-asar-dependencies.js path/to/app.asar
 */
const fs = require('node:fs');
const path = require('node:path');

function readAsarHeader(asarPath) {
  const fd = fs.openSync(asarPath, 'r');
  try {
    const sizeBuf = Buffer.alloc(8);
    fs.readSync(fd, sizeBuf, 0, 8, 0);
    const headerSize = sizeBuf.readUInt32LE(4);
    const headerBuf = Buffer.alloc(headerSize);
    fs.readSync(fd, headerBuf, 0, headerSize, 8);
    const jsonSize = headerBuf.readInt32LE(4);
    const header = JSON.parse(headerBuf.toString('utf8', 8, 8 + jsonSize));
    return { header, dataOffset: 8 + headerSize };
  } finally {
    fs.closeSync(fd);
  }
}

function collectFiles(node, prefix, out) {
  for (const [name, entry] of Object.entries(node.files || {})) {
    const filePath = prefix ? `${prefix}/${name}` : name;
    if (entry.files) {
      collectFiles(entry, filePath, out);
    } else if (!entry.link) {
      out.set(filePath, entry);
    }
  }
  return out;
}

function readFileFromAsar(asarPath, dataOffset, filePath, entry) {
  if (entry.unpacked) {
    return fs.readFileSync(path.join(`${asarPath}.unpacked`, filePath), 'utf8');
  }
  const fd = fs.openSync(asarPath, 'r');
  try {
    const buf = Buffer.alloc(entry.size);
    fs.readSync(fd, buf, 0, entry.size, dataOffset + Number(entry.offset));
    return buf.toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}

// `node_modules/foo/package.json` or `node_modules/@scope/foo/package.json`,
// at any nesting depth, but not package.json files nested inside a package.
const PACKAGE_JSON_RE =
  /(?:^|\/)node_modules\/(?:@[^/]+\/)?[^/]+\/package\.json$/;

function canResolve(packageDirs, fromDir, dep) {
  let dir = fromDir;
  for (;;) {
    if (path.posix.basename(dir) !== 'node_modules') {
      const candidate = dir
        ? `${dir}/node_modules/${dep}`
        : `node_modules/${dep}`;
      if (packageDirs.has(candidate)) {
        return true;
      }
    }
    if (dir === '') {
      return false;
    }
    const parent = path.posix.dirname(dir);
    dir = parent === '.' ? '' : parent;
  }
}

function findMissingDependencies(asarPath) {
  const { header, dataOffset } = readAsarHeader(asarPath);
  const files = collectFiles(header, '', new Map());

  const manifests = [...files.keys()].filter(
    file => file === 'package.json' || PACKAGE_JSON_RE.test(file),
  );
  const packageDirs = new Set(
    manifests.map(file => path.posix.dirname(file)).filter(dir => dir !== '.'),
  );

  const missing = [];
  for (const manifest of manifests) {
    const pkgDir =
      path.posix.dirname(manifest) === '.' ? '' : path.posix.dirname(manifest);
    let pkg = {};
    try {
      pkg = JSON.parse(
        readFileFromAsar(asarPath, dataOffset, manifest, files.get(manifest)),
      );
    } catch {
      // Not valid JSON (fixtures, templates): nothing to resolve.
    }
    const optional = new Set(Object.keys(pkg.optionalDependencies || {}));
    for (const dep of Object.keys(pkg.dependencies || {})) {
      if (!optional.has(dep) && !canResolve(packageDirs, pkgDir, dep)) {
        missing.push({ from: pkgDir || '(app)', dep });
      }
    }
  }
  return { missing, packageCount: packageDirs.size };
}

function verify(asarPath) {
  const { missing, packageCount } = findMissingDependencies(asarPath);
  if (missing.length > 0) {
    const lines = missing.map(m => `  - ${m.dep} (required by ${m.from})`);
    const hint =
      'The packaged app would fail with "Cannot find module". ' +
      'Check the "cannot find path for dependency" warnings above.';
    throw new Error(
      `app.asar is missing runtime dependencies:\n${lines.join('\n')}\n${hint}`,
    );
  }
  // eslint-disable-next-line no-console
  console.log(
    `  • verified app.asar dependencies  packages=${packageCount} file=${asarPath}`,
  );
}

function resourcesDir(context) {
  const { electronPlatformName, appOutDir, packager } = context;
  if (electronPlatformName === 'darwin' || electronPlatformName === 'mas') {
    return path.join(
      appOutDir,
      `${packager.appInfo.productFilename}.app`,
      'Contents',
      'Resources',
    );
  }
  return path.join(appOutDir, 'resources');
}

exports.default = async function verifyAsarDependencies(context) {
  verify(path.join(resourcesDir(context), 'app.asar'));
};

if (require.main === module) {
  const asarPath = process.argv[2];
  if (asarPath) {
    try {
      verify(path.resolve(asarPath));
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  } else {
    console.error(
      'Usage: node build-helpers/verify-asar-dependencies.js <app.asar>',
    );
    process.exitCode = 2;
  }
}
