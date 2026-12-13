import { withLocalServerToken } from '../../src/helpers/local-server-icon';

describe('withLocalServerToken', () => {
  const localServer = {
    isLocal: true,
    origin: 'http://localhost:46569',
    token: 'local-token',
  };

  it('adds the token to an icon served by the local server', () => {
    expect(
      withLocalServerToken(
        'http://localhost:46569/v1/icon/telegram.svg',
        localServer,
      ),
    ).toBe('http://localhost:46569/v1/icon/telegram.svg?token=local-token');
  });

  it('keeps query parameters that are already there', () => {
    expect(
      withLocalServerToken(
        'http://localhost:46569/v1/icon/telegram.svg?size=2',
        localServer,
      ),
    ).toBe(
      'http://localhost:46569/v1/icon/telegram.svg?size=2&token=local-token',
    );
  });

  it('never leaks the token to another origin', () => {
    const cdn =
      'https://cdn.jsdelivr.net/gh/ferdium/ferdium-recipes@main/recipes/telegram/icon.svg';

    expect(withLocalServerToken(cdn, localServer)).toBe(cdn);
  });

  it('does nothing for a remote server or a missing icon', () => {
    expect(
      withLocalServerToken('http://localhost:46569/v1/icon/telegram.svg', {
        ...localServer,
        isLocal: false,
      }),
    ).toBe('http://localhost:46569/v1/icon/telegram.svg');

    expect(withLocalServerToken(undefined, localServer)).toBeUndefined();
  });

  it('keeps an unparsable value untouched', () => {
    expect(withLocalServerToken('not a url', localServer)).toBe('not a url');
  });
});
