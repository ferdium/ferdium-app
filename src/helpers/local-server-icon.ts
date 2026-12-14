type LocalServerInfo = {
  isLocal: boolean;
  origin?: string;
  token?: string;
};

/**
 * Icons served by the internal server are protected by a token in the query
 * string, so any URL that points at it has to carry one. The token is only
 * attached when the URL really targets the local server: an external icon must
 * never receive it.
 */
export const withLocalServerToken = (
  iconUrl: string | undefined,
  server: LocalServerInfo,
): string | undefined => {
  if (!iconUrl || !server.isLocal || !server.origin || !server.token) {
    return iconUrl;
  }

  try {
    const url = new URL(iconUrl);
    if (url.origin !== server.origin) return iconUrl;

    url.searchParams.set('token', server.token);

    return url.toString();
  } catch {
    return iconUrl;
  }
};
