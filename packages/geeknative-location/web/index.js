/**
 * Host plugin for `geeknative_location`. Returns the same JSON envelope as a native module.
 * @param {string} method
 * @param {string} payloadJson
 * @returns {Promise<string>}
 */
export async function locationPlugin(method, payloadJson) {
  void payloadJson
  return JSON.stringify({
    ok: false,
    code: 'unimplemented',
    message: `location method '${method}' is not implemented on Web`,
  })
}
