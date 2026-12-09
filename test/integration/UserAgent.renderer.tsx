import { ipcRenderer } from 'electron';
import { createRoot } from 'react-dom/client';
import ServiceWebview from '../../src/components/services/content/ServiceWebview';
import UserAgent from '../../src/models/UserAgent';

// Only synthetic loopback pages are loaded by this standalone Electron harness.
const config = JSON.parse(
  new URL(window.location.href).searchParams.get('config')!,
);
window['ferdium'] = {
  stores: {
    settings: { all: { app: { userAgentPref: config.globalUA ?? '' } } },
  },
} as any;
const model = new UserAgent();
model.userAgentPref = config.serviceUA ?? null;
const traces: unknown[] = [];
const writes: string[] = [];
const service: any = {
  id: 'synthetic-only',
  url: config.start,
  partition: 'user-agent-fixture',
  recipe: {},
  isActive: false,
  get userAgent() {
    return model.userAgent;
  },
};
const root = createRoot(document.querySelector('#root')!);

function setWebviewReference({ webview }: { webview: any }) {
  service._webview = webview;
  // Count writes while delegating to Electron's real property, not a mock setter.
  const descriptor = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(webview),
    'userAgent',
  )!;
  Object.defineProperty(webview, 'userAgent', {
    get: () => descriptor.get!.call(webview),
    set: value => {
      writes.push(value);
      descriptor.set!.call(webview, value);
    },
  });
  if (config.enabled) model.setWebviewReference(webview);
  webview.addEventListener('did-navigate', (event: any) => {
    traces.push({ event: 'did-navigate', url: event.url });
  });
  webview.addEventListener('did-fail-load', (event: any) => {
    traces.push({ event: 'did-fail-load', code: event.errorCode });
  });
  webview.addEventListener('did-stop-loading', () => {
    const url = webview.getURL();
    traces.push({ event: 'did-stop-loading', url, ua: webview.getUserAgent() });
    if (url.endsWith('/google')) {
      // Leave Google only after observing the idle chromeless transition.
      webview.executeJavaScript(
        `location.href = ${JSON.stringify(config.idp)}`,
      );
    } else if (url.endsWith('/done')) {
      setTimeout(() => {
        ipcRenderer.send('user-agent-result', {
          traces,
          writes,
          finalUA: webview.getUserAgent(),
          defaultUA: model.userAgent,
          googleUA:
            model.serviceUserAgentPref || model.userAgentWithoutChromeVersion,
        });
      }, 100);
    }
  });
}

root.render(
  <ServiceWebview
    service={service}
    stores={
      {
        settings: { app: { sandboxServices: true } },
        app: { sandboxServices: [] },
      } as any
    }
    isSpellcheckerEnabled={false}
    detachService={() => model.setWebviewReference(null)}
    setWebviewReference={setWebviewReference}
  />,
);
ipcRenderer.on('user-agent-cleanup', () => {
  root.unmount();
  ipcRenderer.send('user-agent-cleaned', { detached: model.webview === null });
});
window.addEventListener('error', event => {
  ipcRenderer.send(
    'user-agent-error',
    String(event.error?.stack ?? event.message),
  );
});
