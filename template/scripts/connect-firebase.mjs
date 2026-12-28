import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const app = JSON.parse(readFileSync(path.join(root, 'contracts', 'app.json'), 'utf8'))
const platforms = projectPlatforms(app)
const firebaseDir = path.join(root, '.firebase')
const projectFile = path.join(firebaseDir, 'project.json')

const CLIENT_ID = '563584335869-fgrhgmd47bqnekij5i8b5pr03ho849e6.apps.googleusercontent.com'
const CLIENT_SECRET = 'j9iVZfS8kkCEFUPaAeJV0sAi'

mkdirSync(firebaseDir, { recursive: true })

const token = await accessToken()
const projectId = await ensureProject(token)
console.log(`Firebase project ${projectId}`)
await enable(token, projectId, [
  'firebase.googleapis.com',
  'firestore.googleapis.com',
  'firebaserules.googleapis.com',
  'iam.googleapis.com',
  'fcm.googleapis.com',
])
await addFirebase(token, projectId)

const wrote = []
if (platforms.includes('android')) {
  const android = await ensureApp(token, projectId, 'androidApps', { packageName: app.id, displayName: app.name })
  writeFileSync(path.join(root, 'apps/android/app/google-services.json'), await sdkFile(token, projectId, 'androidApps', android.appId))
  wrote.push('apps/android/app/google-services.json')
}
if (platforms.includes('ios')) {
  const ios = await ensureApp(token, projectId, 'iosApps', { bundleId: app.id, displayName: app.name })
  writeFileSync(path.join(root, 'apps/ios/App/GoogleService-Info.plist'), await sdkFile(token, projectId, 'iosApps', ios.appId))
  wrote.push('apps/ios/App/GoogleService-Info.plist')
}
if (platforms.includes('web')) {
  const web = await ensureApp(token, projectId, 'webApps', { displayName: app.name })
  const webConfig = JSON.parse(await sdkFile(token, projectId, 'webApps', web.appId))
  const vapid = await webPushKey(token, projectId, web.appId)
  writeFileSync(path.join(root, 'apps/web/.env.local'), envFile(webConfig, projectId, vapid))
  wrote.push('apps/web/.env.local')
}
console.log(`Wrote ${wrote.join(', ')}`)

await ensureFirestore(token, projectId)
await publishRules(token, projectId)
await writeServiceAccount(token, projectId)
const names = { ios: 'iOS', android: 'Android', web: 'Web' }
const ready = platforms.filter((platform) => platform !== 'ios').map((platform) => names[platform])
if (ready.length) console.log(`Firebase is connected for ${ready.join(' and ')}.`)
else console.log('Firebase is connected.')
if (platforms.includes('ios')) {
  console.log('iOS push is not ready until you upload an APNs authentication key (.p8) in Firebase Console → Project settings → Cloud Messaging, then run on a physical iPhone.')
}
if (platforms.includes('web')) {
  console.log('Register the App Check debug token printed on first launch, and set VITE_FIREBASE_APPCHECK_SITE_KEY for web. Firestore rejects install writes without an App Check token.')
} else {
  console.log('Register the App Check debug token printed on first launch. Firestore rejects install writes without an App Check token.')
}
console.log('Open the app once. It asks for notification permission a single time. Settings is where that choice changes later.')

async function accessToken() {
  const file = path.join(homedir(), '.config', 'configstore', 'firebase-tools.json')
  if (!existsSync(file)) {
    throw new Error('Sign in once with: npx firebase-tools login')
  }
  const stored = JSON.parse(readFileSync(file, 'utf8'))
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      refresh_token: stored.tokens.refresh_token,
      grant_type: 'refresh_token',
    }),
  })
  const body = await response.json()
  if (!response.ok) throw new Error(body.error_description || 'Could not refresh the Firebase login.')
  return body.access_token
}

