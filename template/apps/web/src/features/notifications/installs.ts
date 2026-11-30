import { deleteDoc, doc, getFirestore, serverTimestamp, setDoc } from 'firebase/firestore'
import { getMessaging, getToken } from 'firebase/messaging'
import { AppIdentity } from '#/generated/app'
import { firebaseApp, firebaseWebConfig } from './firebaseWeb'

const TOKEN_KEY = 'installs.token'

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
  await setDoc(
    doc(firestore, AppIdentity.installsCollection, token),
    { token, platform: 'web', enabled, userId: '', updatedAt: serverTimestamp() },
    { merge: true },
  )
  localStorage.setItem(TOKEN_KEY, token)
  if (previous && previous !== token) await deleteDoc(doc(firestore, AppIdentity.installsCollection, previous))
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
