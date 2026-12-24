/**
 * The file another app asked us to open. It is handed over here instead of in the route,
 * because every trip through a URL decodes it once more, and Android only grants access to
 * the exact original address.
 */
let pending: string | null = null;

export function setIncomingLink(uri: string) {
  pending = uri;
}

export function takeIncomingLink(): string | null {
  const uri = pending;
  pending = null;
  return uri;
}
