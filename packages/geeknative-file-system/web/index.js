/**
 * Host plugin for `geeknative_file_system`. One function, same JSON envelope as a native module.
 * Node (tests and server rendering) stores document and cache on disk under a temp directory.
 * A browser stores them in the origin private file system. Bundle is null on both.
 * The `node:` imports are indirect so a browser bundle does not try to include them.
 * @param {string} method
 * @param {string} payloadJson
 * @returns {Promise<string>}
 */
export async function fileSystemPlugin(method, payloadJson) {
  /** @type {Record<string, unknown>} */
  let payload = {}
  try {
    payload = payloadJson ? JSON.parse(payloadJson) : {}
  } catch {
    return err('invalid_argument', 'Payload is not JSON')
  }
  try {
    switch (method) {
      case 'get_paths':
        return ok(paths())
      case 'get_disk_space':
        return ok(await diskSpace())
      case 'file_create':
        await createFile(payload)
        return ok(null)
      case 'file_write':
        await writeFile(payload)
        return ok(null)
      case 'file_read_text':
        return ok(decodeText(await readBytes(requireUri(payload), 'file')))
      case 'file_read_bytes':
        return ok(encodeBase64(await readBytes(requireUri(payload), 'file')))
      case 'file_delete':
        await remove(requireUri(payload), 'file')
        return ok(null)
      case 'file_info':
        return ok(await info(requireUri(payload), 'file', payload.md5 === true))
      case 'file_copy':
        await transfer(payload, 'file', false)
        return ok(null)
      case 'file_move':
        await transfer(payload, 'file', true)
        return ok(null)
      case 'file_rename':
        await rename(payload, 'file')
        return ok(null)
      case 'directory_create':
        await createDirectory(payload)
        return ok(null)
      case 'directory_delete':
        await remove(requireUri(payload), 'directory')
        return ok(null)
      case 'directory_list':
        return ok(await list(requireUri(payload)))
      case 'directory_info':
        return ok(await info(requireUri(payload), 'directory', false))
      case 'directory_copy':
        await transfer(payload, 'directory', false)
        return ok(null)
      case 'directory_move':
        await transfer(payload, 'directory', true)
        return ok(null)
      case 'directory_rename':
        await rename(payload, 'directory')
        return ok(null)
      default:
        return err('method_not_found', `Unknown file_system method '${method}'`)
    }
  } catch (error) {
    if (error instanceof Coded) return err(error.code, error.message)
    const code = /** @type {{ code?: string }} */ (error).code
    if (code === 'ENOENT') return err('not_found', 'Path does not exist')
    if (code === 'EEXIST') return err('already_exists', 'Path already exists')
    if (code === 'ENOTDIR') return err('not_a_directory', 'Path is not a directory')
    if (code === 'EISDIR') return err('not_a_file', 'Path is a directory')
    const message = error instanceof Error ? error.message : 'File system request failed'
    return err('io_error', message)
  }
}

const DOCUMENT = 'file:///geeknative/document'
const CACHE = 'file:///geeknative/cache'

