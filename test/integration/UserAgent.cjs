// Standalone integration runner: pnpm test:user-agent (requires a graphical session).
// Sequential windows deliberately isolate each synthetic login flow.
/* eslint-disable no-await-in-loop */
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const https = require('node:https');
const path = require('node:path');
const electron = require('electron');
const { build } = require('esbuild');

const root = path.resolve(__dirname, '../..');
const scratch = process.env.USER_AGENT_TEST_SCRATCH;

async function runElectron() {
  const { app, BrowserWindow, ipcMain } = electron;
  app.setPath('userData', path.join(scratch, 'profile'));
  app.setPath('sessionData', path.join(scratch, 'profile'));
  app.commandLine.appendSwitch(
    'host-resolver-rules',
    'MAP accounts.google.com 127.0.0.1, MAP service.test 127.0.0.1',
  );
  app.commandLine.appendSwitch('no-proxy-server');
  app.commandLine.appendSwitch('disable-background-networking');
  app.commandLine.appendSwitch('disable-component-update');
  app.on('window-all-closed', () => {});
  let port;
  const hosts = new Set(['accounts.google.com', 'service.test']);
  app.on('session-created', session => {
    session.setCertificateVerifyProc((request, callback) => {
      callback(hosts.has(request.hostname) ? 0 : -2);
    });
    session.webRequest.onBeforeRequest((details, callback) => {
      const url = new URL(details.url);
      callback({
        cancel: !(
          url.protocol === 'file:' ||
          (url.protocol === 'https:' &&
            hosts.has(url.hostname) &&
            Number(url.port) === port)
        ),
      });
    });
  });
  let requests = [];
  const results = [];
  const server = https.createServer(
    {
      key: fs.readFileSync(path.join(scratch, 'key.pem')),
      cert: fs.readFileSync(path.join(scratch, 'cert.pem')),
    },
    (request, response) => {
      let body = '';
      request.on('data', chunk => {
        body += chunk;
      });
      request.on('end', () => {
        requests.push({
          method: request.method,
          url: request.url,
          body,
          ua: request.headers['user-agent'],
        });
        response.setHeader('content-type', 'text/html');
        response.setHeader('cache-control', 'no-store');
        let content = '<p>synthetic done</p>';
        if (request.url === '/idp') {
          content = `<form action="https://service.test:${port}/acs" method="post"><input name="SAMLResponse" value="synthetic-not-an-assertion"></form><script>document.forms[0].submit()</script>`;
        } else if (request.url === '/acs') {
          content = `<form action="https://service.test:${port}/done" method="post"><input name="result" value="synthetic-accepted"></form><script>document.forms[0].submit()</script>`;
        }
        response.end(
          `<!doctype html><link rel="icon" href="data:,"><script>navigator.sendBeacon('/inline-ua', JSON.stringify({path:location.pathname,ua:navigator.userAgent}))</script>${content}`,
        );
      });
    },
  );
  try {
    await app.whenReady();
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    port = server.address().port;
    const cases = [
      { name: 'immediate-auto-post', enabled: true },
      { name: 'handler-disabled-control', enabled: false },
      { name: 'google-idle-then-auto-post', enabled: true, idle: true },
      {
        name: 'service-over-global',
        enabled: true,
        idle: true,
        serviceUA: 'Synthetic Service Chrome/456.0.0.0 UA',
        globalUA: 'Synthetic Global UA',
      },
      {
        name: 'global-preference',
        enabled: true,
        idle: true,
        globalUA: 'Synthetic Global Chrome/123.0.0.0 UA',
      },
    ];
    for (const config of cases) {
      requests = [];
      const win = new BrowserWindow({
        show: false,
        webPreferences: {
          webviewTag: true,
          nodeIntegration: true,
          contextIsolation: false,
          sandbox: false,
        },
      });
      const result = new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error(`Timed out: ${config.name}`)),
          20_000,
        );
        ipcMain.once('user-agent-result', (_event, data) => {
          clearTimeout(timer);
          resolve(data);
        });
        ipcMain.once('user-agent-error', (_event, error) => {
          clearTimeout(timer);
          reject(new Error(error));
        });
      });
      const idp = `https://accounts.google.com:${port}/idp`;
      await win.loadFile(path.join(scratch, 'index.html'), {
        query: {
          config: JSON.stringify({
            ...config,
            idp,
            start: config.idle
              ? `https://accounts.google.com:${port}/google`
              : idp,
          }),
        },
      });
      const data = await result;
      const documents = requests.filter(request =>
        ['/google', '/idp', '/acs', '/done'].includes(request.url),
      );
      const inline = requests
        .filter(request => request.url === '/inline-ua')
        .map(request => JSON.parse(request.body));
      results.push({ name: config.name, ...data, documents, inline });
      fs.writeFileSync(
        path.join(scratch, 'results.json'),
        JSON.stringify(results, null, 2),
      );
      const expected = [
        ['GET', '/idp', ''],
        ['POST', '/acs', 'SAMLResponse=synthetic-not-an-assertion'],
        ['POST', '/done', 'result=synthetic-accepted'],
      ];
      if (config.idle) expected.unshift(['GET', '/google', '']);
      assert.deepEqual(
        documents.map(request => [request.method, request.url, request.body]),
        expected,
        config.name,
      );
      assert.equal(
        data.finalUA,
        data.defaultUA,
        'default restored without reloading',
      );
      assert.equal(
        data.traces.some(trace => trace.event === 'did-fail-load'),
        false,
        'no aborted documents',
      );
      const changes =
        config.idle && !config.serviceUA ? [data.googleUA, data.defaultUA] : [];
      assert.deepEqual(
        data.writes,
        changes,
        'only changed UA written, at idle',
      );
      if (config.idle) {
        assert.equal(
          inline.find(page => page.path === '/google').ua,
          data.defaultUA,
          'first Google inline script precedes idle UA update',
        );
        assert.equal(
          inline.find(page => page.path === '/idp').ua,
          data.googleUA,
          'following Google inline script sees chromeless/custom UA',
        );
        assert.equal(
          documents.find(request => request.url === '/idp').ua,
          data.googleUA,
          'Google retains chromeless/custom UA',
        );
      }
      if (config.serviceUA)
        assert.equal(data.defaultUA, config.serviceUA, 'service beats global');
      if (config.globalUA && !config.serviceUA)
        assert.equal(
          data.defaultUA,
          config.globalUA,
          'global preference retained',
        );
      const cleaned = once(ipcMain, 'user-agent-cleaned');
      win.webContents.send('user-agent-cleanup');
      const [, cleanup] = await cleaned;
      assert.equal(cleanup.detached, true);
      win.destroy();
      ipcMain.removeAllListeners('user-agent-error');
      process.stdout.write(`PASS ${config.name}\n`);
    }
    app.exit(0);
  } catch (error) {
    fs.writeFileSync(
      path.join(scratch, 'failure.json'),
      JSON.stringify({ error: error.stack, results, requests }, null, 2),
    );
    process.stderr.write(`${error.stack}\n`);
    app.exit(1);
  } finally {
    server.close();
  }
}

