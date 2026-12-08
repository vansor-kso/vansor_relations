import { getRequestToken } from '@nextcloud/auth'

/** Never send session credentials to a host or endpoint supplied by an outside URL. */
export function sameOriginUrl(value) {
  const url = new URL(value, window.location.href)
  if (url.origin !== window.location.origin || !['https:', 'http:'].includes(url.protocol)) throw new Error('The integration target must be on this Nextcloud server.')
  return url
}

/** Public Nextcloud APIs use the current session, CSRF token and same-origin URLs. */
export async function nativeFetch(url, options = {}) {
  options.signal?.throwIfAborted()
  return fetch(sameOriginUrl(url), {
    ...options, credentials: 'same-origin', cache: 'no-store', redirect: 'error',
    headers: { requesttoken: getRequestToken(), ...options.headers },
  })
}

export function positiveId(value) {
  if (typeof value !== 'number' && !(typeof value === 'string' && /^\d+$/.test(value))) throw new Error('Choose an existing item from the list.')
  const number = Number(value)
  if (!Number.isSafeInteger(number) || number < 1) throw new Error('Choose an existing item from the list.')
  return number
}
