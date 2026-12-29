import { when } from 'mobx';

import { isSameOrigin } from './url-helpers';

interface DeepLinkWebview {
  loadURL: (url: string) => Promise<void>;
  addEventListener: (
    event: 'dom-ready',
    listener: () => void,
    options: { once: boolean },
  ) => void;
}

export interface DeepLinkService {
  id: string;
  name: string;
  url: string;
  isEnabled: boolean;
  isActive: boolean;
  isAttached: boolean;
  isFirstLoad: boolean;
  webview: DeepLinkWebview | null;
}

export interface DeepLinkContext {
  // undefined until the services have been fetched
  getServices: () => DeepLinkService[] | undefined;
  workspaces: {
    isReady: () => boolean;
    // undefined when no workspace is active
    getActiveServices: () => DeepLinkService[] | undefined;
    deactivate: () => void;
  };
  setActive: (serviceId: string) => void;
  confirm: (url: string, service: DeepLinkService) => Promise<boolean>;
  timeout: number;
}

export const isWorkspaceReady = (state: {
  isSwitching: boolean;
  lastId: string | undefined;
  hasActive: boolean;
  isFetched: boolean;
  ids: string[];
}): boolean => {
  if (state.isSwitching) return false;
  if (!state.lastId || state.hasActive) return true;
  return state.isFetched && !state.ids.includes(state.lastId);
};

const preferActive = (services: DeepLinkService[]) =>
  services.find(service => service.isActive) ?? services[0];

const ignoreRejection = () => {};

const load = (webview: DeepLinkWebview, url: string): void => {
  try {
    webview.loadURL(url).catch(ignoreRejection);
  } catch {
    // Electron throws synchronously until the webview reaches dom-ready
    webview.addEventListener(
      'dom-ready',
      () => {
        webview.loadURL(url).catch(ignoreRejection);
      },
      { once: true },
    );
  }
};

export const openUrlInService = async (
  url: string,
  context: DeepLinkContext,
): Promise<void> => {
  const { workspaces, timeout } = context;
  const until = (predicate: () => boolean) => when(predicate, { timeout });

  try {
    await until(() => !!context.getServices() && workspaces.isReady());

    const matches = context
      .getServices()!
      .filter(s => s.isEnabled && isSameOrigin(url, s.url));
    const inWorkspace = new Set(workspaces.getActiveServices()?.map(s => s.id));
    const preferred = preferActive(matches.filter(s => inWorkspace.has(s.id)));
    const service = preferred ?? preferActive(matches);
    if (!service || !(await context.confirm(url, service))) return;

    if (!preferred && workspaces.getActiveServices()) {
      workspaces.deactivate();
      await until(
        () => !workspaces.getActiveServices() && workspaces.isReady(),
      );
    }

    context.setActive(service.id);
    await until(
      () => service.isAttached && !service.isFirstLoad && !!service.webview,
    );
    load(service.webview!, url);
  } catch (error) {
    console.warn('Unable to open deep link url', error);
  }
};
