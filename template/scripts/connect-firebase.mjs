import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const app = JSON.parse(readFileSync(path.join(root, 'contracts', 'app.json'), 'utf8'))
const projectId = app.id.split('.').pop().toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 26)

function firebase(args, { project = true } = {}) {
  const full = project ? [...args, '--project', projectId] : args
  const result = spawnSync('npx', ['--yes', 'firebase-tools', ...full], {
    cwd: root,
    encoding: 'utf8',
  })
  const output = `${result.stdout || ''}${result.stderr || ''}`.trim()
  if (result.status !== 0) {
    const error = new Error(output || 'The Firebase CLI failed.')
    error.output = output
    throw error
  }
  return output
}

try {
  firebase(['projects:list'], { project: false })
} catch (error) {
  console.error('Sign in once, then run this again:\n  npx firebase-tools login')
  console.error(error.message)
  process.exit(1)
}

try {
  firebase(['projects:create', projectId, '--display-name', app.name, '--non-interactive'], { project: false })
  console.log(`Created Firebase project ${projectId}.`)
} catch (error) {
  if (!/already exists|ALREADY_EXISTS|duplicate/i.test(error.message)) throw error
  console.log(`Using Firebase project ${projectId}.`)
}

const listed = firebase(['apps:list', '--json'])
const apps = JSON.parse(listed.slice(listed.indexOf('{')) || listed.slice(listed.indexOf('[')) || '{}')
const existing = Array.isArray(apps) ? apps : apps.result ?? []

function has(platform, namespace) {
  return existing.some((item) => item.platform === platform && (item.namespace === namespace || item.packageName === namespace || item.bundleId === namespace))
}

if (!has('ANDROID', app.id)) {
  console.log(firebase(['apps:create', 'ANDROID', app.name, '--package-name', app.id, '--non-interactive']))
}
if (!has('IOS', app.id)) {
  console.log(firebase(['apps:create', 'IOS', app.name, '--bundle-id', app.id, '--non-interactive']))
}
if (!has('WEB', app.id)) {
  console.log(firebase(['apps:create', 'WEB', app.name, '--non-interactive']))
}

const after = JSON.parse(firebase(['apps:list', '--json']).replace(/^[^{[]*/, ''))
const created = Array.isArray(after) ? after : after.result ?? []
for (const item of created) {
  const config = firebase(['apps:sdkconfig', item.platform, item.appId])
  if (item.platform === 'ANDROID') {
    const file = path.join(root, 'apps/android/app/google-services.json')
    writeFileSync(file, config.slice(config.indexOf('{')))
    console.log('Wrote apps/android/app/google-services.json')
  } else if (item.platform === 'IOS') {
    const file = path.join(root, 'apps/ios/App/GoogleService-Info.plist')
    writeFileSync(file, config.slice(config.indexOf('<')))
    console.log('Wrote apps/ios/App/GoogleService-Info.plist')
    console.log('Upload an APNs key in Firebase before iOS can receive pushes.')
  } else if (item.platform === 'WEB') {
    const json = JSON.parse(config.slice(config.indexOf('{')))
    const lines = [
      `VITE_FIREBASE_API_KEY=${json.apiKey ?? ''}`,
      `VITE_FIREBASE_AUTH_DOMAIN=${json.authDomain ?? ''}`,
      `VITE_FIREBASE_PROJECT_ID=${json.projectId ?? projectId}`,
      `VITE_FIREBASE_STORAGE_BUCKET=${json.storageBucket ?? ''}`,
      `VITE_FIREBASE_MESSAGING_SENDER_ID=${json.messagingSenderId ?? ''}`,
      `VITE_FIREBASE_APP_ID=${json.appId ?? ''}`,
      'VITE_FIREBASE_VAPID_KEY=',
    ]
    writeFileSync(path.join(root, 'apps/web/.env.local'), lines.join('\n') + '\n')
    console.log('Wrote apps/web/.env.local. Add the VAPID key from Cloud Messaging, Web Push certificates.')
  }
}

try {
  console.log(firebase(['deploy', '--only', 'firestore:rules', '--non-interactive']))
} catch (error) {
  console.log('Create the Firestore database in the Firebase console, then run this again to publish firestore.rules.')
  console.log(error.message)
}

const account = path.join(root, '.firebase', 'service-account.json')
if (!existsSync(account)) {
  mkdirSync(path.dirname(account), { recursive: true })
  console.log('Download a service account key to .firebase/service-account.json from Project settings, Service accounts, Generate new private key.')
}
