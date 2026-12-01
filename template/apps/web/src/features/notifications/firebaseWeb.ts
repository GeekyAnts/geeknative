import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app'

/** Firebase's own web push key, used when a project-specific one was not issued. */
export const FIREBASE_VAPID_KEY =
  'BDOU99-h67HcA6JeFXHbSNMu7e2yNNu3RzoMj8TM4W88jITfq7ZmPvIM1Iv-4_l2LxQcYwhqby2xGpWwzjfAnG4'

export interface FirebaseWebConfig {
  apiKey: string
  authDomain: string
  projectId: string
  storageBucket: string
  messagingSenderId: string
  appId: string
  vapidKey: string
}

export function firebaseWebConfig(): FirebaseWebConfig | null {
  const env = import.meta.env as Record<string, string | undefined>
  const config = {
    apiKey: env.VITE_FIREBASE_API_KEY,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: env.VITE_FIREBASE_APP_ID,
    vapidKey: env.VITE_FIREBASE_VAPID_KEY || FIREBASE_VAPID_KEY,
  }
  for (const key of Object.keys(config) as Array<keyof typeof config>) {
    const value = config[key]
    if (value) config[key] = value.replace(/^"|"$/g, '')
  }
  const missingConfig = ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId'].some(
    (key) => !config[key as keyof typeof config],
  )
  if (missingConfig) return null
  if (!config.vapidKey) config.vapidKey = FIREBASE_VAPID_KEY
  return config as FirebaseWebConfig
}

export function firebaseApp(): FirebaseApp | null {
  const config = firebaseWebConfig()
  if (!config) return null
  return getApps().length > 0 ? getApp() : initializeApp(config)
}
