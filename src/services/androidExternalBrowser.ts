import { registerPlugin } from '@capacitor/core'

interface ExternalBrowserPlugin {
  openApkDownload(options: { url: string }): Promise<{ opened: boolean }>
}

export const ExternalBrowser = registerPlugin<ExternalBrowserPlugin>('ExternalBrowser')
