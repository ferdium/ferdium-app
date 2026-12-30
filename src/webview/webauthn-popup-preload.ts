/**
 * Minimal preload for popup windows (e.g. Google auth popups) on Linux.
 * Injects the WebAuthn page script into the main world via webFrame
 * and exposes the electronWebAuthn IPC bridge via contextBridge.
 *
 * This runs in popup BrowserWindows opened by setWindowOpenHandler with
 * { action: 'allow' } -- these windows don't get the recipe preload.
 */
import { contextBridge, ipcRenderer, webFrame } from 'electron';

// These popups are sandboxed, and a sandboxed preload cannot require npm
// modules, so the page script comes from the main process. It has to be
// synchronous: the script must be in place before any page script runs.
const webauthnPageScript: string = ipcRenderer.sendSync('webauthn:pageScript');

// Expose the IPC bridge so the page script can route WebAuthn calls to main process.
contextBridge.exposeInMainWorld('electronWebAuthn', {
  create: (options: any) => ipcRenderer.invoke('webauthn:create', options),
  get: (options: any) => ipcRenderer.invoke('webauthn:get', options),
  hasCredentials: (rpId: string) =>
    ipcRenderer.invoke('webauthn:hasCredentials', rpId),
});

// Run the page script in the main world, before any page JS. Not via a
// <script> element: a page's Content-Security-Policy can block inline scripts.
// Must come after the bridge above, which the script looks for.
webFrame.executeJavaScript(webauthnPageScript);
