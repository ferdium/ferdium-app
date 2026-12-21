import * as url_helpers from '../../src/helpers/url-helpers';

describe('url_helpers', () => {
  describe('isValidExternalURL', () => {
    describe('with string', () => {
      it('returns false for empty string', () => {
        const result = url_helpers.isValidExternalURL('');
        expect(result).toBe(false);
      });

      it('returns false for whitespace string', () => {
        const result = url_helpers.isValidExternalURL('  ');
        expect(result).toBe(false);
      });

      it('returns false for random string', () => {
        const result = url_helpers.isValidExternalURL('some random string');
        expect(result).toBe(false);
      });

      it('returns false for invalid url', () => {
        const result = url_helpers.isValidExternalURL('shttps://google');
        expect(result).toBe(false);
      });

      it('returns true for valid http url', () => {
        const result = url_helpers.isValidExternalURL('http://google');
        expect(result).toBe(true);
      });

      it('returns true for valid https url', () => {
        const result = url_helpers.isValidExternalURL('https://google');
        expect(result).toBe(true);
      });
    });

    describe('with URL', () => {
      // Note: not testing the invalid string urls - since the URL ctor itself will raise an error

      it('returns false for invalid url', () => {
        const result = url_helpers.isValidExternalURL(
          new URL('shttps://google'),
        );
        expect(result).toBe(false);
      });

      it('returns true for valid http url', () => {
        const result = url_helpers.isValidExternalURL(new URL('http://google'));
        expect(result).toBe(true);
      });

      it('returns true for valid https url', () => {
        const result = url_helpers.isValidExternalURL(
          new URL('https://google'),
        );
        expect(result).toBe(true);
      });
    });
  });

  describe('fixUrl', () => {
    it('handles with empty string', () => {
      const result = url_helpers.fixUrl('');
      expect(result).toEqual('');
    });

    it('handles with whitespace string', () => {
      const result = url_helpers.fixUrl('   ');
      expect(result).toEqual('   ');
    });

    it('handles with random string', () => {
      const result = url_helpers.fixUrl('some random string');
      expect(result).toEqual('some random string');
    });

    it('handles string starting with http://', () => {
      expect(url_helpers.fixUrl('http://some/random/url')).toEqual(
        'http://some/random/url',
      );
      expect(url_helpers.fixUrl('http://some//random//url')).toEqual(
        'http://some/random/url',
      );

      const gmailEmbeddedUrl =
        'https://www.google.com/url?q=https://github.com/ferdium/ferdium-app/issues/87&source=gmail';
      expect(url_helpers.fixUrl(gmailEmbeddedUrl)).toEqual(gmailEmbeddedUrl); // it should NOT remove the double-slash from the embedded url in the query string
    });

    it('handles string starting with https://', () => {
      expect(url_helpers.fixUrl('https://some/random/url')).toEqual(
        'https://some/random/url',
      );
      expect(url_helpers.fixUrl('https://some//random//url')).toEqual(
        'https://some/random/url',
      );
    });

    it('handles string starting with file://', () => {
      expect(url_helpers.fixUrl('file://some/random/url')).toEqual(
        'file://some/random/url',
      );
      expect(url_helpers.fixUrl('file://some//random//url')).toEqual(
        'file://some/random/url',
      );
    });
  });

  describe('isValidFileUrl', () => {
    it('returns false for empty string', () => {
      const result = url_helpers.isValidFileUrl('');
      expect(result).toBe(false);
    });

    it('returns false for whitespace string', () => {
      const result = url_helpers.isValidFileUrl('  ');
      expect(result).toBe(false);
    });

    it('returns false for random string', () => {
      const result = url_helpers.isValidFileUrl('some random string');
      expect(result).toBe(false);
    });

    it('returns false for invalid url', () => {
      const result = url_helpers.isValidFileUrl('sfile://google');
      expect(result).toBe(false);
    });

    it('returns true for valid file url', () => {
      const fileName =
        process.platform === 'win32' ? 'file:///c:\\' : 'file:///';
      const result = url_helpers.isValidFileUrl(fileName);
      expect(result).toBe(true);
    });
  });
  describe('parseOpenDeepLink', () => {
    it('returns undefined for a path that is not open', () => {
      expect(url_helpers.parseOpenDeepLink('service/abc-123')).toBeUndefined();
    });

    it('returns undefined when the url param is missing', () => {
      expect(url_helpers.parseOpenDeepLink('open')).toBeUndefined();
      expect(url_helpers.parseOpenDeepLink('open?foo=bar')).toBeUndefined();
    });

    it('returns the decoded target url', () => {
      const target = 'https://discord.com/channels/1/2/3';

      expect(
        url_helpers.parseOpenDeepLink(`open?url=${encodeURIComponent(target)}`),
      ).toBe(target);
    });

    it('accepts the slash the OS appends after the host', () => {
      const target = 'https://discord.com/channels/1/2/3';

      expect(
        url_helpers.parseOpenDeepLink(
          `open/?url=${encodeURIComponent(target)}`,
        ),
      ).toBe(target);
    });

    it('ignores a target url that is not http or https', () => {
      expect(
        url_helpers.parseOpenDeepLink(
          `open?url=${encodeURIComponent('file:///etc/passwd')}`,
        ),
      ).toBeUndefined();
    });
  });

  describe('isSameOrigin', () => {
    it('is true for two urls on the same origin', () => {
      expect(
        url_helpers.isSameOrigin(
          'https://discord.com/channels/1/2',
          'https://discord.com/app',
        ),
      ).toBe(true);
    });

    it('is false for a different host', () => {
      expect(
        url_helpers.isSameOrigin(
          'https://evil.example/x',
          'https://discord.com/app',
        ),
      ).toBe(false);
    });

    it('is false for a different scheme', () => {
      expect(
        url_helpers.isSameOrigin(
          'http://discord.com/x',
          'https://discord.com/app',
        ),
      ).toBe(false);
    });

    it('is false when either url is invalid', () => {
      expect(url_helpers.isSameOrigin('nope', 'https://discord.com/app')).toBe(
        false,
      );
    });
  });

  describe('spaNavigationScript', () => {
    it('pushes the path, query and hash into the page history', () => {
      expect(
        url_helpers.spaNavigationScript(
          'https://discord.com/channels/1/2?x=1#top',
        ),
      ).toContain('history.pushState(null, \'\', "/channels/1/2?x=1#top")');
    });

    it('dispatches popstate so the page router follows the new location', () => {
      expect(
        url_helpers.spaNavigationScript('https://discord.com/channels/1/2'),
      ).toContain("window.dispatchEvent(new PopStateEvent('popstate'))");
    });
  });
});
