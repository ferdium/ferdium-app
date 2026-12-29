import { observable, runInAction } from 'mobx';

import {
  type DeepLinkContext,
  isWorkspaceReady,
  openUrlInService,
} from '../../src/helpers/deep-link-helpers';

const TARGET = 'https://discord.com/channels/1/2/3';

function buildService(id: string, overrides = {}) {
  return observable(
    {
      id,
      name: id,
      url: 'https://discord.com/app',
      isEnabled: true,
      isActive: false,
      isAttached: true,
      isFirstLoad: false,
      webview: {
        loadURL: jest.fn(() => Promise.resolve()),
        addEventListener: jest.fn(),
      },
      ...overrides,
    },
    { webview: false },
  );
}

function buildContext(services: ReturnType<typeof buildService>[]) {
  const state = observable(
    {
      services,
      servicesLoaded: true,
      workspacesLoaded: true,
      lastWorkspaceId: undefined as string | undefined,
      activeWorkspace: undefined as { id: string; ids: string[] } | undefined,
      workspaceIds: [] as string[],
      isSwitching: false,
    },
    { services: observable.ref },
  );
  const context: DeepLinkContext = {
    getServices: () => (state.servicesLoaded ? state.services : undefined),
    workspaces: {
      isReady: () =>
        state.workspacesLoaded &&
        !state.isSwitching &&
        (!state.lastWorkspaceId || !!state.activeWorkspace),
      getActiveServices: () =>
        state.activeWorkspace &&
        state.services.filter(s => state.activeWorkspace!.ids.includes(s.id)),
      deactivate: jest.fn(() =>
        runInAction(() => {
          state.activeWorkspace = undefined;
        }),
      ),
    },
    setActive: jest.fn(),
    confirm: jest.fn(() => Promise.resolve(true)),
    timeout: 50,
  };
  return { state, context };
}

const state = (overrides = {}) => ({
  isSwitching: false,
  lastId: 'w' as string | undefined,
  hasActive: false,
  isFetched: false,
  ids: ['w'],
  ...overrides,
});

describe('isWorkspaceReady', () => {
  it('is ready when no workspace has to be restored', () => {
    expect(isWorkspaceReady(state({ lastId: undefined }))).toBe(true);
  });

  it('is not ready while switching', () => {
    expect(
      isWorkspaceReady(state({ isSwitching: true, hasActive: true })),
    ).toBe(false);
  });

  it('waits for the saved workspace to be restored', () => {
    expect(isWorkspaceReady(state())).toBe(false);
    expect(isWorkspaceReady(state({ isFetched: true }))).toBe(false);
    expect(isWorkspaceReady(state({ hasActive: true }))).toBe(true);
  });

  it('stops waiting for a saved workspace that no longer exists', () => {
    expect(isWorkspaceReady(state({ isFetched: true, ids: [] }))).toBe(true);
  });
});

describe('openUrlInService', () => {
  it('loads the url in the matching service after confirmation', async () => {
    const service = buildService('a');
    const { context } = buildContext([service]);

    await openUrlInService(TARGET, context);

    expect(context.confirm).toHaveBeenCalledWith(TARGET, service);
    expect(context.setActive).toHaveBeenCalledWith('a');
    expect(service.webview.loadURL).toHaveBeenCalledWith(TARGET);
  });

  it('does nothing when the user declines', async () => {
    const service = buildService('a');
    const { context } = buildContext([service]);
    context.confirm = jest.fn(() => Promise.resolve(false));

    await openUrlInService(TARGET, context);

    expect(context.setActive).not.toHaveBeenCalled();
    expect(service.webview.loadURL).not.toHaveBeenCalled();
  });

  it('waits for services that have not loaded yet', async () => {
    const service = buildService('a');
    const { state, context } = buildContext([service]);
    state.servicesLoaded = false;

    const done = openUrlInService(TARGET, context);
    expect(context.setActive).not.toHaveBeenCalled();
    runInAction(() => {
      state.servicesLoaded = true;
    });
    await done;

    expect(service.webview.loadURL).toHaveBeenCalledWith(TARGET);
  });

  it('waits for the webview to finish its first load', async () => {
    const service = buildService('a', { isAttached: false, isFirstLoad: true });
    const { context } = buildContext([service]);

    const done = openUrlInService(TARGET, context);
    await Promise.resolve();
    await Promise.resolve();
    expect(service.webview.loadURL).not.toHaveBeenCalled();
    runInAction(() => {
      service.isAttached = true;
      service.isFirstLoad = false;
    });
    await done;

    expect(service.webview.loadURL).toHaveBeenCalledWith(TARGET);
  });

  it('waits for the last used workspace to be restored', async () => {
    const first = buildService('a');
    const second = buildService('b');
    const { state, context } = buildContext([first, second]);
    state.lastWorkspaceId = 'w';

    const done = openUrlInService(TARGET, context);
    runInAction(() => {
      state.activeWorkspace = { id: 'w', ids: ['b'] };
    });
    await done;

    expect(context.setActive).toHaveBeenCalledWith('b');
  });

  it('ignores disabled services', async () => {
    const disabled = buildService('a', { isEnabled: false });
    const enabled = buildService('b');
    const { context } = buildContext([disabled, enabled]);

    await openUrlInService(TARGET, context);

    expect(context.setActive).toHaveBeenCalledWith('b');
  });

  it('prefers the active service among the matches', async () => {
    const { context } = buildContext([
      buildService('a'),
      buildService('b', { isActive: true }),
    ]);

    await openUrlInService(TARGET, context);

    expect(context.setActive).toHaveBeenCalledWith('b');
  });

  it('leaves the workspace when it has no matching service', async () => {
    const { state, context } = buildContext([
      buildService('a'),
      buildService('b', { url: 'https://slack.com' }),
    ]);
    state.activeWorkspace = { id: 'w', ids: ['b'] };

    await openUrlInService(TARGET, context);

    expect(context.workspaces.deactivate).toHaveBeenCalled();
    expect(context.setActive).toHaveBeenCalledWith('a');
  });

  it('does nothing when no service matches', async () => {
    const { context } = buildContext([
      buildService('a', { url: 'https://slack.com' }),
    ]);

    await openUrlInService(TARGET, context);

    expect(context.confirm).not.toHaveBeenCalled();
    expect(context.setActive).not.toHaveBeenCalled();
  });

  it('gives up when the webview never becomes ready', async () => {
    const service = buildService('a', { isFirstLoad: true });
    const { context } = buildContext([service]);

    await openUrlInService(TARGET, context);

    expect(service.webview.loadURL).not.toHaveBeenCalled();
  });

  it('retries on dom-ready when the webview cannot load yet', async () => {
    const listeners: (() => void)[] = [];
    const loadURL = jest
      .fn(() => Promise.resolve())
      .mockImplementationOnce(() => {
        throw new Error('not attached');
      });
    const service = buildService('a', {
      webview: {
        loadURL,
        addEventListener: (_: string, listener: () => void) =>
          listeners.push(listener),
      },
    });
    const { context } = buildContext([service]);

    await openUrlInService(TARGET, context);
    listeners[0]();

    expect(loadURL).toHaveBeenCalledTimes(2);
    expect(loadURL).toHaveBeenLastCalledWith(TARGET);
  });

  it('swallows a rejected load', async () => {
    const service = buildService('a', {
      webview: {
        loadURL: jest.fn(() => Promise.reject(new Error('aborted'))),
        addEventListener: jest.fn(),
      },
    });
    const { context } = buildContext([service]);

    await expect(openUrlInService(TARGET, context)).resolves.toBeUndefined();
  });
});
