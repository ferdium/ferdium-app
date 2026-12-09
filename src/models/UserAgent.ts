import { action, computed, makeObservable, observable, observe } from 'mobx';

import type ElectronWebView from 'react-electron-web-view';
import defaultUserAgent from '../helpers/userAgent-helpers';

const debug = require('../preload-safe-debug')('Ferdium:UserAgent');

export default class UserAgent {
  _didStopLoadingListener = (): void => {};

  @observable.ref webview: ElectronWebView | null = null;

  @observable userAgentPref: string | null = null;

  @observable overrideUserAgent = (): string => '';

  constructor(overrideUserAgent: any = null) {
    makeObservable(this);

    if (typeof overrideUserAgent === 'function') {
      this.overrideUserAgent = overrideUserAgent;
    }

    observe(this, 'webview', change => {
      const { oldValue, newValue } = change;
      if (oldValue !== null) {
        this._removeWebviewEvents(oldValue);
      }
      if (newValue !== null) {
        this._addWebviewEvents(newValue);
      }
    });
  }

  @computed get defaultUserAgent(): string {
    const replacedUserAgent = this.overrideUserAgent();
    if (replacedUserAgent.length > 0) {
      return replacedUserAgent;
    }

    const globalPref = window['ferdium'].stores.settings.all.app.userAgentPref;
    if (typeof globalPref === 'string') {
      const trimmed = globalPref.trim();
      if (trimmed !== '') {
        return trimmed;
      }
    }
    return defaultUserAgent();
  }

  @computed get serviceUserAgentPref(): string | null {
    if (typeof this.userAgentPref === 'string') {
      const trimmed = this.userAgentPref.trim();
      if (trimmed !== '') {
        return trimmed;
      }
    }
    return null;
  }

  @computed get userAgentWithoutChromeVersion(): string {
    const withChrome = this.defaultUserAgent;
    return withChrome.replace(/Chrome\/[\d.]+/, 'Chrome');
  }

  @computed get userAgent(): string {
    return this.serviceUserAgentPref || this.defaultUserAgent;
  }

  @action setWebviewReference(webview: ElectronWebView | null): void {
    if (this.webview === webview) {
      return;
    }

    this.webview = webview;
  }

  @action _handleNavigate(url: string): void {
    const userAgent = url.startsWith('https://accounts.google.com')
      ? this.serviceUserAgentPref || this.userAgentWithoutChromeVersion
      : this.userAgent;

    if (this.webview && this.webview.userAgent !== userAgent) {
      debug('Setting user agent for url', url);
      this.webview.userAgent = userAgent;
    }
  }

  _addWebviewEvents(webview: ElectronWebView): void {
    debug('Adding event handlers');

    this._didStopLoadingListener = () => {
      // did-navigate fires while the document is still loading. Changing the UA
      // then makes Chromium reload it, interrupting auto-submitting SSO forms.
      // A newer navigation may have started before this event was delivered.
      if (this.webview === webview && !webview.isLoading()) {
        this._handleNavigate(webview.getURL());
      }
    };
    webview.addEventListener('did-stop-loading', this._didStopLoadingListener);
  }

  _removeWebviewEvents(webview: ElectronWebView): void {
    debug('Removing event handlers');

    webview.removeEventListener(
      'did-stop-loading',
      this._didStopLoadingListener,
    );
  }
}
