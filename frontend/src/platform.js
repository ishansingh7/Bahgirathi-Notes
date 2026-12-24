import { Capacitor, registerPlugin } from '@capacitor/core'

// Both clients run the same bundle. Only platform capabilities differ.
export const native = Capacitor.isNativePlatform()
const recovery = registerPlugin('StorageRecovery')
export function retryStorage() {
  if (native) return recovery.retry().catch(() => location.reload())
  location.reload()
}
export const apiBase = native
  ? import.meta.env.VITE_API_ORIGIN + '/api/'
  : '/api/'
export const showInstaller = !native && import.meta.env?.HAS_APK