class Coded extends Error {
  /** @param {string} code @param {string} message */
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

function paths() {
  return { document: DOCUMENT, cache: CACHE, bundle: null }
}

async function diskSpace() {
  if (onNode()) return { available: null, total: null }
  const estimate = globalThis.navigator?.storage?.estimate
  if (!estimate) return { available: null, total: null }
  try {
    const { quota, usage } = await globalThis.navigator.storage.estimate()
    if (typeof quota !== 'number') return { available: null, total: null }
    return { available: Math.max(0, quota - (usage || 0)), total: quota }
  } catch {
    return { available: null, total: null }
  }
}

function onNode() {
  return globalThis.process?.release?.name === 'node'
}

/** @param {Record<string, unknown>} payload */
function requireUri(payload) {
  if (typeof payload.uri !== 'string' || !payload.uri) {
    throw new Coded('invalid_argument', 'uri must be a file:// path')
  }
  return payload.uri
}

/** @param {string} uri */
function locate(uri) {
  if (!uri.startsWith('file://')) throw new Coded('invalid_argument', 'URI must be a file:// path')
  const normalized = normalize(uri)
  for (const [kind, root] of /** @type {const} */ ([['document', DOCUMENT], ['cache', CACHE]])) {
    if (normalized === root) return { kind, segments: /** @type {string[]} */ ([]), uri: normalized }
    if (normalized.startsWith(`${root}/`)) {
      return { kind, segments: normalized.slice(root.length + 1).split('/'), uri: normalized }
    }
  }
  throw new Coded('path_escapes_root', 'Path is outside document and cache')
}

/** @param {Record<string, unknown>} payload */
async function createFile(payload) {
  const located = locate(requireUri(payload))
  if (located.segments.length === 0) throw new Coded('not_a_file', 'Path is a directory')
  const store = await backend()
  await store.createFile(located, payload.overwrite === true, payload.intermediates === true)
}

/** @param {Record<string, unknown>} payload */
async function writeFile(payload) {
  const hasText = typeof payload.text === 'string'
  const hasBase64 = typeof payload.base64 === 'string'
  if (hasText === hasBase64) throw new Coded('invalid_argument', 'file_write needs exactly one of text or base64')
  const bytes = hasText ? encodeText(/** @type {string} */ (payload.text)) : decodeBase64(/** @type {string} */ (payload.base64))
  const located = locate(requireUri(payload))
  await (await backend()).writeFile(located, bytes)
}

/** @param {string} uri @param {'file' | 'directory'} kind */
async function readBytes(uri, kind) {
  const located = locate(uri)
  return (await backend()).readFile(located, kind)
}

/** @param {string} uri @param {'file' | 'directory'} kind */
async function remove(uri, kind) {
  const located = locate(uri)
  if (kind === 'directory' && located.segments.length === 0) {
    throw new Coded('invalid_argument', 'Cannot delete a storage root')
  }
  await (await backend()).remove(located, kind)
}

/**
 * @param {string} uri
 * @param {'file' | 'directory'} kind
 * @param {boolean} withMd5
 */
async function info(uri, kind, withMd5) {
  const located = locate(uri)
  return (await backend()).info(located, kind, withMd5)
}

/** @param {Record<string, unknown>} payload */
async function createDirectory(payload) {
  const located = locate(requireUri(payload))
  await (await backend()).createDirectory(located, payload.overwrite === true, payload.intermediates === true)
}

/** @param {string} uri */
async function list(uri) {
  const located = locate(uri)
  return (await backend()).list(located)
}

/**
 * @param {Record<string, unknown>} payload
 * @param {'file' | 'directory'} kind
 * @param {boolean} move
 */
async function transfer(payload, kind, move) {
  const from = typeof payload.from === 'string' ? payload.from : ''
  const to = typeof payload.to === 'string' ? payload.to : ''
  if (!from || !to) throw new Coded('invalid_argument', 'from and to must be file:// paths')
  const source = locate(from)
  const destination = locate(to)
  if (kind === 'file' && (source.segments.length === 0 || destination.segments.length === 0)) {
    throw new Coded('not_a_file', 'Path is a directory')
  }
  if (kind === 'directory' && destination.segments.length === 0) {
    throw new Coded('invalid_argument', 'Cannot replace a storage root')
  }
  if (sameOrInside(source, destination)) throw new Coded('io_error', 'Cannot copy a path into itself')
  await (await backend()).transfer(source, destination, kind, move)
}

/**
 * @param {Record<string, unknown>} payload
 * @param {'file' | 'directory'} kind
 */
async function rename(payload, kind) {
  const located = locate(requireUri(payload))
  const name = payload.name
  if (typeof name !== 'string' || !isSingleSegment(name)) {
    throw new Coded('invalid_argument', 'name must be a single path segment')
  }
  if (located.segments.length === 0) throw new Coded('invalid_argument', 'Cannot rename a storage root')
  const destination = {
    kind: located.kind,
    segments: [...located.segments.slice(0, -1), name],
    uri: normalize(`${dirname(located.uri)}/${name}`),
  }
  await (await backend()).transfer(located, destination, kind, true)
}

/** @param {string} name */
function isSingleSegment(name) {
  return name !== '' && name !== '.' && name !== '..' && !name.includes('/') && !name.includes('\\')
}

/**
 * @param {{ kind: string, segments: string[] }} source
 * @param {{ kind: string, segments: string[] }} destination
 */
function sameOrInside(source, destination) {
  if (source.kind !== destination.kind) return false
  if (destination.segments.length < source.segments.length) return false
  return source.segments.every((segment, index) => destination.segments[index] === segment)
}

/** @returns {Promise<Store>} */
async function backend() {
  if (onNode()) return nodeStore()
  if (globalThis.navigator?.storage?.getDirectory) return opfsStore()
  throw new Coded('io_error', 'File system is not available')
}

/**
 * @typedef {{
 *   createFile: (located: Located, overwrite: boolean, intermediates: boolean) => Promise<void>,
 *   writeFile: (located: Located, bytes: Uint8Array) => Promise<void>,
 *   readFile: (located: Located, kind: 'file' | 'directory') => Promise<Uint8Array>,
 *   remove: (located: Located, kind: 'file' | 'directory') => Promise<void>,
 *   info: (located: Located, kind: 'file' | 'directory', withMd5: boolean) => Promise<Record<string, unknown>>,
 *   createDirectory: (located: Located, overwrite: boolean, intermediates: boolean) => Promise<void>,
 *   list: (located: Located) => Promise<{ uri: string, name: string, kind: string }[]>,
 *   transfer: (source: Located, destination: Located, kind: 'file' | 'directory', move: boolean) => Promise<void>,
 * }} Store
 */

/**
 * @typedef {{ kind: string, segments: string[], uri: string }} Located
 */

/** @type {Promise<{ fs: typeof import('node:fs/promises'), path: typeof import('node:path'), os: typeof import('node:os') }> | undefined} */
let nodeModulesPromise
/** @type {string | undefined} */
let nodeRootDir

function loadNodeModules() {
  if (!nodeModulesPromise) {
    const dynamicImport = new Function('specifier', 'return import(specifier)')
    nodeModulesPromise = Promise.all([
      dynamicImport('node:fs/promises'),
      dynamicImport('node:path'),
      dynamicImport('node:os'),
    ]).then(([fs, path, os]) => ({ fs, path, os }))
  }
  return nodeModulesPromise
}

async function nodeRoot() {
  if (nodeRootDir) return nodeRootDir
  const { fs, path, os } = await loadNodeModules()
  const root = path.join(os.tmpdir(), 'geeknative-file-system', Math.random().toString(16).slice(2))
  await fs.mkdir(path.join(root, 'document'), { recursive: true })
  await fs.mkdir(path.join(root, 'cache'), { recursive: true })
  nodeRootDir = root
  return root
}

/** @returns {Promise<Store>} */
async function nodeStore() {
  const { fs, path } = await loadNodeModules()
  const root = await nodeRoot()

  /** @param {Located} located */
  async function fullPath(located) {
    const base = await fs.realpath(path.join(root, located.kind))
    const target = path.resolve(base, ...located.segments)
    if (target !== base && !target.startsWith(base + path.sep)) {
      throw new Coded('path_escapes_root', 'Path is outside document and cache')
    }
    return { base, target }
  }

  /** @param {string} target */
  async function guarded(base, target) {
    try {
      const real = await fs.realpath(target)
      if (real !== base && !real.startsWith(base + path.sep)) {
        throw new Coded('path_escapes_root', 'Path is outside document and cache')
      }
    } catch (error) {
      if (/** @type {{ code?: string }} */ (error).code !== 'ENOENT') throw error
    }
  }

  return {
    async createFile(located, overwrite, intermediates) {
      const { base, target } = await fullPath(located)
      await guarded(base, target)
      const current = await statOrNull(fs, target)
      if (current?.isDirectory()) throw new Coded('not_a_file', 'Path is a directory')
      if (current && !overwrite) throw new Coded('already_exists', 'Path already exists')
      if (current && overwrite) {
        await fs.writeFile(target, new Uint8Array())
        return
      }
      const parent = path.dirname(target)
      if (intermediates) await fs.mkdir(parent, { recursive: true })
      else await assertDirectory(fs, parent)
      await fs.writeFile(target, new Uint8Array(), { flag: 'wx' })
    },
    async writeFile(located, bytes) {
      const { base, target } = await fullPath(located)
      await guarded(base, target)
      const current = await statOrNull(fs, target)
      if (!current) throw new Coded('not_found', 'Path does not exist')
      if (current.isDirectory()) throw new Coded('not_a_file', 'Path is a directory')
      await fs.writeFile(target, bytes)
    },
    async readFile(located) {
      const { base, target } = await fullPath(located)
      await guarded(base, target)
      const current = await statOrNull(fs, target)
      if (!current) throw new Coded('not_found', 'Path does not exist')
      if (current.isDirectory()) throw new Coded('not_a_file', 'Path is a directory')
      return new Uint8Array(await fs.readFile(target))
    },
    async remove(located, kind) {
      const { base, target } = await fullPath(located)
      await guarded(base, target)
      const current = await statOrNull(fs, target)
      if (!current) throw new Coded('not_found', 'Path does not exist')
      if (kind === 'file') {
        if (current.isDirectory()) throw new Coded('not_a_file', 'Path is a directory')
        await fs.unlink(target)
        return
      }
      if (!current.isDirectory()) throw new Coded('not_a_directory', 'Path is not a directory')
      await fs.rm(target, { recursive: true })
    },
    async info(located, kind, withMd5) {
      const { base, target } = await fullPath(located)
      await guarded(base, target)
      const current = await statOrNull(fs, target)
      if (!current) return emptyInfo(located.uri)
      if (kind === 'file' && current.isDirectory()) throw new Coded('not_a_file', 'Path is a directory')
      if (kind === 'directory' && !current.isDirectory()) throw new Coded('not_a_directory', 'Path is not a directory')
      const digest = withMd5 && current.isFile() ? md5Hex(new Uint8Array(await fs.readFile(target))) : null
      return {
        exists: true,
        uri: located.uri,
        size: current.isFile() ? current.size : null,
        modification_time: current.mtimeMs / 1000,
        creation_time: (current.birthtimeMs || current.mtimeMs) / 1000,
        md5: digest,
      }
    },
    async createDirectory(located, overwrite, intermediates) {
      const { base, target } = await fullPath(located)
      await guarded(base, target)
      const current = await statOrNull(fs, target)
      if (current && !current.isDirectory()) throw new Coded('not_a_directory', 'Path is not a directory')
      if (current && !overwrite) throw new Coded('already_exists', 'Path already exists')
      if (current) return
      if (!intermediates) await assertDirectory(fs, path.dirname(target))
      await fs.mkdir(target, { recursive: intermediates })
    },
    async list(located) {
      const { base, target } = await fullPath(located)
      await guarded(base, target)
      const current = await statOrNull(fs, target)
      if (!current) throw new Coded('not_found', 'Path does not exist')
      if (!current.isDirectory()) throw new Coded('not_a_directory', 'Path is not a directory')
      const names = await fs.readdir(target)
      /** @type {{ uri: string, name: string, kind: string }[]} */
      const entries = []
      for (const name of names) {
        const child = await fs.stat(path.join(target, name))
        entries.push({
          uri: childUri(located.uri, name),
          name,
          kind: child.isDirectory() ? 'directory' : 'file',
        })
      }
      entries.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
      return entries
    },
    async transfer(source, destination, kind, move) {
      const from = await fullPath(source)
      const to = await fullPath(destination)
      await guarded(from.base, from.target)
      await guarded(to.base, to.target)
      const sourceStat = await statOrNull(fs, from.target)
      if (!sourceStat) throw new Coded('not_found', 'Path does not exist')
      if (kind === 'file' && sourceStat.isDirectory()) throw new Coded('not_a_file', 'Path is a directory')
      if (kind === 'directory' && !sourceStat.isDirectory()) throw new Coded('not_a_directory', 'Path is not a directory')
      if (await statOrNull(fs, to.target)) throw new Coded('already_exists', 'Path already exists')
      await assertDirectory(fs, path.dirname(to.target))
      if (move) {
        try {
          await fs.rename(from.target, to.target)
          return
        } catch (error) {
          if (/** @type {{ code?: string }} */ (error).code !== 'EXDEV') throw error
        }
      }
      await fs.cp(from.target, to.target, { recursive: kind === 'directory' })
      if (move) await fs.rm(from.target, { recursive: true })
    },
  }
}

/**
 * @param {typeof import('node:fs/promises')} fs
 * @param {string} target
 */
async function statOrNull(fs, target) {
  try {
    return await fs.stat(target)
  } catch (error) {
    if (/** @type {{ code?: string }} */ (error).code === 'ENOENT') return null
    throw error
  }
}

/**
 * @param {typeof import('node:fs/promises')} fs
 * @param {string} target
 */
async function assertDirectory(fs, target) {
  const current = await statOrNull(fs, target)
  if (!current) throw new Coded('not_found', 'Parent directory does not exist')
  if (!current.isDirectory()) throw new Coded('not_a_directory', 'Path is not a directory')
}

/** @returns {Promise<Store>} */
async function opfsStore() {
  const root = await globalThis.navigator.storage.getDirectory()
  await root.getDirectoryHandle('document', { create: true })
  await root.getDirectoryHandle('cache', { create: true })

  /**
   * @param {Located} located
   * @param {boolean} create
   * @param {boolean} file
   */
  async function handle(located, create, file) {
    let directory = await root.getDirectoryHandle(located.kind, { create: true })
    const segments = file ? located.segments.slice(0, -1) : located.segments
    for (const segment of segments) {
      try {
        directory = await directory.getDirectoryHandle(segment, { create })
      } catch (error) {
        throw mapOpfs(error, 'directory')
      }
    }
    if (!file) return directory
    if (located.segments.length === 0) throw new Coded('not_a_file', 'Path is a directory')
    const name = located.segments[located.segments.length - 1]
    try {
      return await directory.getFileHandle(name, { create })
    } catch (error) {
      throw mapOpfs(error, 'file')
    }
  }

  return {
    async createFile(located, overwrite, intermediates) {
      const parent = /** @type {FileSystemDirectoryHandle} */ (
        await handle(
          { kind: located.kind, segments: located.segments.slice(0, -1), uri: dirname(located.uri) },
          intermediates,
          false,
        )
      )
      const name = located.segments[located.segments.length - 1]
      const existing = await existingHandle(parent, name)
      if (existing?.kind === 'directory') throw new Coded('not_a_file', 'Path is a directory')
      if (existing && !overwrite) throw new Coded('already_exists', 'Path already exists')
      const file = await parent.getFileHandle(name, { create: true })
      const writable = await file.createWritable()
      await writable.write(new Uint8Array())
      await writable.close()
    },
    async writeFile(located, bytes) {
      const file = /** @type {FileSystemFileHandle} */ (await handle(located, false, true))
      const writable = await file.createWritable()
      await writable.write(bytes)
      await writable.close()
    },
    async readFile(located) {
      const file = /** @type {FileSystemFileHandle} */ (await handle(located, false, true))
      const blob = await file.getFile()
      return new Uint8Array(await blob.arrayBuffer())
    },
    async remove(located, kind) {
      if (located.segments.length === 0) throw new Coded('invalid_argument', 'Cannot delete a storage root')
      const parentLocated = {
        kind: located.kind,
        segments: located.segments.slice(0, -1),
        uri: dirname(located.uri),
      }
      const parent = /** @type {FileSystemDirectoryHandle} */ (await handle(parentLocated, false, false))
      const name = located.segments[located.segments.length - 1]
      const existing = await existingHandle(parent, name)
      if (!existing) throw new Coded('not_found', 'Path does not exist')
      if (kind === 'file' && existing.kind === 'directory') throw new Coded('not_a_file', 'Path is a directory')
      if (kind === 'directory' && existing.kind === 'file') throw new Coded('not_a_directory', 'Path is not a directory')
      await parent.removeEntry(name, { recursive: kind === 'directory' })
    },
    async info(located, kind, withMd5) {
      const parentSegments = located.segments.slice(0, -1)
      let parent
      try {
        parent = /** @type {FileSystemDirectoryHandle} */ (
          await handle({ kind: located.kind, segments: parentSegments, uri: dirname(located.uri) }, false, false)
        )
      } catch (error) {
        if (error instanceof Coded && error.code === 'not_found') return emptyInfo(located.uri)
        throw error
      }
      if (located.segments.length === 0) {
        if (kind === 'file') throw new Coded('not_a_file', 'Path is a directory')
        return { exists: true, uri: located.uri, size: null, modification_time: null, creation_time: null, md5: null }
      }
      const name = located.segments[located.segments.length - 1]
      const existing = await existingHandle(parent, name)
      if (!existing) return emptyInfo(located.uri)
      if (kind === 'file' && existing.kind === 'directory') throw new Coded('not_a_file', 'Path is a directory')
      if (kind === 'directory' && existing.kind === 'file') throw new Coded('not_a_directory', 'Path is not a directory')
      if (existing.kind === 'directory') {
        return { exists: true, uri: located.uri, size: null, modification_time: null, creation_time: null, md5: null }
      }
      const blob = await /** @type {FileSystemFileHandle} */ (existing).getFile()
      const bytes = new Uint8Array(await blob.arrayBuffer())
      return {
        exists: true,
        uri: located.uri,
        size: blob.size,
        modification_time: blob.lastModified / 1000,
        creation_time: blob.lastModified / 1000,
        md5: withMd5 ? md5Hex(bytes) : null,
      }
    },
    async createDirectory(located, overwrite, intermediates) {
      if (located.segments.length === 0) {
        if (!overwrite) throw new Coded('already_exists', 'Path already exists')
        return
      }
      const parent = /** @type {FileSystemDirectoryHandle} */ (
        await handle(
          { kind: located.kind, segments: located.segments.slice(0, -1), uri: dirname(located.uri) },
          intermediates,
          false,
        )
      )
      const name = located.segments[located.segments.length - 1]
      const existing = await existingHandle(parent, name)
      if (existing?.kind === 'file') throw new Coded('not_a_directory', 'Path is not a directory')
      if (existing && !overwrite) throw new Coded('already_exists', 'Path already exists')
      if (existing) return
      await parent.getDirectoryHandle(name, { create: true })
    },
    async list(located) {
      const directory = /** @type {FileSystemDirectoryHandle} */ (await handle(located, false, false))
      /** @type {{ uri: string, name: string, kind: string }[]} */
      const entries = []
      for await (const [name, child] of directory.entries()) {
        entries.push({ uri: childUri(located.uri, name), name, kind: child.kind === 'directory' ? 'directory' : 'file' })
      }
      entries.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
      return entries
    },
    async transfer(source, destination, kind, move) {
      const sourceHandle = await handle(source, false, kind === 'file')
      if (kind === 'file' && /** @type {FileSystemHandle} */ (sourceHandle).kind === 'directory') {
        throw new Coded('not_a_file', 'Path is a directory')
      }
      const parent = /** @type {FileSystemDirectoryHandle} */ (
        await handle(
          { kind: destination.kind, segments: destination.segments.slice(0, -1), uri: dirname(destination.uri) },
          false,
          false,
        )
      )
      const name = destination.segments[destination.segments.length - 1]
      if (await existingHandle(parent, name)) throw new Coded('already_exists', 'Path already exists')
      if (kind === 'file') {
        const bytes = new Uint8Array(await (await /** @type {FileSystemFileHandle} */ (sourceHandle).getFile()).arrayBuffer())
        const file = await parent.getFileHandle(name, { create: true })
        const writable = await file.createWritable()
        await writable.write(bytes)
        await writable.close()
      } else {
        const copyDir = async (/** @type {FileSystemDirectoryHandle} */ from, /** @type {FileSystemDirectoryHandle} */ into) => {
          for await (const [childName, child] of from.entries()) {
            if (child.kind === 'directory') {
              const next = await into.getDirectoryHandle(childName, { create: true })
              await copyDir(/** @type {FileSystemDirectoryHandle} */ (child), next)
            } else {
              const bytes = new Uint8Array(await (await /** @type {FileSystemFileHandle} */ (child).getFile()).arrayBuffer())
              const file = await into.getFileHandle(childName, { create: true })
              const writable = await file.createWritable()
              await writable.write(bytes)
              await writable.close()
            }
          }
        }
        const created = await parent.getDirectoryHandle(name, { create: true })
        await copyDir(/** @type {FileSystemDirectoryHandle} */ (sourceHandle), created)
      }
      if (move) await this.remove(source, kind)
    },
  }
}

/**
 * @param {FileSystemDirectoryHandle} directory
 * @param {string} name
 */
async function existingHandle(directory, name) {
  try {
    return await directory.getDirectoryHandle(name)
  } catch (error) {
    if (/** @type {{ name?: string }} */ (error).name !== 'TypeMismatchError') {
      if (/** @type {{ name?: string }} */ (error).name === 'NotFoundError') {
        try {
          return await directory.getFileHandle(name)
        } catch (fileError) {
          if (/** @type {{ name?: string }} */ (fileError).name === 'NotFoundError') return null
          throw fileError
        }
      }
      throw error
    }
  }
  try {
    return await directory.getFileHandle(name)
  } catch (error) {
    if (/** @type {{ name?: string }} */ (error).name === 'NotFoundError') return null
    throw error
  }
}

/** @param {unknown} error @param {'file' | 'directory'} expected */
function mapOpfs(error, expected) {
  const name = /** @type {{ name?: string }} */ (error).name
  if (name === 'NotFoundError') {
    return new Coded('not_found', expected === 'directory' ? 'Parent directory does not exist' : 'Path does not exist')
  }
  if (name === 'TypeMismatchError') {
    return new Coded(expected === 'file' ? 'not_a_file' : 'not_a_directory', expected === 'file' ? 'Path is a directory' : 'Path is not a directory')
  }
  return error
}

/** @param {string} uri */
function emptyInfo(uri) {
  return { exists: false, uri, size: null, modification_time: null, creation_time: null, md5: null }
}

/** @param {string} parent @param {string} name */
function childUri(parent, name) {
  return normalize(`${parent.replace(/\/$/, '')}/${name}`)
}

/** @param {string} text */
function encodeText(text) {
  return new TextEncoder().encode(text)
}

/** @param {Uint8Array} bytes */
function decodeText(bytes) {
  return new TextDecoder().decode(bytes)
}

/** @param {string} value */
function decodeBase64(value) {
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw new Coded('invalid_argument', 'base64 is not valid')
  }
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(value, 'base64'))
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