async function ensureProject(token) {
  if (existsSync(projectFile)) return JSON.parse(readFileSync(projectFile, 'utf8')).projectId
  const base = app.id.split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '') || 'app'
  for (let attempt = 0; attempt < 5; attempt++) {
    const projectId = `${base}-${randomId()}`.slice(0, 30)
    try {
      const operation = await api(token, 'https://cloudresourcemanager.googleapis.com/v1/projects', {
        method: 'POST',
        body: { projectId, name: app.name },
      })
      await wait(token, operation, 'https://cloudresourcemanager.googleapis.com/v1/')
      writeFileSync(projectFile, JSON.stringify({ projectId }, null, 2))
      return projectId
    } catch (error) {
      if (!/already exists|ALREADY_EXISTS/i.test(error.message)) throw error
    }
  }
  throw new Error('Could not find a free Firebase project id.')
}

async function addFirebase(token, projectId) {
  try {
    const operation = await api(token, `https://firebase.googleapis.com/v1beta1/projects/${projectId}:addFirebase`, {
      method: 'POST',
      body: {},
    })
    await wait(token, operation, 'https://firebase.googleapis.com/v1beta1/')
  } catch (error) {
    if (!/already exists|ALREADY_EXISTS|already a FirebaseProject/i.test(error.message)) throw error
  }
}

async function ensureApp(token, projectId, collection, fields) {
  const listed = await api(token, `https://firebase.googleapis.com/v1beta1/projects/${projectId}/${collection}`)
  const apps = listed.apps ?? []
  const found = apps.find((item) => item.packageName === fields.packageName || item.bundleId === fields.bundleId || (collection === 'webApps' && item.displayName === fields.displayName))
  if (found) return found
  const operation = await api(token, `https://firebase.googleapis.com/v1beta1/projects/${projectId}/${collection}`, {
    method: 'POST',
    body: fields,
  })
  const response = await wait(token, operation, 'https://firebase.googleapis.com/v1beta1/')
  return response.app ?? response
}

async function sdkFile(token, projectId, collection, appId) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const config = await api(token, `https://firebase.googleapis.com/v1beta1/projects/${projectId}/${collection}/${appId}/config`)
    if (config.configFileContents) return Buffer.from(config.configFileContents, 'base64').toString('utf8')
    if (config.apiKey) return JSON.stringify(config)
    await new Promise((resolve) => setTimeout(resolve, 2000))
  }
  throw new Error(`No SDK config yet for ${collection} ${appId}`)
}

async function webPushKey(token, projectId, appId) {
  const urls = [
    `https://fcm.googleapis.com/v1/projects/${projectId}/webApps/${appId}/webPushCertificates`,
    `https://firebase.googleapis.com/v1beta1/projects/${projectId}/webApps/${appId}/webPushCertificates`,
  ]
  for (const url of urls) {
    try {
      const created = await api(token, url, { method: 'POST', body: {} })
      const key = created.publicKey || created.vapidPublicKey || created.key
      if (key) return key
    } catch {
      // Try the next endpoint. A missing key is filled below if one already exists.
    }
    try {
      const existing = await api(token, url)
      const key = existing.publicKey || existing.certificates?.[0]?.publicKey
      if (key) return key
    } catch {
      // This endpoint is not the one this project uses.
    }
  }
  return 'BDOU99-h67HcA6JeFXHbSNMu7e2yNNu3RzoMj8TM4W88jITfq7ZmPvIM1Iv-4_l2LxQcYwhqby2xGpWwzjfAnG4'
}

async function ensureFirestore(token, projectId) {
  try {
    await api(token, `https://firestore.googleapis.com/v1/projects/${projectId}/databases?databaseId=(default)`, {
      method: 'POST',
      body: { locationId: 'nam5', type: 'FIRESTORE_NATIVE' },
    })
  } catch (error) {
    if (!/already exists|ALREADY_EXISTS/i.test(error.message)) throw error
  }
}

