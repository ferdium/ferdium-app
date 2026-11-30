import { getCurrentWebContents } from '@electron/remote';
import { ContextMenuBuilder } from './contextMenuBuilder';

const webContents = getCurrentWebContents();

export default async function setupContextMenu(
  isSpellcheckEnabled: () => void,
  getDefaultSpellcheckerLanguage: () => void,
  getSpellcheckerLanguage: () => void,
  getSearchEngine: () => void,
  getClipboardNotifications: () => void,
  getEnableTranslator: () => void,
  getTranslatorEngine: () => void,
  getTranslatorLanguage: () => void,
) {
  function attachContextMenu(contents: Electron.WebContents) {
    const contextMenuBuilder = new ContextMenuBuilder(contents);

    contents.on('context-menu', async (_e, props) => {
      // The originating frame enables native macOS AutoFill in Electron menus.
      const menu = await contextMenuBuilder.buildMenuForElement(
        {
          ...props,
          searchEngine: getSearchEngine(),
          clipboardNotifications: getClipboardNotifications(),
          enableTranslator: getEnableTranslator(),
          translatorEngine: getTranslatorEngine(),
          translatorLanguage: getTranslatorLanguage(),
        },
        // @ts-expect-error Expected 1 arguments, but got 4.
        isSpellcheckEnabled(),
        getDefaultSpellcheckerLanguage(),
        getSpellcheckerLanguage(),
      );

      if (!menu) return;

      if (props.frame) {
        menu.popup({ frame: props.frame });
      } else {
        menu.popup();
      }
    });
  }

  attachContextMenu(webContents);
  // Popups the service opens (window.open with features) do not run this
  // preload, so give them the service's context menu from here.
  webContents.on('did-create-window', child =>
    attachContextMenu(child.webContents),
  );
}