/** @param {Uint8Array} bytes */
function encodeBase64(bytes) {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64')
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

/** @param {string} path */
function normalize(path) {
  const fileUri = path.startsWith('file://')
  const rest = fileUri ? path.slice('file://'.length) : path
  const absolute = rest.startsWith('/')
  /** @type {string[]} */
  const parts = []
  for (const segment of rest.split('/')) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') {
      if (parts.length === 0 && !absolute) parts.push('..')
      else parts.pop()
      continue
    }
    parts.push(segment)
  }
  const body = parts.join('/')
  if (fileUri) return `file:///${body}`
  if (absolute) return `/${body}`
  return body || '.'
}

/** @param {string} path */
function dirname(path) {
  const normalized = normalize(path)
  const index = normalized.lastIndexOf('/')
  if (index < 0) return '.'
  const parent = normalized.slice(0, index)
  if (parent === 'file://') return 'file:///'
  return parent || '/'
}

/**
 * MD5 hex digest. Web Crypto does not offer MD5, so both Node and the browser share this.
 * @param {Uint8Array} bytes
 */
function md5Hex(bytes) {
  /** @param {number} q @param {number} a @param {number} b @param {number} x @param {number} s @param {number} t */
  function cmn(q, a, b, x, s, t) {
    const added = (((a + q) | 0) + ((x + t) | 0)) | 0
    return (((added << s) | (added >>> (32 - s))) + b) | 0
  }
  /** @param {number} a @param {number} b @param {number} c @param {number} d @param {number} x @param {number} s @param {number} t */
  const ff = (a, b, c, d, x, s, t) => cmn((b & c) | (~b & d), a, b, x, s, t)
  const gg = (a, b, c, d, x, s, t) => cmn((b & d) | (c & ~d), a, b, x, s, t)
  const hh = (a, b, c, d, x, s, t) => cmn(b ^ c ^ d, a, b, x, s, t)
  const ii = (a, b, c, d, x, s, t) => cmn(c ^ (b | ~d), a, b, x, s, t)
  const length = bytes.length
  const words = new Uint32Array((((length + 8) >>> 6) + 1) * 16)
  for (let index = 0; index < length; index += 1) words[index >> 2] |= bytes[index] << ((index % 4) * 8)
  words[length >> 2] |= 0x80 << ((length % 4) * 8)
  const bitLength = length * 8
  words[words.length - 2] = bitLength >>> 0
  words[words.length - 1] = Math.floor(bitLength / 0x100000000)
  let a = 1732584193
  let b = -271733879
  let c = -1732584194
  let d = 271733878
  for (let index = 0; index < words.length; index += 16) {
    const aa = a
    const bb = b
    const cc = c
    const dd = d
    a = ff(a, b, c, d, words[index], 7, -680876936)
    d = ff(d, a, b, c, words[index + 1], 12, -389564586)
    c = ff(c, d, a, b, words[index + 2], 17, 606105819)
    b = ff(b, c, d, a, words[index + 3], 22, -1044525330)
    a = ff(a, b, c, d, words[index + 4], 7, -176418897)
    d = ff(d, a, b, c, words[index + 5], 12, 1200080426)
    c = ff(c, d, a, b, words[index + 6], 17, -1473231341)
    b = ff(b, c, d, a, words[index + 7], 22, -45705983)
    a = ff(a, b, c, d, words[index + 8], 7, 1770035416)
    d = ff(d, a, b, c, words[index + 9], 12, -1958414417)
    c = ff(c, d, a, b, words[index + 10], 17, -42063)
    b = ff(b, c, d, a, words[index + 11], 22, -1990404162)
    a = ff(a, b, c, d, words[index + 12], 7, 1804603682)
    d = ff(d, a, b, c, words[index + 13], 12, -40341101)
    c = ff(c, d, a, b, words[index + 14], 17, -1502002290)
    b = ff(b, c, d, a, words[index + 15], 22, 1236535329)
    a = gg(a, b, c, d, words[index + 1], 5, -165796510)
    d = gg(d, a, b, c, words[index + 6], 9, -1069501632)
    c = gg(c, d, a, b, words[index + 11], 14, 643717713)
    b = gg(b, c, d, a, words[index], 20, -373897302)
    a = gg(a, b, c, d, words[index + 5], 5, -701558691)
    d = gg(d, a, b, c, words[index + 10], 9, 38016083)
    c = gg(c, d, a, b, words[index + 15], 14, -660478335)
    b = gg(b, c, d, a, words[index + 4], 20, -405537848)
    a = gg(a, b, c, d, words[index + 9], 5, 568446438)
    d = gg(d, a, b, c, words[index + 14], 9, -1019803690)
    c = gg(c, d, a, b, words[index + 3], 14, -187363961)
    b = gg(b, c, d, a, words[index + 8], 20, 1163531501)
    a = gg(a, b, c, d, words[index + 13], 5, -1444681467)
    d = gg(d, a, b, c, words[index + 2], 9, -51403784)
    c = gg(c, d, a, b, words[index + 7], 14, 1735328473)
    b = gg(b, c, d, a, words[index + 12], 20, -1926607734)
    a = hh(a, b, c, d, words[index + 5], 4, -378558)
    d = hh(d, a, b, c, words[index + 8], 11, -2022574463)
    c = hh(c, d, a, b, words[index + 11], 16, 1839030562)
    b = hh(b, c, d, a, words[index + 14], 23, -35309556)
    a = hh(a, b, c, d, words[index + 1], 4, -1530992060)
    d = hh(d, a, b, c, words[index + 4], 11, 1272893353)
    c = hh(c, d, a, b, words[index + 7], 16, -155497632)
    b = hh(b, c, d, a, words[index + 10], 23, -1094730640)
    a = hh(a, b, c, d, words[index + 13], 4, 681279174)
    d = hh(d, a, b, c, words[index], 11, -358537222)
    c = hh(c, d, a, b, words[index + 3], 16, -722521979)
    b = hh(b, c, d, a, words[index + 6], 23, 76029189)
    a = hh(a, b, c, d, words[index + 9], 4, -640364487)
    d = hh(d, a, b, c, words[index + 12], 11, -421815835)
    c = hh(c, d, a, b, words[index + 15], 16, 530742520)
    b = hh(b, c, d, a, words[index + 2], 23, -995338651)
    a = ii(a, b, c, d, words[index], 6, -198630844)
    d = ii(d, a, b, c, words[index + 7], 10, 1126891415)
    c = ii(c, d, a, b, words[index + 14], 15, -1416354905)
    b = ii(b, c, d, a, words[index + 5], 21, -57434055)
    a = ii(a, b, c, d, words[index + 12], 6, 1700485571)
    d = ii(d, a, b, c, words[index + 3], 10, -1894986606)
    c = ii(c, d, a, b, words[index + 10], 15, -1051523)
    b = ii(b, c, d, a, words[index + 1], 21, -2054922799)
    a = ii(a, b, c, d, words[index + 8], 6, 1873313359)
    d = ii(d, a, b, c, words[index + 15], 10, -30611744)
    c = ii(c, d, a, b, words[index + 6], 15, -1560198380)
    b = ii(b, c, d, a, words[index + 13], 21, 1309151649)
    a = ii(a, b, c, d, words[index + 4], 6, -145523070)
    d = ii(d, a, b, c, words[index + 11], 10, -1120210379)
    c = ii(c, d, a, b, words[index + 2], 15, 718787259)
    b = ii(b, c, d, a, words[index + 9], 21, -343485551)
    a = (a + aa) | 0
    b = (b + bb) | 0
    c = (c + cc) | 0
    d = (d + dd) | 0
  }
  const state = [a, b, c, d]
  let hex = ''
  for (const word of state) {
    for (let shift = 0; shift < 32; shift += 8) hex += ((word >>> shift) & 0xff).toString(16).padStart(2, '0')
  }
  return hex
}

/** @param {unknown} data */
function ok(data) {
  return JSON.stringify({ ok: true, data })
}

/** @param {string} code @param {string} message */
function err(code, message) {
  return JSON.stringify({ ok: false, code, message })
}