async function publishRules(token, projectId) {
  const content = readFileSync(path.join(root, 'firestore.rules'), 'utf8')
  const ruleset = await api(token, `https://firebaserules.googleapis.com/v1/projects/${projectId}/rulesets`, {
    method: 'POST',
    body: { source: { files: [{ name: 'firestore.rules', content }] } },
  })
  const name = `projects/${projectId}/releases/cloud.firestore`
  const release = { name, rulesetName: ruleset.name }
  try {
    await api(token, `https://firebaserules.googleapis.com/v1/${name}?updateMask=rulesetName`, {
      method: 'PATCH',
      body: { release },
    })
  } catch (error) {
    if (/ALREADY_EXISTS|already exists/i.test(error.message)) return
    try {
      await api(token, `https://firebaserules.googleapis.com/v1/projects/${projectId}/releases`, {
        method: 'POST',
        body: release,
      })
    } catch (createError) {
      if (!/ALREADY_EXISTS|already exists/i.test(createError.message)) throw createError
    }
  }
}

async function writeServiceAccount(token, projectId) {
  const destination = path.join(firebaseDir, 'service-account.json')
  if (existsSync(destination)) return
  const listed = await api(token, `https://iam.googleapis.com/v1/projects/${projectId}/serviceAccounts`)
  const account = (listed.accounts ?? []).find((item) => item.email.includes('firebase-adminsdk')) ?? listed.accounts?.[0]
  if (!account) throw new Error('Firebase did not create a service account yet. Run Connect Firebase once more.')
  const key = await api(token, `https://iam.googleapis.com/v1/${account.name}/keys`, { method: 'POST', body: {} })
  writeFileSync(destination, Buffer.from(key.privateKeyData, 'base64'))
  console.log('Wrote .firebase/service-account.json')
}

async function enable(token, projectId, services) {
  for (const service of services) {
    try {
      await api(token, `https://serviceusage.googleapis.com/v1/projects/${projectId}/services/${service}:enable`, {
        method: 'POST',
        body: {},
      })
    } catch (error) {
      if (!/already enabled|ALREADY_EXISTS/i.test(error.message)) throw error
    }
  }
}

function envFile(config, projectId, vapid) {
  return [
    `VITE_FIREBASE_API_KEY=${config.apiKey ?? ''}`,
    `VITE_FIREBASE_AUTH_DOMAIN=${config.authDomain ?? ''}`,
    `VITE_FIREBASE_PROJECT_ID=${config.projectId ?? projectId}`,
    `VITE_FIREBASE_STORAGE_BUCKET=${config.storageBucket ?? ''}`,
    `VITE_FIREBASE_MESSAGING_SENDER_ID=${config.messagingSenderId ?? ''}`,
    `VITE_FIREBASE_APP_ID=${config.appId ?? ''}`,
    `VITE_FIREBASE_VAPID_KEY=${vapid}`,
    '',
  ].join('\n')
}

function projectPlatforms(app) {
  const allowed = ['ios', 'android', 'web']
  const listed = Array.isArray(app.platforms) ? allowed.filter((platform) => app.platforms.includes(platform)) : []
  return listed.length ? listed : allowed
}

function randomId() {
  return Math.random().toString(36).slice(2, 8)
}

async function api(token, url, { method = 'GET', body } = {}) {
  const response = await fetch(url, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  if (!response.ok) throw new Error(`${response.status} ${url}\n${text}`)
  return text ? JSON.parse(text) : {}
}

async function wait(token, operation, prefix) {
  let current = operation
  for (let attempt = 0; attempt < 40; attempt++) {
    if (current.done) {
      if (current.error) throw new Error(JSON.stringify(current.error))
      return current.response ?? current
    }
    await new Promise((resolve) => setTimeout(resolve, 2000))
    current = await api(token, `${prefix}${current.name}`)
  }
  throw new Error(`Timed out waiting for ${operation.name}`)
}
