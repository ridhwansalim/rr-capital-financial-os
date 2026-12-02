import assert from 'node:assert/strict'
import {AI_CLOUD_FAMILIES,matchesCloudFamily} from '../../src/lib/aiCloudConnections.ts'
const models={openai:'openai/gpt-example',anthropic:'anthropic/claude-example',gemini:'google/gemini-example',xai:'x-ai/grok-example'}
for(const [family,id] of Object.entries(models)) {
 assert.ok(AI_CLOUD_FAMILIES[family].direct)
 assert.ok(matchesCloudFamily(id,family))
 for(const other of Object.keys(models).filter(k=>k!==family))assert.equal(matchesCloudFamily(id,other),false)
}
assert.equal(matchesCloudFamily('google/gemma-example','gemini'),false)
assert.equal(matchesCloudFamily('provider/other',null),true)
console.log('Cloud model families stay distinct; Gemini excludes Gemma and no consumer-login grant is implied.')
