/** geeknative-location 0.1.0. Web has no location API in this release. */

export const geekNativeLocationVersion = '0.1.0'

export class LocationException extends Error {
  readonly code = 'internal'

  constructor(message: string) {
    super(message)
    this.name = 'LocationException'
  }
}

/**
 * Foreground location is implemented for Android and iOS.
 * This release does not read the browser's geolocation.
 */
export function geekNativeLocation(): never {
  throw new LocationException('geeknative-location 0.1.0 does not support web. Use the Android or iOS SDK.')
}
