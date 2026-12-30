import { deleteDoc, doc, getFirestore, serverTimestamp, setDoc } from 'firebase/firestore'
import { getMessaging, getToken } from 'firebase/messaging'
import { AppIdentity } from '#/generated/app'
import { firebaseApp, firebaseWebConfig } from './firebaseWeb'

const TOKEN_KEY = 'installs.token'
const USER_ID_KEY = 'installs.userId'

/** Associates this install with a signed-in person. The next `syncInstall` writes it. */
export function setUserId(userId: string): void {
  if (typeof localStorage === 'undefined') return
  localStorage.setItem(USER_ID_KEY, userId)
}

/** Saves this browser when Firebase returns a token. No-ops until the web config is filled in. */
export async function syncInstall(enabled: boolean): Promise<void> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return
  if (Notification.permission !== 'granted') return
  const config = firebaseWebConfig()
  const app = firebaseApp()
  if (!config || !app) return

  const registration = await navigator.serviceWorker.register(`/firebase-messaging-sw.js?${serviceWorkerQuery(config)}`)
  const token = await getToken(getMessaging(app), {
    vapidKey: config.vapidKey,
    serviceWorkerRegistration: registration,
  })
  const firestore = getFirestore(app)
  const previous = localStorage.getItem(TOKEN_KEY)
  const registeredAt = localStorage.getItem('installs.registeredAt') ?? new Date().toISOString()
  localStorage.setItem('installs.registeredAt', registeredAt)
  await setDoc(
    doc(firestore, AppIdentity.installsCollection, token),
    {
      token,
      platform: 'web',
      deviceLabel: browserLabel(),
      enabled,
      userId: localStorage.getItem(USER_ID_KEY) ?? '',
      registeredAt,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  )
  localStorage.setItem(TOKEN_KEY, token)
  if (previous && previous !== token) await deleteDoc(doc(firestore, AppIdentity.installsCollection, previous))
}

function browserLabel(): string {
  const ua = navigator.userAgent
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : ''
  const os = /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : ''
  if (browser && os) return `${browser} on ${os}`
  return browser || os || 'Unknown device'
}

function serviceWorkerQuery(config: NonNullable<ReturnType<typeof firebaseWebConfig>>): string {
  return new URLSearchParams({
    apiKey: config.apiKey,
    authDomain: config.authDomain,
    projectId: config.projectId,
    storageBucket: config.storageBucket,
    messagingSenderId: config.messagingSenderId,
    appId: config.appId,
  }).toString()
}
