// These are cloud model routes, not claims to reuse consumer subscriptions.
export const AI_CLOUD_FAMILIES: Record<string,{name:string;prefix:string;direct:string}> = {
  openai:{name:'GPT',prefix:'openai/',direct:'Direct ChatGPT plan sign-in needs an eligible, registered RR integration. It is not configured for this hosted app.'},
  anthropic:{name:'Claude',prefix:'anthropic/',direct:'Claude does not offer general Claude.ai subscription sign-in for custom apps. Use an API key or a cloud model provider.'},
  gemini:{name:'Gemini',prefix:'google/',direct:'Direct Google sign-in for Gemini needs an RR Google Cloud OAuth client, API access and consent configuration. A Gemini subscription or ordinary RR Google login does not grant this API access.'},
  xai:{name:'Grok',prefix:'x-ai/',direct:'Perry signs in through an installed Grok tool. A direct cloud OAuth integration for RR is not configured; that desktop login cannot be used by this website.'},
}
export function matchesCloudFamily(modelId:string,family:string|null|undefined) {
  const group=family&&AI_CLOUD_FAMILIES[family]
  return !group || modelId.startsWith(group.prefix) && (family!=='gemini'||/gemini/i.test(modelId))
}
