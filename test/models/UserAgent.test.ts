import UserAgent from '../../src/models/UserAgent';

function mockCreateDebugLogger() {
  return jest.fn();
}

jest.mock('../../src/preload-safe-debug', () => mockCreateDebugLogger);

type Listener = (...args: any[]) => void;

type MockWebview = {
  userAgent: string;
  getURL: jest.Mock;
  isLoading: jest.Mock;
  addEventListener: jest.Mock;
  emit: (eventName: string, ...args: any[]) => void;
  listenerCount: (eventName: string) => number;
  removeEventListener: jest.Mock;
};

function createMockWebview(): MockWebview {
  const listeners = new Map<string, Listener[]>();

  const webview: MockWebview = {
    userAgent: '',
    getURL: jest.fn(() => 'https://service.test'),
    isLoading: jest.fn(() => false),
    addEventListener: jest.fn((eventName: string, listener: Listener) => {
      const eventListeners = listeners.get(eventName) ?? [];
      eventListeners.push(listener);
      listeners.set(eventName, eventListeners);
    }),
    removeEventListener: jest.fn((eventName: string, listener: Listener) => {
      const eventListeners = listeners.get(eventName) ?? [];
      listeners.set(
        eventName,
        eventListeners.filter(currentListener => currentListener !== listener),
      );
    }),
    emit(eventName, ...args) {
      for (const listener of listeners.get(eventName) ?? []) {
        listener(...args);
      }
    },
    listenerCount(eventName) {
      return listeners.get(eventName)?.length ?? 0;
    },
  };

  return webview;
}

describe('UserAgent', () => {
  it('does not change UA on document commit or while a newer load is pending', () => {
    const userAgent = new UserAgent(() => 'Default Chrome/123.0.0.0 UA');
    const webview = createMockWebview();
    webview.getURL.mockReturnValue('https://accounts.google.com/login');
    webview.isLoading.mockReturnValue(true);
    userAgent.setWebviewReference(webview as any);

    webview.emit('did-navigate', { url: 'https://accounts.google.com/login' });
    webview.emit('did-stop-loading');

    expect(webview.userAgent).toBe('');
    expect(webview.getURL).not.toHaveBeenCalled();
  });

  it('applies chromeless UA only at idle and restores default using the current URL', () => {
    const userAgent = new UserAgent(() => 'Default Chrome/123.0.0.0 UA');
    const webview = createMockWebview();
    userAgent.setWebviewReference(webview as any);
    webview.getURL.mockReturnValue('https://accounts.google.com/login');

    webview.emit('did-stop-loading');
    expect(webview.userAgent).toBe('Default Chrome UA');

    webview.getURL.mockReturnValue('https://service.test/acs');
    webview.emit('did-stop-loading');
    expect(webview.userAgent).toBe('Default Chrome/123.0.0.0 UA');
  });

  it('does not write an unchanged effective UA', () => {
    const userAgent = new UserAgent(() => 'Default Chrome/123.0.0.0 UA');
    const webview = createMockWebview();
    webview.userAgent = userAgent.userAgent;
    const setter = jest.fn();
    Object.defineProperty(webview, 'userAgent', {
      get: () => userAgent.userAgent,
      set: setter,
    });
    userAgent.setWebviewReference(webview as any);

    webview.emit('did-stop-loading');
    webview.emit('did-stop-loading');

    expect(setter).not.toHaveBeenCalled();
  });

  it('preserves trimmed service preference over recipe and chromeless defaults', () => {
    const userAgent = new UserAgent(() => 'Recipe Chrome/123.0.0.0 UA');
    userAgent.userAgentPref = '  Service Chrome/456.0.0.0 UA  ';
    const webview = createMockWebview();
    webview.getURL.mockReturnValue('https://accounts.google.com/login');
    userAgent.setWebviewReference(webview as any);

    webview.emit('did-stop-loading');
    expect(webview.userAgent).toBe('Service Chrome/456.0.0.0 UA');

    userAgent.userAgentPref = '  ';
    webview.emit('did-stop-loading');
    expect(webview.userAgent).toBe('Recipe Chrome UA');
  });

  it('ignores a queued callback from a replaced or detached webview', () => {
    const userAgent = new UserAgent(() => 'Default UA');
    const firstWebview = createMockWebview();
    const secondWebview = createMockWebview();
    userAgent.setWebviewReference(firstWebview as any);
    const staleListener = firstWebview.addEventListener.mock.calls[0][1];

    userAgent.setWebviewReference(secondWebview as any);
    staleListener();
    expect(firstWebview.isLoading).not.toHaveBeenCalled();
    expect(secondWebview.userAgent).toBe('');

    userAgent.setWebviewReference(null);
    staleListener();
    expect(firstWebview.isLoading).not.toHaveBeenCalled();
  });

  it('moves loading listener from old webview to replacement webview', () => {
    const userAgent = new UserAgent(() => 'Default User Agent');
    const firstWebview = createMockWebview();
    const secondWebview = createMockWebview();

    userAgent.setWebviewReference(firstWebview as any);
    userAgent.setWebviewReference(secondWebview as any);

    expect(firstWebview.addEventListener).toHaveBeenCalledTimes(1);
    expect(firstWebview.removeEventListener).toHaveBeenCalledTimes(1);
    expect(firstWebview.removeEventListener).toHaveBeenCalledWith(
      'did-stop-loading',
      firstWebview.addEventListener.mock.calls[0][1],
    );
    expect(firstWebview.listenerCount('did-stop-loading')).toBe(0);
    expect(secondWebview.addEventListener).toHaveBeenCalledTimes(1);
    expect(secondWebview.listenerCount('did-stop-loading')).toBe(1);
  });

  it('does not attach duplicate listeners for the same webview', () => {
    const userAgent = new UserAgent(() => 'Default User Agent');
    const webview = createMockWebview();

    userAgent.setWebviewReference(webview as any);
    userAgent.setWebviewReference(webview as any);

    expect(webview.addEventListener).toHaveBeenCalledTimes(1);
    expect(webview.removeEventListener).not.toHaveBeenCalled();
    expect(webview.listenerCount('did-stop-loading')).toBe(1);
  });

  it('removes listener and clears reference on detach', () => {
    const userAgent = new UserAgent(() => 'Default User Agent');
    const webview = createMockWebview();

    userAgent.setWebviewReference(webview as any);
    userAgent.setWebviewReference(null);

    expect(webview.removeEventListener).toHaveBeenCalledWith(
      'did-stop-loading',
      webview.addEventListener.mock.calls[0][1],
    );
    expect(webview.listenerCount('did-stop-loading')).toBe(0);
    expect(userAgent.webview).toBeNull();
  });
});