async function run() {
  fs.mkdirSync(path.join(root, '.agents'), { recursive: true });
  const directory = fs.mkdtempSync(
    path.join(root, '.agents', 'user-agent-integration-'),
  );
  process.stdout.write(`Artifacts: ${directory}\n`);
  const cert = spawnSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      path.join(directory, 'key.pem'),
      '-out',
      path.join(directory, 'cert.pem'),
      '-days',
      '1',
      '-subj',
      '/CN=accounts.google.com',
    ],
    { encoding: 'utf8' },
  );
  assert.equal(cert.status, 0, cert.stderr);
  // Match ServiceWebview's preload path without loading any real recipe.
  const renderer = path.join(
    directory,
    'components/services/content/renderer.cjs',
  );
  fs.mkdirSync(path.join(directory, 'webview'), { recursive: true });
  fs.writeFileSync(path.join(directory, 'webview/recipe.js'), '');
  fs.writeFileSync(
    path.join(directory, 'index.html'),
    '<!doctype html><div id="root"></div><script>require("./components/services/content/renderer.cjs")</script>',
  );
  await build({
    entryPoints: [path.join(__dirname, 'UserAgent.renderer.tsx')],
    bundle: true,
    platform: 'node',
    packages: 'external',
    format: 'cjs',
    outfile: renderer,
  });
  const child = spawnSync(electron, [__filename], {
    cwd: root,
    env: { ...process.env, USER_AGENT_TEST_SCRATCH: directory },
    stdio: 'inherit',
    timeout: 120_000,
  });
  assert.equal(child.status, 0, `Electron regression failed; see ${directory}`);
}

if (process.versions.electron) {
  runElectron();
} else {
  run().catch(error => {
    process.stderr.write(`${error.stack}\n`);
    process.exitCode = 1;
  });
}
