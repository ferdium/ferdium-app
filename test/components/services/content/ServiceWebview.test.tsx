import type ServiceWebviewClass from '../../../../src/components/services/content/ServiceWebview';

type Listener = (...args: any[]) => void;

type MockWebviewElement = {
  addEventListener: jest.Mock;
  blur: jest.Mock;
  emit: (eventName: string) => void;
  focus: jest.Mock;
  getTitle: jest.Mock;
  listenerCount: (eventName: string) => number;
  removeEventListener: jest.Mock;
};

function mockCreateDebugLogger() {
  return jest.fn();
}

function mockObserver<T>(component: T): T {
  return component;
}

function createMockWebviewElement(): MockWebviewElement {
  const listeners = new Map<string, Listener[]>();

  return {
    addEventListener: jest.fn((eventName: string, listener: Listener) => {
      const eventListeners = listeners.get(eventName) ?? [];
      eventListeners.push(listener);
      listeners.set(eventName, eventListeners);
    }),
    blur: jest.fn(),
    emit(eventName: string) {
      for (const listener of listeners.get(eventName) ?? []) listener();
    },
    focus: jest.fn(),
    getTitle: jest.fn(() => 'Page Title'),
    listenerCount(eventName: string) {
      return listeners.get(eventName)?.length ?? 0;
    },
    removeEventListener: jest.fn((eventName: string, listener: Listener) => {
      const eventListeners = listeners.get(eventName) ?? [];
      listeners.set(
        eventName,
        eventListeners.filter(currentListener => currentListener !== listener),
      );
    }),
  };
}

function createMockWebview(view: MockWebviewElement) {
  return { view };
}

function createProps() {
  const service = {
    _webview: null,
    dialogTitle: '',
    id: 'service-a',
    isActive: false,
    name: 'Service A',
  };

  return {
    detachService: jest.fn(),
    isSpellcheckerEnabled: false,
    service,
    setWebviewReference: jest.fn(),
  };
}

jest.mock('mobx-react', () => ({
  observer: mockObserver,
}));
jest.mock('react-electron-web-view', () => 'webview');
jest.mock('../../../../src/preload-safe-debug', () => mockCreateDebugLogger);

const ServiceWebview = jest.requireActual<
  typeof import('../../../../src/components/services/content/ServiceWebview')
>('../../../../src/components/services/content/ServiceWebview').default;

function mountServiceWebview(isActive: boolean) {
  const props = createProps();
  props.service.isActive = isActive;
  const component = new ServiceWebview(props as any) as ServiceWebviewClass;
  const view = createMockWebviewElement();
  component._setWebview(createMockWebview(view) as any);

  return { component, view };
}

describe('ServiceWebview', () => {
  it('moves webview listeners from old webview to replacement webview', () => {
    const component = new ServiceWebview(
      createProps() as any,
    ) as ServiceWebviewClass;
    const firstView = createMockWebviewElement();
    const secondView = createMockWebviewElement();

    component._setWebview(createMockWebview(firstView) as any);
    component._setWebview(createMockWebview(secondView) as any);

    expect(firstView.listenerCount('console-message')).toBe(0);
    expect(firstView.listenerCount('did-navigate')).toBe(0);
    expect(firstView.listenerCount('did-stop-loading')).toBe(0);
    expect(secondView.listenerCount('console-message')).toBe(1);
    expect(secondView.listenerCount('did-navigate')).toBe(1);
    expect(secondView.listenerCount('did-stop-loading')).toBe(1);
  });

  it('does not duplicate listeners when the same webview is set twice', () => {
    const component = new ServiceWebview(
      createProps() as any,
    ) as ServiceWebviewClass;
    const view = createMockWebviewElement();
    const webview = createMockWebview(view);

    component._setWebview(webview as any);
    component._setWebview(webview as any);

    expect(view.listenerCount('console-message')).toBe(1);
    expect(view.listenerCount('did-navigate')).toBe(1);
    expect(view.listenerCount('did-stop-loading')).toBe(1);
  });

  it('removes listeners and detaches service on unmount', () => {
    const props = createProps();
    const component = new ServiceWebview(props as any) as ServiceWebviewClass;
    const view = createMockWebviewElement();

    component._setWebview(createMockWebview(view) as any);
    component.componentWillUnmount();

    expect(view.listenerCount('console-message')).toBe(0);
    expect(view.listenerCount('did-navigate')).toBe(0);
    expect(view.listenerCount('did-stop-loading')).toBe(0);
    expect(props.detachService).toHaveBeenCalledWith({
      service: props.service,
    });
  });

  it('cancels a pending did-attach update on unmount', () => {
    jest.useFakeTimers();
    const props = createProps();
    const component = new ServiceWebview(props as any) as ServiceWebviewClass;

    component.handleDidAttach();
    component.componentWillUnmount();
    jest.runOnlyPendingTimers();

    expect(props.setWebviewReference).not.toHaveBeenCalled();
    jest.useRealTimers();
  });

  describe('refocus on did-stop-loading', () => {
    it('refocuses the active service after every page load', () => {
      const { view } = mountServiceWebview(true);

      view.emit('did-navigate');
      view.emit('did-stop-loading');
      expect(view.blur).toHaveBeenCalledTimes(1);
      expect(view.focus).toHaveBeenCalledTimes(1);

      view.emit('did-navigate');
      view.emit('did-stop-loading');
      expect(view.blur).toHaveBeenCalledTimes(2);
      expect(view.focus).toHaveBeenCalledTimes(2);
    });

    it('does not refocus after an in-page navigation', () => {
      const { view } = mountServiceWebview(true);

      view.emit('did-navigate');
      view.emit('did-stop-loading');
      view.blur.mockClear();
      view.focus.mockClear();

      // Electron emits no `did-navigate` for `history.replaceState()`.
      view.emit('did-stop-loading');

      expect(view.blur).not.toHaveBeenCalled();
      expect(view.focus).not.toHaveBeenCalled();
    });

    it('does not refocus an inactive service', () => {
      const { view } = mountServiceWebview(false);

      view.emit('did-navigate');
      view.emit('did-stop-loading');

      expect(view.blur).not.toHaveBeenCalled();
      expect(view.focus).not.toHaveBeenCalled();
    });

    it('does not carry a pending refocus over to a replacement webview', () => {
      const { component, view } = mountServiceWebview(true);
      const replacement = createMockWebviewElement();

      view.emit('did-navigate');
      component._setWebview(createMockWebview(replacement) as any);
      replacement.emit('did-stop-loading');

      expect(replacement.blur).not.toHaveBeenCalled();
      expect(replacement.focus).not.toHaveBeenCalled();
    });
  });
});
