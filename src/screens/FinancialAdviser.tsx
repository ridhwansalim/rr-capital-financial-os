import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, Loader2, Send, Sparkles, Square } from 'lucide-react'
import PageHeader from '../components/PageHeader'
import { supabase } from '../lib/supabase'
import { ADVICE_TOPICS, adviserError, askFinancialAdviser, type AdviceMessage, type AdviceResult } from '../lib/financialAdviser'
import '../styles/financial-adviser.css'

type Turn = AdviceMessage & { result?: AdviceResult; model?: string; context?: string }
export default function FinancialAdviser() {
  const [turns, setTurns] = useState<Turn[]>([])
  const [question, setQuestion] = useState(''), [context, setContext] = useState('')
  const [share, setShare] = useState(false), [research, setResearch] = useState(false)
  const [busy, setBusy] = useState(false), [status, setStatus] = useState(''), [error, setError] = useState('')
  const controller = useRef<AbortController | null>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const revision = useRef(0)
  const owner = useRef<string | null>(null)
  useEffect(() => {
    let active = true
    const reset = (next: string | null) => {
      if (owner.current && next !== owner.current) { revision.current++; controller.current?.abort(); setTurns([]); setQuestion(''); setContext(''); setShare(false); setBusy(false); setError(''); setStatus('') }
      owner.current = next
    }
    void supabase.auth.getSession().then(({ data }) => { if (active) reset(data.session?.user.id || null) })
    const { data } = supabase.auth.onAuthStateChange((_event, session) => reset(session?.user.id || null))
    return () => { active = false; revision.current++; controller.current?.abort(); data.subscription.unsubscribe() }
  }, [])
  const clear = () => { revision.current++; controller.current?.abort(); setBusy(false); setTurns([]); setError(''); setStatus('') }
  const send = async () => {
    if (controller.current || !question.trim()) return
    const request = new AbortController(); controller.current = request
    const id = ++revision.current, prompt = question.trim(), planning = share ? context.trim() : ''
    // A context switch starts fresh model context: withdrawing consent also
    // prevents old answers based on those details being re-sent to another AI.
    const suffix: Turn[] = []
    for (let i = turns.length - 1; i >= 0 && suffix.length < 6; i--) {
      if (turns[i].context !== planning) break
      suffix.unshift(turns[i])
    }
    const history = suffix.map(({ role, content }) => ({ role, content: content.slice(0, 12000) }))
    setBusy(true); setError(''); setStatus('Connecting to your preferred AI…')
    try {
      const answer = await askFinancialAdviser({ question: prompt, context: planning, history, research }, request.signal, attempt => {
        if (revision.current === id) setStatus(attempt.status === 'trying' ? `Asking ${attempt.label}…` : attempt.status === 'failed' ? `${attempt.label} unavailable. Trying your next AI…` : 'Preparing your answer…')
      })
      if (revision.current !== id || request.signal.aborted) return
      setTurns(previous => [...previous, { role: 'user', content: prompt, context: planning }, { role: 'assistant', content: answer.value.text, result: answer.value, model: `${answer.connection.label} · ${answer.connection.model}`, context: planning }]); setQuestion('')
    } catch (cause) {
      if (revision.current === id && !request.signal.aborted) setError(adviserError(cause, research))
    } finally {
      if (controller.current === request) controller.current = null
      if (revision.current === id) { setBusy(false); setStatus('') }
    }
  }
  return <div className="page-shell financial-adviser">
    <PageHeader title="Financial Adviser" description="A clearer next step for your money." icon={<Sparkles />} action={<Link className="adviser-link" to="/settings?section=integrations#settings-ai-connections">Choose your AI <ArrowUpRight size={15} /></Link>} />
    <section className="adviser-welcome"><p className="adviser-eyebrow">PLAN · COMPARE · DECIDE</p><h2>What would you like your money to do?</h2><p>Build a stronger financial position, work towards freedom, or think through your next purchase.</p><div className="adviser-topics">{ADVICE_TOPICS.map(topic => <button key={topic.id} type="button" disabled={busy} onClick={() => { setQuestion(topic.prompt); input.current?.focus() }}>{topic.title}<ArrowUpRight size={16} /></button>)}</div></section>
    <div className="adviser-layout"><section className="adviser-conversation" aria-label="Financial advice conversation">
      {!turns.length && <div className="adviser-empty"><Sparkles size={26} /><h3>Your goals set the direction.</h3><p>Choose a topic or ask your own question. The adviser uses your enabled AI models in the priority order you set.</p></div>}
      {turns.map((turn, index) => <article className={`adviser-turn adviser-turn-${turn.role}`} key={index}><p className="adviser-turn-label">{turn.role === 'user' ? 'You' : turn.model}</p><div className="adviser-answer">{turn.content}</div>{turn.result && <><p className="adviser-research-status">{turn.result.researched ? 'Web research · sources below' : 'General guidance · no live research'}</p>{turn.result.sources.length > 0 && <ul className="adviser-sources">{turn.result.sources.map(source => <li key={source.url}><a href={source.url} target="_blank" rel="noopener noreferrer">{source.title}<ArrowUpRight size={12} /></a></li>)}</ul>}</>}</article>)}
      {busy && <p role="status" className="adviser-status"><Loader2 size={16} className="animate-spin" />{status}</p>}
      {error && <p role="alert" className="adviser-error">{error}</p>}
      <form className="adviser-compose" onSubmit={e => { e.preventDefault(); void send() }}><label htmlFor="adviser-question">Ask your adviser</label><textarea ref={input} id="adviser-question" rows={4} maxLength={4000} value={question} disabled={busy} onChange={e => setQuestion(e.target.value)} placeholder="Is this purchase worth it? How can I become debt-free? Where should I start?" /><div className="adviser-compose-actions"><span>{question.length}/4000</span>{busy ? <button type="button" onClick={() => controller.current?.abort()}><Square size={14} /> Stop</button> : <button className="adviser-send" type="submit" disabled={!question.trim()}><Send size={15} /> Ask adviser</button>}</div></form>
      <div className="adviser-session-note"><p>This conversation stays in this page session. It is sent to your selected AI provider when you ask a question. Advice does not change your records.</p><button type="button" onClick={clear} disabled={busy || !turns.length}>Clear conversation</button></div>
    </section><aside className="adviser-context"><h3>Your planning details</h3><p>Share only what you want the adviser to consider: income, essential expenses, debts, goals, country or a purchase budget.</p><label htmlFor="adviser-context">Optional background</label><textarea id="adviser-context" rows={6} value={context} maxLength={6000} disabled={busy} onChange={e => setContext(e.target.value)} placeholder="For example: monthly take-home ₹50,000; essentials ₹25,000; goal: emergency fund…" /><label className="adviser-toggle"><input type="checkbox" checked={share} disabled={busy} onChange={e => setShare(e.target.checked)} />Include these details in my request</label><p className="adviser-small">No account balances, vaults, contacts or ledger entries are fetched automatically. Changing shared details starts fresh AI context.</p><hr /><label className="adviser-toggle"><input type="checkbox" checked={research} disabled={busy} onChange={e => setResearch(e.target.checked)} />Research the web</label><p className="adviser-small">Uses research-capable OpenAI or OpenRouter connections in your saved order. May incur provider search charges. Price history is shown only if a source provides it.</p><Link to="/settings?section=integrations#settings-ai-connections">Manage AI priority →</Link></aside></div>
  </div>
}
