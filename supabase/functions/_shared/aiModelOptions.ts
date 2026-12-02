export const REASONING_EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const
export type ReasoningEffort = typeof REASONING_EFFORTS[number]
export type AIModelOption = {
  id: string; label: string; images: boolean | null;
  inputPrice: number | null; outputPrice: number | null;
  reasoning: { efforts: ReasoningEffort[]; mandatory: boolean } | null;
}
export function modelOption(row: Record<string, any>, provider: string): AIModelOption {
  const price = (value: unknown) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null
  let efforts: ReasoningEffort[] = []
  if (row.reasoning && Object.prototype.hasOwnProperty.call(row.reasoning, 'supported_efforts')) {
    const advertised = row.reasoning.supported_efforts
    efforts = REASONING_EFFORTS.filter(e => (advertised === null || Array.isArray(advertised) && advertised.includes(e)) && (!row.reasoning.mandatory || e !== 'none'))
  }
  else if (row.reasoning?.mandatory === false) efforts = ['none']
  return {
    id: String(row.id || row.name || '').replace(/^models\//, ''), label: String(row.display_name || row.displayName || row.name || row.id || ''),
    images: provider === 'openrouter' ? Boolean(row.architecture?.input_modalities?.includes('image')) : null,
    inputPrice: price(row.pricing?.prompt), outputPrice: price(row.pricing?.completion),
    reasoning: efforts.length ? { efforts, mandatory: row.reasoning.mandatory === true } : null,
  }
}
export function lowestReasoning(model?: AIModelOption | null): ReasoningEffort | null { return model?.reasoning?.efforts[0] || null }
export function cheapestModel(models: AIModelOption[]): AIModelOption | null {
  return models.filter(m => typeof m.inputPrice === 'number' && Number.isFinite(m.inputPrice) && m.inputPrice >= 0 && typeof m.outputPrice === 'number' && Number.isFinite(m.outputPrice) && m.outputPrice >= 0)
    .sort((a, b) => (a.inputPrice! + a.outputPrice!) - (b.inputPrice! + b.outputPrice!) ||
      Number(Boolean(a.reasoning?.mandatory)) - Number(Boolean(b.reasoning?.mandatory)) ||
      Number(/preview|experimental|coder|\bcode\b/i.test(a.id)) - Number(/preview|experimental|coder|\bcode\b/i.test(b.id)) || a.id.localeCompare(b.id))[0] || null
}
export function modelPrice(model: AIModelOption) {
  if (model.inputPrice === 0 && model.outputPrice === 0) return 'Free model'
  if (typeof model.inputPrice !== 'number' || typeof model.outputPrice !== 'number' || !Number.isFinite(model.inputPrice) || !Number.isFinite(model.outputPrice)) return 'Price not published'
  const dollars = (n: number) => (n * 1_000_000).toLocaleString('en-US', { maximumFractionDigits: 3 })
  return `$${dollars(model.inputPrice)} input / $${dollars(model.outputPrice)} output per 1M tokens`
}
