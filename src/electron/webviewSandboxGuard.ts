import { type WebContents, type WebPreferences, app } from 'electron';

const debug = require('../preload-safe-debug')('Ferdium:WebviewSandboxGuard');

// Limit respawns so a renderer that keeps coming back sandboxed cannot cause a reload loop.
const MAX_RESPAWNS = 2;

/**
 * Electron 44 starts one pre-warmed, sandboxed renderer process
 * (electron/electron#53116) and can hand it to the first <webview> guest that
 * needs a process, even though guests are not meant to use it. That renderer
 * cannot run the Node-enabled recipe preload ("Cannot destructure property
 * 'preloadScripts' of 'binding.startupData' as it is null"), so the service
 * never answers polls and never reports unread badges.
 *
 * When a guest that requires Node integration commits a navigation in a
 * sandboxed process, kill that renderer and reload. The spare is one-shot, so
 * the reload gets a normal non-sandboxed process.
 *
 * `ProcessMetric.sandboxed` is only reported on macOS and Windows; on Linux
 * this guard is a no-op.
 */
export default function guardWebviewRendererSandbox(
  contents: WebContents,
): void {
  let respawns = 0;

  contents.on('did-navigate', () => {
    // getLastWebPreferences() exists at runtime but is missing from Electron's
    // typings. If it ever disappears, the guard does nothing.
    const prefs = (
      contents as WebContents & {
        getLastWebPreferences?: () => WebPreferences | null;
      }
    ).getLastWebPreferences?.();
    if (!prefs?.nodeIntegration || prefs.sandbox) return;

    const pid = contents.getOSProcessId();
    const metric = app.getAppMetrics().find(m => m.pid === pid);
    if (metric?.sandboxed !== true) return;

    if (respawns >= MAX_RESPAWNS) {
      debug(
        `Webview ${contents.id} is still in a sandboxed renderer after ${respawns} respawns, giving up`,
      );
      return;
    }
    respawns += 1;

    debug(
      `Webview ${contents.id} committed in sandboxed renderer ${pid}, respawning (attempt ${respawns})`,
    );
    contents.once('render-process-gone', () => {
      if (!contents.isDestroyed()) contents.reload();
    });
    contents.forcefullyCrashRenderer();
  });
}
