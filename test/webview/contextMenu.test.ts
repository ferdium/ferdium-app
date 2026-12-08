type ContextMenuHandler = (
  event: unknown,
  props: Electron.ContextMenuParams,
) => Promise<void>;

type DidCreateWindowHandler = (child: { webContents: unknown }) => void;

describe('service context menu', () => {
  let contextMenuHandler!: ContextMenuHandler;
  let didCreateWindowHandler!: DidCreateWindowHandler;
  let contextMenuBuilder!: jest.Mock;
  let buildMenuForElement!: jest.Mock;
  let popup!: jest.Mock;
  let setupContextMenu!: typeof import('../../src/webview/contextMenu').default;

  beforeEach(() => {
    jest.resetModules();

    popup = jest.fn();
    buildMenuForElement = jest.fn().mockResolvedValue({ popup });
    contextMenuBuilder = jest.fn().mockImplementation(() => ({
      buildMenuForElement,
    }));

    const on = jest.fn((eventName: string, handler: unknown) => {
      if (eventName === 'context-menu') {
        contextMenuHandler = handler as ContextMenuHandler;
      }
      if (eventName === 'did-create-window') {
        didCreateWindowHandler = handler as DidCreateWindowHandler;
      }
    });

    jest.doMock('@electron/remote', () => ({
      getCurrentWebContents: () => ({ on }),
    }));
    jest.doMock('../../src/webview/contextMenuBuilder', () => ({
      ContextMenuBuilder: contextMenuBuilder,
    }));

    setupContextMenu = jest.requireActual<
      typeof import('../../src/webview/contextMenu')
    >('../../src/webview/contextMenu').default;
  });

  afterEach(() => {
    jest.dontMock('@electron/remote');
    jest.dontMock('../../src/webview/contextMenuBuilder');
  });

  async function initializeContextMenu() {
    await setupContextMenu(
      jest.fn(),
      jest.fn(),
      jest.fn(),
      jest.fn(),
      jest.fn(),
      jest.fn(),
      jest.fn(),
      jest.fn(),
    );
  }

  it('associates the popup with the frame that invoked the context menu', async () => {
    await initializeContextMenu();
    const frame = {} as Electron.WebFrameMain;

    await contextMenuHandler({}, {
      frame,
      formControlType: 'input-password',
      isEditable: true,
    } as unknown as Electron.ContextMenuParams);

    expect(buildMenuForElement.mock.calls[0][0].frame).toBe(frame);
    expect(popup).toHaveBeenCalledWith({ frame });
  });

  it('falls back safely when Electron does not provide a frame', async () => {
    await initializeContextMenu();

    await contextMenuHandler({}, {
      frame: null,
    } as unknown as Electron.ContextMenuParams);

    expect(popup).toHaveBeenCalledWith();
  });

  it('gives popup windows opened by the service the same context menu', async () => {
    await initializeContextMenu();
    let popupContextMenuHandler!: ContextMenuHandler;
    const popupWebContents = {
      on: jest.fn((eventName: string, handler: ContextMenuHandler) => {
        if (eventName === 'context-menu') {
          popupContextMenuHandler = handler;
        }
      }),
    };

    didCreateWindowHandler({ webContents: popupWebContents });
    await popupContextMenuHandler({}, {
      frame: null,
      misspelledWord: 'teh',
    } as unknown as Electron.ContextMenuParams);

    expect(contextMenuBuilder).toHaveBeenLastCalledWith(popupWebContents);
    expect(buildMenuForElement.mock.calls[0][0].misspelledWord).toBe('teh');
    expect(popup).toHaveBeenCalled();
  });
});
