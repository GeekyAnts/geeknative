import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app'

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
    vapidKey: env.VITE_FIREBASE_VAPID_KEY,
  }
  for (const key of Object.keys(config) as Array<keyof typeof config>) {
    const value = config[key]
    if (value) config[key] = value.replace(/^"|"$/g, '')
  }
  if (Object.values(config).some((value) => !value)) return null
  return config as FirebaseWebConfig
}

export function firebaseApp(): FirebaseApp | null {
  const config = firebaseWebConfig()
  if (!config) return null
  return getApps().length > 0 ? getApp() : initializeApp(config)
}
