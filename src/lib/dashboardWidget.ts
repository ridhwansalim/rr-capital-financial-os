import { Capacitor, registerPlugin } from '@capacitor/core'
import { hasAppPinConfigured } from './appPin'
import { isBiometricEnabledForOwner } from './biometrics'

export type AndroidWidgetSummary = {
  ownerId: string | null
  signedIn: boolean
  netWorth: number
  availableBalance: number
  netFlow30Day: number
  nextDueName: string
  nextDueDate: string
  nextDueAmount: number | null
}

interface DashboardWidgetPlugin {
  syncSummary(summary: {
    signedIn: boolean
    privacyProtected: boolean
    netWorth: string
    availableBalance: string
    netFlow30Day: string
    nextDueName: string
    nextDueDate: string
    nextDueAmount: string
  }): Promise<{ updated: boolean }>
}

const DashboardWidget = registerPlugin<DashboardWidgetPlugin>('DashboardWidget')
const currency = new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', maximumFractionDigits: 0,
})

export async function syncAndroidDashboardWidget(summary: AndroidWidgetSummary): Promise<void> {
  if (!Capacitor.isNativePlatform()) return
  try {
    const autoLockEnabled = localStorage.getItem('financial_os_autolock') === 'true'
    let biometricEnabled = false
    let privacyCheckFailed = false
    if (summary.signedIn && autoLockEnabled) {
      try {
        biometricEnabled = await isBiometricEnabledForOwner(summary.ownerId || '')
      } catch {
        // Fail closed: an unavailable biometric bridge must never expose a
        // snapshot while app locking is enabled.
        privacyCheckFailed = true
      }
    }
    const privacyProtected = summary.signedIn && autoLockEnabled && (hasAppPinConfigured() || biometricEnabled || privacyCheckFailed)
    await DashboardWidget.syncSummary({
      signedIn: summary.signedIn,
      privacyProtected,
      netWorth: currency.format(summary.netWorth),
      availableBalance: currency.format(summary.availableBalance),
      netFlow30Day: currency.format(summary.netFlow30Day),
      nextDueName: summary.nextDueName,
      nextDueDate: summary.nextDueDate,
      nextDueAmount: summary.nextDueAmount == null ? '' : currency.format(summary.nextDueAmount),
    })
  } catch {
    // A missing widget or a transient native bridge error should not affect the app.
  }
}
