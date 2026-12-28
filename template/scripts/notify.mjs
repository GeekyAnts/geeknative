import { randomUUID } from 'node:crypto'
import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { initializeApp, cert, getApps } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { getMessaging } from 'firebase-admin/messaging'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ACTIVE_DAYS = 30
const BATCH = 500

export function installsCollection(id) {
  const slug = id.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
  return `${slug}_data`
}

export function serviceAccountPath() {
  if (process.env.GOOGLE_APPLICATION_CREDENTIALS) return process.env.GOOGLE_APPLICATION_CREDENTIALS
  return path.join(root, '.firebase', 'service-account.json')
}

function appJson() {
  return JSON.parse(readFileSync(path.join(root, 'contracts', 'app.json'), 'utf8'))
}

function appId() {
  return appJson().id
}

export function projectPlatforms() {
  const allowed = ['ios', 'android', 'web']
  const platforms = appJson().platforms
  const listed = Array.isArray(platforms) ? allowed.filter((platform) => platforms.includes(platform)) : []
  return listed.length ? listed : allowed
}

export function openFirestore() {
  const credentials = serviceAccountPath()
  if (!existsSync(credentials)) {
    throw new Error(`Missing Firebase service account at ${credentials}. Open admin and connect Firebase.`)
  }
  if (getApps().length === 0) {
    initializeApp({ credential: cert(JSON.parse(readFileSync(credentials, 'utf8'))) })
  }
  return getFirestore()
}

export async function listInstalls() {
  const firestore = openFirestore()
  const snapshot = await firestore.collection(installsCollection(appId())).get()
  return snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }))
}

export async function pruneInstalls() {
  const cutoff = Date.now() - ACTIVE_DAYS * 24 * 60 * 60 * 1000
  const installs = await listInstalls()
  const stale = installs.filter((install) => !install.updatedAt || install.updatedAt.toMillis() < cutoff)
  await deleteTokens(stale.map((install) => install.id))
  return stale.length
}

export function connectionStatus() {
  const platforms = projectPlatforms()
  const credentials = serviceAccountPath()
  if (!existsSync(credentials)) return { connected: false, projectId: null, platforms }
  const projectId = JSON.parse(readFileSync(credentials, 'utf8')).project_id ?? null
  return { connected: true, projectId, platforms }
}

export async function listMessages() {
  const firestore = openFirestore()
  const snapshot = await firestore.collection(messageCollection()).orderBy('createdAt', 'desc').limit(500).get()
  return snapshot.docs.map((doc) => ({ id: doc.id, ...publicMessage(doc.data()) }))
}

export async function sendNotification({ title, body, platform, token, user, tokens, id, kind, route, routeParams }) {
  const messageId = id || randomUUID()
  const messageKind = kind || 'push'
  const createdAt = new Date().toISOString()
  const cutoff = Timestamp.fromDate(new Date(Date.now() - ACTIVE_DAYS * 24 * 60 * 60 * 1000))
  const chosen = Array.isArray(tokens) ? new Set(tokens) : null
  const targets = (await listInstalls()).filter((install) => {
    if (install.enabled !== true) return false
    if (install.updatedAt && install.updatedAt.toMillis() < cutoff.toMillis()) return false
    if (chosen) return chosen.has(install.token)
    if (platform && install.platform !== platform) return false
    if (token && install.token !== token) return false
    if (user && install.userId !== user) return false
    return typeof install.token === 'string' && install.token.length > 0
  })
  const dead = []
  const results = []
  let sent = 0
  for (let start = 0; start < targets.length; start += BATCH) {
    const batch = targets.slice(start, start + BATCH)
    const result = await getMessaging().sendEachForMulticast({
      tokens: batch.map((install) => install.token),
      data: {
        id: messageId,
        kind: messageKind,
        title,
        body,
        route: route || '',
        routeParams: JSON.stringify(routeParams || {}),
        createdAt,
      },
      notification: { title, body },
    })
    sent += result.successCount
    result.responses.forEach((response, index) => {
      const install = batch[index]
      const code = response.error?.code ?? ''
      if (!response.success && (code.endsWith('registration-token-not-registered') || code.endsWith('invalid-registration-token'))) {
        dead.push(install.token)
      }
      results.push({
        platform: install.platform || '',
        deviceLabel: install.deviceLabel || '',
        ok: response.success,
        error: response.success ? '' : (response.error?.message || 'Delivery was not accepted'),
      })
    })
  }
  await deleteTokens(dead)
  const failed = targets.length - sent
  const record = {
    title,
    body,
    audience: chosen ? 'selected' : (token ? 'device' : (platform || 'everyone')),
    targeted: targets.length,
    sent,
    failed,
    removed: dead.length,
    status: targets.length === 0 || sent === 0 ? 'failed' : (failed === 0 ? 'delivered' : 'partial'),
    createdAt: Timestamp.now(),
    results,
  }
  const saved = await openFirestore().collection(messageCollection()).add(record)
  return { id: saved.id, matched: targets.length, sent, failed, removed: dead.length, status: record.status, results }
}

function messageCollection() {
  return `${installsCollection(appId())}_messages`
}

function publicMessage(data) {
  return {
    ...data,
    createdAt: data.createdAt?.toDate?.()?.toISOString?.() ?? null,
  }
}

async function deleteTokens(tokens) {
  if (tokens.length === 0) return
  const firestore = openFirestore()
  const collection = installsCollection(appId())
  for (let start = 0; start < tokens.length; start += BATCH) {
    const batch = firestore.batch()
    for (const id of tokens.slice(start, start + BATCH)) batch.delete(firestore.collection(collection).doc(id))
    await batch.commit()
  }
}

function valueAfter(list, flag) {
  const index = list.indexOf(flag)
  return index === -1 ? undefined : list[index + 1]
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  const prune = args.includes('--prune')
  const positional = args.filter((arg, index) => !arg.startsWith('--') && !['--platform', '--token', '--user'].includes(args[index - 1]))
  try {
    if (prune) {
      const count = await pruneInstalls()
      console.log(`Pruned ${count} inactive install${count === 1 ? '' : 's'}.`)
    } else if (!positional[0] || !positional[1]) {
      console.error('Usage: node scripts/notify.mjs "Title" "Body" [--platform android|ios|web] [--token TOKEN] [--user USER_ID]')
      console.error('       node scripts/notify.mjs --prune')
      process.exit(1)
    } else {
      const result = await sendNotification({
        title: positional[0],
        body: positional[1],
        platform: valueAfter(args, '--platform'),
        token: valueAfter(args, '--token'),
        user: valueAfter(args, '--user'),
      })
      console.log(result.matched === 0 ? 'No matching installs.' : `Sent ${result.sent} of ${result.matched}.`)
      if (result.removed) console.log(`Removed ${result.removed} unregistered token${result.removed === 1 ? '' : 's'}.`)
    }
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}
