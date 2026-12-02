export type SettingsCategory = 'profile' | 'appearance' | 'security' | 'features' | 'integrations' | 'updates'

export const settingsCategoryLabels: Record<SettingsCategory,string> = {profile:'Profile',appearance:'Appearance & Navigation',security:'Security',features:'Features',integrations:'Integrations & Capture',updates:'Updates'}

export const settingsIndex: Array<{ category: SettingsCategory; title: string; keywords: string; target?: string }> = [
  { category: 'profile', title: 'Full name', keywords: 'profile identity person name', target: 'settings-full-name' },
  { category: 'profile', title: 'Username', keywords: 'profile identity handle', target: 'settings-username' },
  { category: 'appearance', title: 'Color theme', keywords: 'appearance light dark color colour theme mode night day black white display palette', target: 'settings-appearance' },
  { category: 'appearance', title: 'App icon', keywords: 'appearance launcher android browser icon logo home screen', target: 'settings-app-icon' },
  { category: 'appearance', title: 'Customize navigation shortcuts', keywords: 'navigation navbar mobile dock desktop sidebar menu reorder rearrange customize customise shortcuts tabs', target: 'settings-navigation' },
  { category: 'security', title: 'App PIN', keywords: 'security password passcode pin four 4 digit unlock code', target: 'settings-app-pin' },
  { category: 'security', title: 'Auto-Lock and timeout', keywords: 'security lock auto inactivity timeout duration', target: 'settings-auto-lock' },
  { category: 'security', title: 'Biometrics and passkeys', keywords: 'security biometric fingerprint faceid devices authenticator passkey register rename', target: 'settings-biometry' },
  { category: 'features', title: 'Budgets and envelopes', keywords: 'features optional budget planning envelopes', target: 'settings-features' },
  { category: 'features', title: 'Account health context', keywords: 'features optional minimum balance credit due date health', target: 'settings-features' },
  { category: 'features', title: 'Calculators', keywords: 'features optional calculators loan interest savings', target: 'settings-features' },
  { category: 'features', title: 'Shopping lists', keywords: 'features optional shopping lists purchases', target: 'settings-features' },
  { category: 'features', title: 'Financial wellness indicator', keywords: 'features optional wellness score', target: 'settings-features' },
  { category: 'features', title: 'Guided page tips', keywords: 'features help tips replay guidance', target: 'settings-features' },
  { category: 'integrations', title: 'AI model and persona', keywords: 'ai integration gemini model persona analyst', target: 'settings-integrations' },
  { category: 'integrations', title: 'AI connections and priority', keywords: 'ai integration gemini claude chatgpt openai grok openrouter ollama llm local model key credentials sign in priority fallback', target: 'settings-ai-connections' },
  { category: 'integrations', title: 'Link Telegram', keywords: 'integration telegram bot alerts link', target: 'settings-telegram' },
  { category: 'integrations', title: 'Bank message capture', keywords: 'android native sms bank parsing transaction notification review capture', target: 'bank-message-capture' },
  { category: 'updates', title: 'App Version & Updates', keywords: 'version build update download install apk pwa ota', target: 'app-updates' },
  { category: 'updates', title: 'Release notes', keywords: 'release history details latest summary', target: 'app-updates' },
]

/** Public control descriptions only; never index entered PINs, keys or profile values. */
export function searchSettings(query: string, native = false) {
 const terms=query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
 if(!terms.length)return []
 return settingsIndex.filter(item=>(item.target!=='bank-message-capture'||native)&&terms.every(term=>`${item.title} ${item.keywords} ${settingsCategoryLabels[item.category]}`.toLocaleLowerCase().includes(term)))
}

export function settingsSearchUrl(item: typeof settingsIndex[number]) {
 if(item.target==='settings-navigation')return '/settings?section=navbar'
 if(item.target==='bank-message-capture')return '/settings?section=integrations#bank-message-capture'
 const defaultTarget=item.category==='updates'?'app-updates':`settings-${item.category}`
 return `/settings?section=${item.category}${item.target&&item.target!==defaultTarget?'#'+item.target:''}`
}

export function settingsHashTarget(hash: string, category: SettingsCategory | null, native=false) {
 const target=hash.startsWith('#')?hash.slice(1):''
 return settingsIndex.some(item=>item.category===category&&item.target===target&&(target!=='bank-message-capture'||native))?target:null
}
