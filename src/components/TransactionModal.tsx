import { loadAIConnections, scanReceiptAI } from '../lib/aiConnections'
import AppSelect from './ui/AppSelect'
import { formatINR } from '../lib/formatCurrency'
import LoanTermsFields from './LoanTermsFields'
import { loanTermsDraft, loanTermsPayload } from '../lib/loanTerms'
import ModalChangeText from './ui/ModalChangeText'
import ModalDisclosure from './ui/ModalDisclosure'
import ModalChangeContent from './ui/ModalChangeContent'
import {ModalPresence} from './ui/ModalSelectionMotion'
import DateInput from './ui/DateInput'
import React, { useState, useEffect, useRef } from 'react'
import { X, ArrowDownRight, ArrowUpRight, ArrowRightLeft, Loader2, IndianRupee, Camera, AlertCircle, BookmarkPlus, Trash2, Info } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { localDB, type CachedAccount, type LocalTransaction } from '../lib/db'
import { postQueuedTransaction, scheduleOutboxRetry, syncOutbox, withRequestTimeout } from '../lib/sync'
import { indiaDateInputToIso, isDateBeforeOpeningDate, openingBalanceForAccountType, toIndiaDateInputValue } from '../lib/financeDate'
import { offlineAccountChoices } from '../lib/offlineOwnership'
import { offlineRejectionMessage } from '../lib/offlineErrorMessages'
import { safeBackendErrorMessage, safeCaughtErrorMessage } from '../lib/safeErrorMessages'
import { formatSupabaseFailure, isDefiniteSupabaseRejection, isSupabaseAuthRejection, logSupabaseFailure, serverRetryMessage } from '../lib/supabaseDiagnostics'
import TransactionReferencePicker from './TransactionReferencePicker'
import { type TransactionReference } from '../lib/transactionReferences'
import FinancialModal from './ui/FinancialModal'
import { useSavingsVaults } from '../hooks/useSavingsVaults'
import { adjustSavingsVault, dispatchSavingsVaultChange } from '../lib/savingsVaults'
import { isLiquidVaultAccount, isVaultChoice, resolveVaultTransfer, vaultChoice, vaultTransferRequestId, completeVaultTransferRequest } from '../lib/vaultTransfer'
import LiquidGlassSwitcher from './ui/LiquidGlassSwitcher'
import { liquidGlassItemProps } from './ui/liquidGlassSwitcherItem'

interface TransactionModalProps {
  isOpen: boolean
  onClose: () => void
  initialFile?: File | null
  initialDraft?: TransactionDraft | null
}

type Account = CachedAccount & { balance?: number; credit_limit?: number }
type TransactionTemplate = { id: string; name: string; transaction_type: 'expense' | 'income' | 'transfer'; amount: number | null; fee_amount: number; description: string; from_account_id: string | null; to_account_id: string | null }
export type TransactionDraft = { type: 'expense' | 'income' | 'transfer'; amount: string; feeAmount: string; description: string; selectedAccount: string; targetAccount: string; occurredOn?: string; parsedSuggestion?: { ownerId: string; candidateKey: string; ledgerRequestId: string } }

type SplitRow = { key: string; accountId: string; amount: string }
const MAX_SPLIT_LINES = 10
let splitRowSeq = 0
const newSplitRow = (accountId = ''): SplitRow => ({ key: `split-${++splitRowSeq}`, accountId, amount: '' })
const toSplitCents = (value: string) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) : 0
}
const formatSplitRupees = (cents: number) => `₹${(cents / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export default function TransactionModal({ isOpen, onClose, initialFile, initialDraft }: TransactionModalProps) {
  const { vaults: allVaults, loading: vaultsLoading, error: vaultLoadError } = useSavingsVaults()
  const [type, setType] = useState<'expense' | 'income' | 'transfer'>('expense')
  const [amount, setAmount] = useState('')
  const [feeAmount, setFeeAmount] = useState('')
  const [description, setDescription] = useState('')
  const [transactionDate, setTransactionDate] = useState(() => toIndiaDateInputValue())
  const [accounts, setAccounts] = useState<Account[]>([])
  const [accountBalancesAvailable, setAccountBalancesAvailable] = useState(false)
  const [templates, setTemplates] = useState<TransactionTemplate[]>([])
  const [selectedTemplateId, setSelectedTemplateId] = useState('')
  const [templateName, setTemplateName] = useState('')
  const [templateBusy, setTemplateBusy] = useState(false)
  const [selectedAccount, setSelectedAccount] = useState('')
  const [targetAccount, setTargetAccount] = useState('')
  const [splitMode, setSplitMode] = useState(false)
  const [splitRows, setSplitRows] = useState<SplitRow[]>(() => [newSplitRow(), newSplitRow()])
  // Retries of the same split reuse these IDs so the server returns the existing entries.
  const splitRequest = useRef<{ fingerprint: string; groupId: string; requestIds: string[] } | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const isSubmittingRef = useRef(false)
  const releaseNavigationBlockerRef = useRef(false)
  const [isAiScanning, setIsAiScanning] = useState(false)
  const scanController = useRef<AbortController | null>(null)
  const [aiScanStatus, setAiScanStatus] = useState('')
  const [geminiKeyConfigured, setGeminiKeyConfigured] = useState<boolean | null>(null)
  const [showGeminiKeyPrompt, setShowGeminiKeyPrompt] = useState(false)
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  
  // AI State

  // Unified Contact Search State
  const [searchQuery, setSearchQuery] = useState('')
  const [referenceTags, setReferenceTags] = useState<TransactionReference[]>([])

  // Inline Account Creation State
  const [isCreatingAccount, setIsCreatingAccount] = useState(false)
  const [newAccountSource,setNewAccountSource] = useState(true)
  const [newAccName, setNewAccName] = useState('')
  const [newAccInstitution,setNewAccInstitution] = useState('')
  const [newAccType, setNewAccType] = useState('bank')
  const [newLoanTerms,setNewLoanTerms] = useState(loanTermsDraft)
  const [newLoanDueDay,setNewLoanDueDay] = useState('')
  const [newLoanStatementDay,setNewLoanStatementDay] = useState('')
  const [newAccCreditLimit, setNewAccCreditLimit] = useState('')
  const [newAccOpeningBalance, setNewAccOpeningBalance] = useState('0')
  const [newAccOpeningDate, setNewAccOpeningDate] = useState(() => toIndiaDateInputValue())

  useEffect(() => {
    if (isOpen) {
      isSubmittingRef.current = false
      releaseNavigationBlockerRef.current = false
      setIsSubmitting(false)
      setAccounts([])
      setAccountBalancesAvailable(false)
      setTemplates([])
      setSelectedTemplateId('')
      setTemplateName('')
      setSelectedAccount(initialDraft?.selectedAccount || '')
      setTargetAccount(initialDraft?.targetAccount || '')
      setType(initialDraft?.type || 'expense')
      setSplitMode(false)
      setSplitRows([newSplitRow(), newSplitRow()])
      splitRequest.current = null
      setAmount(initialDraft?.amount || '')
      setFeeAmount(initialDraft?.feeAmount || '')
      setDescription(initialDraft?.description || '')
      setTransactionDate(initialDraft?.occurredOn || toIndiaDateInputValue())
      setNewAccName('')
      setNewAccType('bank')
      setNewAccCreditLimit('')
      setNewAccOpeningBalance('0')
      setNewAccOpeningDate(toIndiaDateInputValue());setNewLoanTerms(loanTermsDraft());setNewLoanDueDay('');setNewLoanStatementDay('');setNewAccInstitution('')
      setReferenceTags([])
      setSearchQuery('')
      setCurrentUserId(null)
      fetchAccounts()
      void loadAIConnections()
        .then(connections => setGeminiKeyConfigured(connections.some(c => c.enabled && c.supports_images)))
        .catch(() => setGeminiKeyConfigured(false))
      setError(null)
      setIsCreatingAccount(false)

    }
  }, [isOpen, initialDraft])

  useEffect(() => {
    if (!isOpen) { scanController.current?.abort(); setAiScanStatus('') }
    return () => scanController.current?.abort()
  }, [isOpen])

  useEffect(() => {
    if (isOpen && initialFile) processFile(initialFile)
  }, [isOpen, initialFile])

  // Load owner-scoped accounts and current balances for display.
  const fetchAccounts = async () => {
    const { data: { session } } = await supabase.auth.getSession()
    const ownerId = session?.user.id
    if (!ownerId) return
    setCurrentUserId(ownerId)
    try {
      if (!navigator.onLine) throw new Error('Offline')
      const [accResult, balResult, templateResult] = await Promise.all([
        supabase.from('accounts').select('id, name, type, opening_date, credit_limit, credit_limit_group_id, owner_id').order('name'),
        supabase.from('account_balances').select('id, balance'),
        supabase.from('transaction_templates').select('id,name,transaction_type,amount,fee_amount,description,from_account_id,to_account_id').order('updated_at', { ascending: false })
      ])
      if (accResult.error) throw accResult.error
      if (balResult.error) throw balResult.error
      const merged: Account[] = (accResult.data || []).map(acc => {
        const matched = balResult.data?.find(b => b.id === acc.id)
        return { ...acc, balance: matched ? Number(matched.balance) : 0 }
      })
      await localDB.accountCache.put({ owner_id: ownerId, accounts: offlineAccountChoices(merged) })
      setAccounts(merged)
      setAccountBalancesAvailable(true)
      setTemplates(templateResult.error ? [] : (templateResult.data || []) as TransactionTemplate[])
      if (merged.length > 0 && !merged.some(a => a.id === selectedAccount)) {
        const preferredId = localStorage.getItem(`rr:last-account:${ownerId}`)
        const vaultDraft = initialDraft?.type === 'transfer' && (isVaultChoice(initialDraft.selectedAccount) || isVaultChoice(initialDraft.targetAccount))
        const choices = vaultDraft ? merged.filter(isLiquidVaultAccount) : merged
        const draftAccount = initialDraft && isVaultChoice(initialDraft.selectedAccount) ? initialDraft.selectedAccount : choices.find(account => account.id === initialDraft?.selectedAccount)?.id
        setSelectedAccount(draftAccount || choices.find(account => account.id === preferredId)?.id || choices[0]?.id || '')
        const draftTarget = initialDraft && isVaultChoice(initialDraft.targetAccount) ? initialDraft.targetAccount : choices.find(account => account.id === initialDraft?.targetAccount)?.id
        setTargetAccount(draftTarget || choices.find(account => account.id !== draftAccount)?.id || choices[0]?.id || '')
      }
    } catch {
      const cached = await localDB.accountCache.get(ownerId)
      if (!cached) {
        setError('Account choices are unavailable offline. Connect once to save them on this device.')
        return
      }
      setAccounts(cached.accounts)
      setAccountBalancesAvailable(false)
      setTemplates([])
      if (cached.accounts.length > 0 && !cached.accounts.some(a => a.id === selectedAccount)) {
        const preferredId = localStorage.getItem(`rr:last-account:${ownerId}`)
        const vaultDraft = initialDraft?.type === 'transfer' && (isVaultChoice(initialDraft.selectedAccount) || isVaultChoice(initialDraft.targetAccount))
        const choices = vaultDraft ? cached.accounts.filter(isLiquidVaultAccount) : cached.accounts
        const draftAccount = initialDraft && isVaultChoice(initialDraft.selectedAccount) ? initialDraft.selectedAccount : choices.find(account => account.id === initialDraft?.selectedAccount)?.id
        setSelectedAccount(draftAccount || choices.find(account => account.id === preferredId)?.id || choices[0]?.id || '')
        const draftTarget = initialDraft && isVaultChoice(initialDraft.targetAccount) ? initialDraft.targetAccount : choices.find(account => account.id === initialDraft?.targetAccount)?.id
        setTargetAccount(draftTarget || choices.find(account => account.id !== draftAccount)?.id || choices[0]?.id || '')
      }
    }
  }

  const handleClose = (discard = false) => {
    if (isSubmittingRef.current && !discard) return
    const mayCloseWithoutPrompt = releaseNavigationBlockerRef.current
    if (!discard && !mayCloseWithoutPrompt && (amount || feeAmount || description || templateName || searchQuery || referenceTags.length || isCreatingAccount || newAccName || newAccCreditLimit || newAccOpeningBalance !== '0' || newAccOpeningDate !== toIndiaDateInputValue() || transactionDate !== toIndiaDateInputValue()) &&
        !window.confirm('You have unsaved transaction details. Discard them and close?')) return
    releaseNavigationBlockerRef.current = false
    setType('expense')
    setAmount('')
    setFeeAmount('')
    setDescription('')
    setTransactionDate(toIndiaDateInputValue())
    setNewAccName('')
    setNewAccType('bank')
    setNewAccCreditLimit('')
    setNewAccOpeningBalance('0')
    setNewAccOpeningDate(toIndiaDateInputValue());setNewLoanTerms(loanTermsDraft());setNewLoanDueDay('');setNewLoanStatementDay('');setNewAccInstitution('')
    setSearchQuery('')
    setReferenceTags([])
    setError(null)
    setIsCreatingAccount(false)
    onClose()
  }

  const processFile = async (file: File) => {
    setError(null)
    if (!navigator.onLine) {
      setError('Connect to the internet to scan a receipt.')
      if (fileInputRef.current) fileInputRef.current.value = ''
      return
    }

    const supportedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
    if (!supportedTypes.includes(file.type)) {
      setError('Choose a JPEG, PNG, WebP, HEIC, or HEIF receipt image.')
      if (fileInputRef.current) fileInputRef.current.value = ''
      return
    }
    if (file.size === 0 || file.size > 8 * 1024 * 1024) {
      setError('Choose a receipt image smaller than 8 MB.')
      if (fileInputRef.current) fileInputRef.current.value = ''
      return
    }

    scanController.current?.abort()
    const controller = new AbortController(); scanController.current = controller
    setIsAiScanning(true)
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      if (controller.signal.aborted) return
      let binary = ''
      for (let offset = 0; offset < bytes.length; offset += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
      }
      const result = await scanReceiptAI({ mimeType: file.type, imageBase64: btoa(binary) }, controller.signal, attempt => {
        if (!controller.signal.aborted) setAiScanStatus(attempt.status === 'trying' ? `Trying ${attempt.label}...` : attempt.status === 'failed' ? `${attempt.label} unavailable. Trying the next AI...` : attempt.status === 'succeeded' ? `Read by ${attempt.label}` : `${attempt.label}: image input unavailable`)
      })
      if (controller.signal.aborted) return
      const data = result.value
      if (!data || typeof data.amount !== 'number' || !Number.isFinite(data.amount) || data.amount <= 0 ||
          typeof data.description !== 'string' || !['expense', 'income'].includes(data.type)) {
        throw new Error('The receipt total could not be read. Enter it manually or try a clearer image.')
      }

      setAmount(String(Math.round(data.amount * 100) / 100))
      setDescription(data.description)
      setType(data.type)
    } catch (scanError: any) {
      if (!scanController.current?.signal.aborted) { setAiScanStatus(''); setError(safeCaughtErrorMessage(scanError, 'No AI connection could read this receipt. Check Settings or enter it manually.')) }
    } finally {
      setIsAiScanning(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const applyTemplate = (template: TransactionTemplate) => {
    setSelectedTemplateId(template.id)
    setType(template.transaction_type)
    setAmount(template.amount === null ? '' : String(template.amount))
    setFeeAmount(template.transaction_type === 'transfer' ? String(template.fee_amount || 0) : '')
    setDescription(template.description)
    setTransactionDate(toIndiaDateInputValue())
    const primaryAccountId = template.transaction_type === 'income' ? template.to_account_id : template.from_account_id
    setSelectedAccount(accounts.some(account => account.id === primaryAccountId) ? primaryAccountId || '' : accounts[0]?.id || '')
    setTargetAccount(accounts.some(account => account.id === template.to_account_id) ? template.to_account_id || '' : accounts.find(account => account.id !== template.from_account_id)?.id || '')
    setSearchQuery('')
    setReferenceTags([])
    setError(null)
  }

  const saveTemplate = async () => {
    if (isVaultChoice(selectedAccount) || isVaultChoice(targetAccount)) { setError('Vault movements use their own linked history and cannot be saved as account templates.'); return }
    const name = templateName.trim()
    if (!name || name.length > 48) { setError('Give the template a name of 1–48 characters.'); return }
    if (!currentUserId) { setError('Sign in before saving a template.'); return }
    const parsed = amount.trim() ? Number(amount) : null
    if (parsed !== null && (!Number.isFinite(parsed) || parsed <= 0 || Math.round(parsed * 100) !== parsed * 100)) {
      setError('Enter a valid amount or leave it blank for a reusable draft.')
      return
    }
    const templateFee = type === 'transfer' ? Number(feeAmount || 0) : 0
    if (!Number.isFinite(templateFee) || templateFee < 0 || Math.round(templateFee * 100) !== templateFee * 100) {
      setError('Enter a valid fee before saving this transfer template.')
      return
    }
    setTemplateBusy(true); setError(null)
    const { data, error: saveError } = await supabase.from('transaction_templates').insert({
      name,
      transaction_type: type,
      amount: parsed,
      fee_amount: templateFee,
      description,
      from_account_id: type === 'income' ? null : selectedAccount || null,
      to_account_id: type === 'expense' ? null : type === 'income' ? selectedAccount || null : targetAccount || null,
    }).select('id,name,transaction_type,amount,fee_amount,description,from_account_id,to_account_id').single()
    if (saveError) setError(safeBackendErrorMessage(saveError, 'Could not save this transaction template.'))
    else { setTemplates(current => [data as TransactionTemplate, ...current]); setTemplateName('') }
    setTemplateBusy(false)
  }

  const deleteTemplate = async (id: string) => {
    const { error: deleteError } = await supabase.from('transaction_templates').delete().eq('id', id)
    if (deleteError) setError(safeBackendErrorMessage(deleteError, 'Could not delete this transaction template.'))
    else setTemplates(current => current.filter(template => template.id !== id))
  }

  useEffect(() => {
    if (!isOpen || isSubmitting || !(amount || feeAmount || description || templateName || searchQuery || referenceTags.length || isCreatingAccount || newAccName || newAccCreditLimit || newAccOpeningBalance !== '0' || newAccOpeningDate !== toIndiaDateInputValue() || transactionDate !== toIndiaDateInputValue())) return
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      if (isSubmittingRef.current || releaseNavigationBlockerRef.current) {
        releaseNavigationBlockerRef.current = false
        return
      }
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warnBeforeUnload)
    return () => window.removeEventListener('beforeunload', warnBeforeUnload)
  }, [isOpen, isSubmitting, amount, feeAmount, description, templateName, searchQuery, referenceTags.length, isCreatingAccount, newAccName, newAccCreditLimit, newAccOpeningBalance, newAccOpeningDate, transactionDate])

  useEffect(() => {
    if (!isOpen) return
    const closeOnBack = (event: Event) => {
      if (isSubmittingRef.current) {
        event.preventDefault()
        return
      }
      if (releaseNavigationBlockerRef.current) {
        releaseNavigationBlockerRef.current = false
        handleClose(true)
        return
      }
      if (amount || feeAmount || description || templateName || searchQuery || referenceTags.length || isCreatingAccount || transactionDate !== toIndiaDateInputValue()) {
        if (!window.confirm('You have unsaved transaction details. Discard them and close?')) {
          event.preventDefault()
          return
        }
      }
      handleClose(true)
    }
    window.addEventListener('rr:modal-back', closeOnBack)
    return () => window.removeEventListener('rr:modal-back', closeOnBack)
  }, [isOpen, isSubmitting, amount, feeAmount, description, templateName, searchQuery, referenceTags.length, isCreatingAccount, newAccName, newAccOpeningBalance, newAccOpeningDate, transactionDate])

  const openReceiptScanner = () => {
    if (geminiKeyConfigured !== true) {
      setShowGeminiKeyPrompt(true)
      return
    }
    fileInputRef.current?.click()
  }

  const handleInlineAccountCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmittingRef.current) return
    isSubmittingRef.current = true
    releaseNavigationBlockerRef.current = false
    setIsSubmitting(true)
    setError(null)
    let created = false
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error("Authentication error")

      const createdAccountId = crypto.randomUUID()
      const { error: insertError } = await supabase.from('accounts').insert([{
        id: createdAccountId,
        owner_id: user.id,
        name: newAccName,
        type: newAccType,
        credit_limit: newAccType === 'credit' || newAccType === 'pay_later' ? parseFloat(newAccCreditLimit || '0') : 0,
        opening_balance: openingBalanceForAccountType(newAccOpeningBalance, newAccType),
        opening_date: newAccOpeningDate,
        ...(newAccType==='loan'?{...loanTermsPayload(newLoanTerms),institution:newAccInstitution.trim() || null,due_day:newLoanDueDay?Number(newLoanDueDay):null,statement_day:newLoanStatementDay?Number(newLoanStatementDay):null}:{})
      }])

      if (insertError) throw insertError
      window.dispatchEvent(new Event('rr:financial-data-changed'))
      
      await fetchAccounts()
      
      if (newAccountSource) setSelectedAccount(createdAccountId)
      else setTargetAccount(createdAccountId)
      
      setIsCreatingAccount(false)
      setNewAccName('')
      setNewAccType('bank')
      setNewAccOpeningBalance('0')
      setNewAccCreditLimit('')
      setNewAccOpeningDate(toIndiaDateInputValue());setNewLoanTerms(loanTermsDraft());setNewLoanDueDay('');setNewLoanStatementDay('');setNewAccInstitution('')
      created = true
    } catch (err: any) {
      setError(safeCaughtErrorMessage(err, 'Could not create this account.'))
    } finally {
      isSubmittingRef.current = false
      if (!created) releaseNavigationBlockerRef.current = true
      setIsSubmitting(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmittingRef.current) return
    isSubmittingRef.current = true
    releaseNavigationBlockerRef.current = false
    setIsSubmitting(true)
    setError(null)
    let postedOrQueued = false

    try {
      const { data: { session }, error: authError } = await withRequestTimeout(supabase.auth.getSession(), 'Transaction session check')
      if (authError || !session?.user) throw new Error('Not authenticated')
      if (currentUserId !== session.user.id) throw new Error('The signed-in account changed. Close and reopen this form before saving.')
      console.info('[RR_TX_AUTH_CHECK] ' + JSON.stringify({ hasBearerToken: !!session.access_token, sessionUserPresent: true }))

      const parsedAmount = parseFloat(amount)
      if (!Number.isFinite(parsedAmount) || parsedAmount <= 0 ||
          parsedAmount !== Math.round(parsedAmount * 100) / 100) {
        throw new Error('Enter a positive amount with at most two decimal places.')
      }

      if (splitMode && type !== 'transfer') {
        if (!navigator.onLine) throw new Error('Split entries need an internet connection. Your draft is still here.')
        if (referenceTags.length > 0) throw new Error('Remove the reference tags to save a split. Tags apply to single-account entries.')
        const totalCents = Math.round(parsedAmount * 100)
        const lines = splitRows.map(row => ({ accountId: row.accountId, cents: toSplitCents(row.amount) }))
        if (lines.length < 2 || lines.some(line => !line.accountId || line.cents <= 0)) throw new Error('Choose an account and an amount for every split line.')
        if (new Set(lines.map(line => line.accountId)).size !== lines.length) throw new Error('Each split line must use a different account.')
        if (lines.reduce((sum, line) => sum + line.cents, 0) !== totalCents) throw new Error('The split amounts must add up to the total.')
        for (const line of lines) {
          const account = accounts.find(item => item.id === line.accountId)
          if (!account) throw new Error('Choose an account for every split line.')
          if (isDateBeforeOpeningDate(transactionDate, account.opening_date)) throw new Error(`Choose a date on or after ${account.name}'s start date.`)
        }
        const fingerprint = JSON.stringify({ type, total: totalCents, description, transactionDate, lines })
        if (!splitRequest.current || splitRequest.current.fingerprint !== fingerprint) {
          splitRequest.current = { fingerprint, groupId: crypto.randomUUID(), requestIds: lines.map(() => crypto.randomUUID()) }
        }
        const { groupId, requestIds } = splitRequest.current
        const { error: splitError } = await withRequestTimeout(supabase.rpc('post_split_transaction', {
          p_group_id: groupId,
          p_total: totalCents / 100,
          p_direction: type,
          p_description: description.trim() || (type === 'income' ? 'Split income' : 'Split expense'),
          p_created_at: indiaDateInputToIso(transactionDate),
          p_lines: lines.map((line, index) => ({ request_id: requestIds[index], account_id: line.accountId, amount: line.cents / 100 })),
        } as never), 'Split transaction')
        if (splitError) throw splitError
        postedOrQueued = true
        window.dispatchEvent(new Event('rr:financial-data-changed'))
        handleClose(true)
        if (window.location.pathname === '/') window.location.reload()
        return
      }

      if (type !== 'transfer' && isVaultChoice(selectedAccount)) throw new Error('Choose an account for income or expenses. Use Transfer for a savings vault.')
      const vaultMovement = type === 'transfer' ? resolveVaultTransfer(selectedAccount, targetAccount, session.user.id, accounts, allVaults) : null
      if (vaultMovement) {
        if (!navigator.onLine) throw new Error('This vault transfer needs an internet connection. Your draft is still here.')
        if (isDateBeforeOpeningDate(toIndiaDateInputValue(), vaultMovement.account.opening_date)) throw new Error('Choose an account that has already started tracking.')
        const key = `${session.user.id}:${vaultMovement.vaultId}:${vaultMovement.accountId}:${parsedAmount}:${vaultMovement.direction}`
        const requestId = vaultTransferRequestId(key)
        try {
          await withRequestTimeout(adjustSavingsVault({...vaultMovement, amount:parsedAmount, requestId}), 'Vault transfer')
        } catch (failure) {
          const value = failure as {code?:string;message?:string}
          if (value?.code === '22023' && value.message?.includes('vault does not have enough balance')) throw new Error('This vault does not have enough money for that withdrawal.')
          throw failure
        }
        completeVaultTransferRequest(key,requestId)
        postedOrQueued = true
        dispatchSavingsVaultChange()
        handleClose(true)
        return
      }

      const sourceAcc = accounts.find(a => a.id === selectedAccount)

      const isCreditCardSource = sourceAcc?.type === 'credit_card' || sourceAcc?.type === 'credit' || sourceAcc?.type === 'pay_later'
      const appliedFee = (type === 'transfer' && (isCreditCardSource || sourceAcc?.type==='loan' || accounts.find(account=>account.id===targetAccount)?.type==='loan')) ? parseFloat(feeAmount || '0') : 0
      if (!Number.isFinite(appliedFee) || appliedFee < 0 ||
          appliedFee !== Math.round(appliedFee * 100) / 100) {
        throw new Error('Enter a valid fee with at most two decimal places.')
      }
      if (!sourceAcc) throw new Error('Choose an account before posting.')
      if (isDateBeforeOpeningDate(transactionDate, sourceAcc.opening_date)) {
        throw new Error('Choose an occurrence date on or after the account start date.')
      }
      if (type === 'transfer') {
        const destinationAccount = accounts.find(account => account.id === targetAccount)
        if (!destinationAccount) throw new Error('Choose a destination account before posting.')
        if (isDateBeforeOpeningDate(transactionDate, destinationAccount.opening_date)) {
          throw new Error('Choose an occurrence date on or after both account start dates.')
        }
      }
      if (type === 'transfer' && selectedAccount === targetAccount) {
        throw new Error('Choose two different accounts for a transfer.')
      }

      const suggestion = initialDraft?.parsedSuggestion
      if (suggestion && suggestion.ownerId !== session.user.id) throw new Error('This suggestion belongs to another signed-in account.')
      if (suggestion && navigator.onLine) {
        const { data: candidate, error: candidateError } = await withRequestTimeout(supabase.from('parsed_transaction_suggestions')
          .select('status').eq('owner_id', session.user.id).eq('candidate_key', suggestion.candidateKey).maybeSingle(), 'Suggestion status check')
        if (candidateError) throw new Error('Could not check this suggestion. Please retry before saving.')
        if (candidate && candidate.status !== 'pending') throw new Error('This suggestion was already saved or dismissed on another device. Close this form and refresh Notifications.')
      }
      const queued: LocalTransaction = {
        queued_at: new Date().toISOString(),
        request_id: suggestion?.ledgerRequestId || crypto.randomUUID(),
        owner_id: session.user.id,
        from_account_id: type === 'income' ? null : selectedAccount,
        to_account_id: type === 'expense' ? null : (type === 'income' ? selectedAccount : targetAccount),
        amount: parsedAmount,
        fee_amount: appliedFee,
        description,
        sync_status: 'pending',
        created_at: indiaDateInputToIso(transactionDate),
        tagged_profile_id: null,
        contact_id: null,
        new_contact_name: null,
        reference_tags: referenceTags.map(item => ({ ...item }))
      }
      const localId = await localDB.outbox.add(queued)
      try { localStorage.setItem(`rr:last-account:${session.user.id}`, selectedAccount) } catch { /* Account suggestion is best-effort local convenience. */ }
      if (navigator.onLine) {
        let rpcResult: Awaited<ReturnType<typeof postQueuedTransaction>>
        try {
          rpcResult = await postQueuedTransaction(queued)
        } catch (requestError) {
          if (requestError && typeof requestError === 'object' && ('code' in requestError || 'status' in requestError || 'details' in requestError)) {
            const diagnostic = logSupabaseFailure('transaction-submit-throw', requestError)
            if (isSupabaseAuthRejection(diagnostic.code, diagnostic.status)) {
              await localDB.outbox.update(localId, { sync_status: 'pending', last_error: 'Sign-in expired. Sign in again to sync this saved entry.', last_diagnostic: diagnostic, last_attempt_at: new Date().toISOString() })
              const refreshed = await withRequestTimeout(supabase.auth.refreshSession(), 'Session refresh')
              if (refreshed.error || !refreshed.data.session) await supabase.auth.signOut()
              else void syncOutbox()
              alert(`${formatSupabaseFailure(diagnostic)}\n\nThis transaction is saved on this device; sign in again to sync it.`)
              handleClose(true)
              return
            }
            if (isDefiniteSupabaseRejection(diagnostic.code, diagnostic.status)) {
              await localDB.outbox.update(localId, { sync_status: 'failed', last_error: offlineRejectionMessage(diagnostic.code), last_diagnostic: diagnostic, last_attempt_at: new Date().toISOString() })
              setError(safeBackendErrorMessage({ ...diagnostic }, 'Supabase rejected this transaction.'))
              alert(formatSupabaseFailure(diagnostic))
              return
            }
            if (diagnostic.code === 'ETIMEDOUT' || diagnostic.status === 408) {
              await localDB.outbox.update(localId, { sync_status: 'pending', last_error: 'The server did not respond within 10 seconds. This transaction remains saved on this device and will retry with the same request ID.', last_diagnostic: diagnostic, last_attempt_at: new Date().toISOString() })
              scheduleOutboxRetry()
              postedOrQueued = true
              alert('The server did not respond within 10 seconds. This transaction remains saved on this device and will retry with the same request ID.')
              handleClose(true)
              return
            }
            await localDB.outbox.update(localId, { last_error: serverRetryMessage(diagnostic.status, diagnostic.code), last_diagnostic: diagnostic, last_attempt_at: new Date().toISOString() })
            void syncOutbox()
            alert(`${formatSupabaseFailure(diagnostic)}\n\nThis transaction remains queued with its original request ID.`)
            handleClose(true)
            return
          }
          const exception = requestError instanceof Error ? { name: requestError.name, message: requestError.message } : { name: 'UnknownError' }
          console.error('[RR_TX_TRANSPORT_EXCEPTION] ' + JSON.stringify(exception))
          await localDB.outbox.update(localId, { last_error: 'Request did not receive a server response. Entry remains queued with its original request ID.', last_attempt_at: new Date().toISOString() })
          void syncOutbox()
          alert('Supabase did not return a response. This transaction is saved on this device and will retry with the same request ID.')
          handleClose(true)
          return
        }
        if (rpcResult.error) {
          const diagnostic = logSupabaseFailure('transaction-submit', rpcResult.error, rpcResult.status, rpcResult.statusText)
          if (isSupabaseAuthRejection(diagnostic.code, diagnostic.status)) {
          await localDB.outbox.update(localId, { sync_status: 'pending', last_error: 'Sign-in expired. Sign in again to sync this saved entry.', last_diagnostic: diagnostic, last_attempt_at: new Date().toISOString() })
            const refreshed = await withRequestTimeout(supabase.auth.refreshSession(), 'Session refresh')
            if (refreshed.error || !refreshed.data.session) await supabase.auth.signOut()
            else void syncOutbox()
            alert(`${formatSupabaseFailure(diagnostic)}\n\nThis transaction is saved on this device; sign in again to sync it.`)
            handleClose(true)
            return
          }
          if (isDefiniteSupabaseRejection(diagnostic.code, diagnostic.status)) {
            await localDB.outbox.update(localId, { sync_status: 'failed', last_error: offlineRejectionMessage(diagnostic.code), last_diagnostic: diagnostic, last_attempt_at: new Date().toISOString() })
            setError(safeBackendErrorMessage({ ...diagnostic }, 'Supabase rejected this transaction.'))
            alert(formatSupabaseFailure(diagnostic))
            return
          }
          if (diagnostic.code === 'ETIMEDOUT' || diagnostic.status === 408) {
            await localDB.outbox.update(localId, { sync_status: 'pending', last_error: 'The server did not respond within 10 seconds. This transaction remains saved on this device and will retry with the same request ID.', last_diagnostic: diagnostic, last_attempt_at: new Date().toISOString() })
            scheduleOutboxRetry()
            postedOrQueued = true
            alert('The server did not respond within 10 seconds. This transaction remains saved on this device and will retry with the same request ID.')
            handleClose(true)
            return
          }
          await localDB.outbox.update(localId, { sync_status: 'pending', last_error: serverRetryMessage(diagnostic.status, diagnostic.code), last_diagnostic: diagnostic, last_attempt_at: new Date().toISOString() })
          void syncOutbox()
          alert(`${formatSupabaseFailure(diagnostic)}\n\nThis transaction remains queued with its original request ID.`)
          handleClose(true)
          return
        }
        await localDB.outbox.delete(localId)
      } else {
        alert('Transaction saved on this device. It will sync when you reconnect.')
      }

      postedOrQueued = true
      window.dispatchEvent(new Event('rr:financial-data-changed'))
      handleClose(true)
      if (navigator.onLine && window.location.pathname === '/') window.location.reload()

    } catch (err: any) {
      const safeMessage = safeCaughtErrorMessage(err, 'Could not save this transaction.')
      setError(safeMessage.includes('Transaction would make liquid account history negative')
        ? 'This transaction would take the account below zero on that date. Check the opening balance and earlier entries.'
        : safeMessage)
    } finally {
      isSubmittingRef.current = false
      if (!postedOrQueued && isOpen) releaseNavigationBlockerRef.current = true
      setIsSubmitting(false)
    }
  }

  if (!isOpen) return null

  const vaults = allVaults.filter(vault => vault.user_id === currentUserId)
  const vaultTransfer = type === 'transfer' && (isVaultChoice(selectedAccount) || isVaultChoice(targetAccount))
  const fromVault = vaults.find(vault => vaultChoice(vault.id) === selectedAccount)
  const toVault = vaults.find(vault => vaultChoice(vault.id) === targetAccount)
  const separateVault = Boolean(fromVault || toVault)
  const vaultDescription = fromVault ? `${separateVault?'Withdraw savings':'Release savings'} from ${fromVault.name}` : toVault ? `${separateVault?'Add money':'Reserve money'} in ${toVault.name}` : 'Savings vault transfer'
  const changeType = (next: 'expense' | 'income' | 'transfer') => {
    setType(next); setError(null)
    if (next === 'transfer') setSplitMode(false)
    if (next !== 'transfer') {
      if (isVaultChoice(selectedAccount)) setSelectedAccount(accounts[0]?.id || '')
      if (isVaultChoice(targetAccount)) setTargetAccount(accounts[1]?.id || accounts[0]?.id || '')
    }
  }
  const changeEndpoint = (value: string, source: boolean) => {
    if (value === 'NEW') { setNewAccountSource(source); setIsCreatingAccount(true); return }
    setError(null)
    const setOther = source ? setTargetAccount : setSelectedAccount
    const other = source ? targetAccount : selectedAccount
    if (isVaultChoice(value)) {
      if (!accounts.some(account => account.id === other && isLiquidVaultAccount(account))) setOther(accounts.find(isLiquidVaultAccount)?.id || '')
    } else if (isVaultChoice(other) && !accounts.some(account => account.id === value && isLiquidVaultAccount(account))) {
      setOther(accounts.find(account=>account.id !== value)?.id || '')
    }
    if (source) setSelectedAccount(value); else setTargetAccount(value)
  }
  const endpointOptions = (source: boolean) => <>
    <option value="">Choose {type === 'transfer' ? 'an account or vault' : 'an account'}</option>
    <optgroup label="Accounts">{accounts.filter(account => !(type === 'transfer' && isVaultChoice(source ? targetAccount : selectedAccount)) || isLiquidVaultAccount(account)).map(acc => <option key={acc.id} value={acc.id} className="text-slate-900">{acc.name}{accountBalancesAvailable && Number.isFinite(acc.balance) ? ` (₹${Number(acc.balance).toLocaleString('en-IN')})` : ''}</option>)}</optgroup>
    {type === 'transfer' && <optgroup label="Savings Vaults">{vaults.map(vault=><option key={vault.id} value={vaultChoice(vault.id)}>{vault.name}</option>)}</optgroup>}
    <option value="NEW" className="font-bold text-indigo-400">+ Create New Account</option>
  </>
  const selectedAccountObj = accounts.find(a => a.id === selectedAccount)
  const isCreditCardSource = selectedAccountObj?.type === 'credit_card' || selectedAccountObj?.type === 'credit' || selectedAccountObj?.type === 'pay_later'
  const loanRepayment = type==='transfer' && accounts.some(account=>account.id===targetAccount && account.type==='loan') && !vaultTransfer
  const showFeeInput = type === 'transfer' && (isCreditCardSource || selectedAccountObj?.type==='loan' || loanRepayment) && !vaultTransfer

  return (
    <FinancialModal title={isCreatingAccount ? 'Create New Account' : 'New Transaction'} eyebrow={isCreatingAccount ? 'Account' : 'Ledger entry'} onClose={() => handleClose()} closeLabel="Close transaction" busy={isSubmitting} className="financial-modal--transaction" motionKey={`${type}:${isCreatingAccount}:${newAccType}:${vaultTransfer}:${showFeeInput}:${loanRepayment}`}>
        {error && (
          <div role="alert" className="fm-error p-4 bg-rose-500/10 border border-rose-500/20 rounded-xl flex items-start text-sm text-rose-400">
            <AlertCircle className="w-5 h-5 mr-3 flex-shrink-0" />
            <span className="font-bold">{error}</span>
          </div>
        )}

        <ModalChangeContent selectionKey={isCreatingAccount?'account':'transaction'} className="fm-form-swap">{isCreatingAccount ? (
          /* INLINE ACCOUNT CREATION FORM */
          <form onSubmit={handleInlineAccountCreate} className="fm-form"><div className="fm-body"><div className="fm-grid">
            <div>
              <label className="text-xs font-semibold text-slate-400 uppercase">Account Name</label>
              <input aria-label="New account name" type="text" required value={newAccName} onChange={e => setNewAccName(e.target.value)} placeholder="e.g., HDFC Salary" className="w-full mt-1 bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-indigo-500/50" />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-400 uppercase">Account Type</label>
              <AppSelect aria-label="New account type" value={newAccType} onChange={e => {setNewAccType(e.target.value);if(e.target.value==='loan')setNewAccOpeningBalance('')}} className="w-full mt-1 bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-indigo-500/50 appearance-none">
                <option value="bank" className="text-slate-900">Bank Account</option>
                <option value="wallet" className="text-slate-900">Digital Wallet</option>
                <option value="cash" className="text-slate-900">Physical Cash</option>
                <option value="credit" className="text-slate-900">Credit Card</option>
                <option value="pay_later" className="text-slate-900">Pay Later</option><option value="loan" className="text-slate-900">Loan account</option>
              </AppSelect>
            </div>
            {(newAccType === 'credit' || newAccType === 'pay_later') && <div>
              <label className="text-xs font-semibold text-slate-400 uppercase">Approved credit limit</label>
              <input type="number" min="0.01" max="9999999999.99" step="0.01" required value={newAccCreditLimit} onChange={event => setNewAccCreditLimit(event.target.value)} className="w-full mt-1 bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-indigo-500/50" />
            </div>}
            {newAccType==='loan' && <div><label htmlFor="inline-loan-original">Original loan amount</label><input id="inline-loan-original" type="number" min="0.01" max="9999999999.99" step="0.01" required value={newLoanTerms.originalAmount} onChange={e=>setNewLoanTerms({...newLoanTerms,originalAmount:e.target.value})}/></div>}
            <div>
              <label className="text-xs font-semibold text-slate-400 uppercase"><ModalChangeText text={newAccType === 'credit' || newAccType === 'pay_later' || newAccType === 'loan' ? 'Outstanding balance' : 'Starting balance'}/></label>
              <input aria-label="New account opening balance" type="number" min="0" max="9999999999.99" step="0.01" required value={newAccOpeningBalance} onChange={event => setNewAccOpeningBalance(event.target.value)} className="w-full mt-1 bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-indigo-500/50" />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-400 uppercase">Start tracking from</label>
              <DateInput type="date" max={toIndiaDateInputValue()} required value={newAccOpeningDate} onChange={event => setNewAccOpeningDate(event.target.value)} className="w-full mt-1 color-scheme-dark bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-indigo-500/50" />
              <p className="mt-1 text-[11px] text-slate-500">Earlier ledger entries will be blocked for this account.</p>
            </div>
            {newAccType==='loan' && <div><label htmlFor="inline-loan-lender">Lender (optional)</label><input id="inline-loan-lender" value={newAccInstitution} onChange={e=>setNewAccInstitution(e.target.value)}/></div>}
            </div>{newAccType==='loan' && <ModalDisclosure className="fm-details" summary="Loan terms & repayment plan"><LoanTermsFields value={newLoanTerms} onChange={setNewLoanTerms} dueDay={newLoanDueDay} onDueDay={setNewLoanDueDay} statementDay={newLoanStatementDay} onStatementDay={setNewLoanStatementDay} disabled={isSubmitting}/></ModalDisclosure>}</div><div className="fm-footer">
              <button type="button" onClick={() => {
                setIsCreatingAccount(false)
              }} className="flex-1 py-3 bg-white/5 hover:bg-white/10 text-white rounded-xl font-bold transition-colors">Back</button>
              <button type="submit" disabled={isSubmitting} className="flex-1 flex justify-center py-3 bg-indigo-500 hover:bg-indigo-600 text-white rounded-xl font-bold transition-all shadow-[0_0_15px_rgba(99,102,241,0.3)] disabled:opacity-50">
                {isSubmitting ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Save Account'}
              </button>
            </div>
          </form>
        ) : (
          /* MAIN TRANSACTION FORM */
          <>
            <form onChangeCapture={() => { if (!isSubmittingRef.current) releaseNavigationBlockerRef.current = false }} onSubmit={handleSubmit} className="fm-form transaction-entry-form">
              
              <div className="fm-body">
              <LiquidGlassSwitcher activeKey={type} label="Transaction type" className="app-modal-liquid-switcher w-full">
                {(['expense', 'income', 'transfer'] as const).map((t) => (
                  <button
                    key={t} type="button" onClick={() => changeType(t)}
                    {...liquidGlassItemProps(t, type === t, 'min-w-0 flex-1 gap-1 px-2 py-2 text-xs font-medium capitalize sm:text-sm')}
                  >
                    {t === 'expense' && <ArrowDownRight className={`w-4 h-4 ${type === t ? 'text-rose-400' : ''}`} />}
                    {t === 'income' && <ArrowUpRight className={`w-4 h-4 ${type === t ? 'text-emerald-400' : ''}`} />}
                    {t === 'transfer' && <ArrowRightLeft className={`w-4 h-4 ${type === t ? 'text-indigo-400' : ''}`} />}
                    <span>{t}</span>
                  </button>
                ))}
              </LiquidGlassSwitcher>

              <div className="fm-money-date">
                <div className="fm-money">
                  <label htmlFor="transaction-amount"><ModalChangeText text={loanRepayment?'Principal paid':'Amount'}/></label>
                  <div className="flex items-center justify-center text-4xl md:text-5xl font-black">
                    <IndianRupee className="w-8 h-8 md:w-10 md:h-10 text-white/50 mr-1" />
                    <input id="transaction-amount" aria-label={loanRepayment?'Principal paid':'Amount'} type="number" step="0.01" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} className={`bg-transparent border-none outline-none text-center w-full max-w-[200px] placeholder:text-white/20 appearance-none ${type === 'income' ? 'text-emerald-400' : type === 'expense' ? 'text-rose-400' : 'text-white'}`} required disabled={isSubmitting} />
                  </div>
                </div>
                <div className="fm-date">
                  <label htmlFor="transaction-occurrence-date" className="text-xs font-semibold tracking-wide text-white/50 uppercase">Occurrence date</label>
                  <DateInput id="transaction-occurrence-date" type="date" value={vaultTransfer ? toIndiaDateInputValue() : transactionDate} readOnly={vaultTransfer} aria-describedby={vaultTransfer ? 'vault-transfer-note' : undefined} onChange={event => setTransactionDate(event.target.value)} required disabled={isSubmitting} className="w-full color-scheme-dark bg-black/20 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-indigo-500/50" />
                </div>
              </div>

              {loanRepayment && <div className="fm-field fm-wide"><label htmlFor="loan-repayment-charges">Interest and fees (additional)</label><input id="loan-repayment-charges" type="number" min="0" step="0.01" placeholder="0.00" value={feeAmount} onChange={e=>setFeeAmount(e.target.value)} disabled={isSubmitting}/><p className="account-edit-help">Enter principal in the amount field above. Total paid from the source account: {formatINR(Number(amount || 0)+Number(feeAmount || 0))}. Interest and fees count as expenses and do not reduce principal.</p></div>}
              <div className="fm-grid">
              <div className="fm-field" data-fm-motion="transaction-description">
                <label htmlFor="transaction-description">Description</label>
                <input id="transaction-description" type="text" placeholder="e.g., Rent Payment, Groceries" value={vaultTransfer ? vaultDescription : description} readOnly={vaultTransfer} onChange={(e) => setDescription(e.target.value)} className="w-full bg-black/20 border border-white/10 rounded-xl px-4 py-3 text-white placeholder:text-white/20 outline-none focus:border-indigo-500/50 transition-colors" required disabled={isSubmitting} />
              </div>

              <div className="fm-transfer-accounts" data-transfer={type === 'transfer'}>
                {type !== 'transfer' && (
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-slate-400">{type === 'income' ? 'Received into more than one place?' : 'Paid from more than one account?'}</span>
                    <button type="button" role="switch" aria-checked={splitMode} aria-label="Split across accounts" disabled={isSubmitting}
                      onClick={() => { setSplitMode(value => !value); setError(null) }}
                      className={`relative h-6 w-11 shrink-0 rounded-full border transition-colors disabled:opacity-50 ${splitMode ? 'border-emerald-400/60 bg-emerald-500/40' : 'border-white/15 bg-white/10'}`}>
                      <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-transform ${splitMode ? 'translate-x-5' : 'translate-x-0.5'}`} />
                    </button>
                  </div>
                )}
                {splitMode && type !== 'transfer' ? (
                  <div className="min-w-0 flex-1 flex flex-col gap-2" data-fm-motion="transaction-source">
                    <p className="text-xs font-semibold tracking-wide text-white/50 uppercase">{type === 'income' ? 'Received into' : 'Paid from'}</p>
                    {splitRows.map((row, index) => (
                      <div key={row.key} className="grid grid-cols-[1fr_120px_auto] items-center gap-2">
                        <AppSelect aria-label={`${type === 'income' ? 'Receiving' : 'Paying'} account ${index + 1}`} value={row.accountId} onChange={(e) => setSplitRows(rows => rows.map(item => item.key === row.key ? { ...item, accountId: e.target.value } : item))} disabled={isSubmitting} className="min-w-0 w-full bg-black/20 border border-white/10 rounded-xl px-3 py-2 text-white outline-none focus:border-indigo-500/50 appearance-none">
                          <option value="">Choose account</option>
                          {accounts.map(acc => <option key={acc.id} value={acc.id} className="text-slate-900">{acc.name}</option>)}
                        </AppSelect>
                        <input aria-label={`Amount ${index + 1}`} type="number" min="0.01" step="0.01" placeholder="0.00" value={row.amount} disabled={isSubmitting} onChange={(e) => setSplitRows(rows => rows.map(item => item.key === row.key ? { ...item, amount: e.target.value } : item))} className="min-w-0 rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-right text-sm text-white outline-none placeholder:text-white/35 focus:border-emerald-400/60" />
                        {splitRows.length > 2 ? <button type="button" aria-label={`Remove line ${index + 1}`} disabled={isSubmitting} onClick={() => setSplitRows(rows => rows.filter(item => item.key !== row.key))} className="grid h-9 w-9 place-items-center rounded-full border border-white/10 text-slate-300 hover:bg-white/5"><X className="h-4 w-4" /></button> : <span className="w-9" />}
                      </div>
                    ))}
                    {splitRows.length < MAX_SPLIT_LINES && <button type="button" disabled={isSubmitting} onClick={() => setSplitRows(rows => [...rows, newSplitRow()])} className="self-start text-xs font-semibold text-emerald-300 hover:text-emerald-200">+ Add another account</button>}
                    {(() => {
                      const totalCents = toSplitCents(amount)
                      const enteredCents = splitRows.reduce((sum, row) => sum + toSplitCents(row.amount), 0)
                      const leftCents = totalCents - enteredCents
                      return (
                        <div className="flex items-center justify-between rounded-xl bg-white/5 px-3 py-2 text-xs">
                          <span className="text-slate-400">Entered {formatSplitRupees(enteredCents)} of {formatSplitRupees(totalCents)}</span>
                          <span className={leftCents === 0 && totalCents > 0 ? 'text-emerald-300' : 'text-amber-300'}>{totalCents === 0 ? 'Enter the total above' : leftCents === 0 ? 'Matches total' : leftCents > 0 ? `${formatSplitRupees(leftCents)} left to assign` : `${formatSplitRupees(-leftCents)} too much`}</span>
                        </div>
                      )
                    })()}
                  </div>
                ) : (
                <div className="min-w-0 flex-1 flex flex-col space-y-1" data-fm-motion="transaction-source">
                  <label htmlFor="transaction-account"><ModalChangeText text={type === 'income' ? 'To Account' : 'From Account'}/></label>
                  <AppSelect id="transaction-account" aria-label={type === 'income' ? 'To Account' : 'From Account'} value={selectedAccount} onChange={(e) => {
                    changeEndpoint(e.target.value, true)
                  }} className="min-w-0 w-full bg-black/20 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-indigo-500/50 transition-colors appearance-none" required disabled={isSubmitting}>
                    {endpointOptions(true)}
                  </AppSelect>
                </div>
                )}
                <ModalPresence show={type === 'transfer'} axis="opacity">
                  <div className="min-w-0 flex-1 flex flex-col space-y-1">
                    <label htmlFor="transaction-target-account" className="text-xs font-semibold tracking-wide text-white/50 uppercase">To Account</label>
                    <AppSelect id="transaction-target-account" value={targetAccount} onChange={(e) => {
                      changeEndpoint(e.target.value, false)
                    }} className="min-w-0 w-full bg-black/20 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-indigo-500/50 transition-colors appearance-none" required disabled={isSubmitting}>
                      {endpointOptions(false)}
                    </AppSelect>
                  </div>
                </ModalPresence>
              </div>
              </div>
              {type === 'transfer' && vaultsLoading && <p className="text-xs text-[var(--muted)]">Loading savings vaults...</p>}
              {type === 'transfer' && vaultLoadError && <p role="status" className="text-xs text-[var(--muted)]">Savings vaults are unavailable. Account transfers are still available.</p>}
              <ModalPresence show={vaultTransfer}><p data-fm-motion="vault-note" id="vault-transfer-note" className="rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] p-3 text-xs leading-5 text-[var(--muted)]"><ModalChangeText text={separateVault ? (fromVault?'Moves savings from this vault into the selected account.':'Moves money from the selected account into this separate vault.') : (fromVault ? 'Releases reserved money back to spendable cash. Your account balance stays unchanged.' : 'Reserves money from spendable cash. Your account balance stays unchanged.')}/> Net worth stays unchanged. Recorded today with a linked vault history entry; internet connection required.</p></ModalPresence>
              {!vaultTransfer && isCreditCardSource && <ModalDisclosure className="fm-credit-help" summary={<><Info size={14} aria-hidden="true"/><span>About credit limits</span></>}><p role="note">Credit limit is shown for tracking. Statement interest and fees can take the recorded balance over the limit.</p></ModalDisclosure>}
              {!vaultTransfer && <ModalDisclosure className="fm-details" summary="Advanced options">
                <div className="fm-grid">
                  <section className="rounded-xl border border-white/10 bg-white/5 p-3 space-y-3">
                    <h3 className="text-sm font-semibold">Repeat entry</h3>
                    {templates.length > 0 && <div className="flex gap-2">
                      <AppSelect aria-label="Use saved transaction template" value={selectedTemplateId} onChange={event => { setSelectedTemplateId(event.target.value); const template = templates.find(item => item.id === event.target.value); if (template) applyTemplate(template) }} className="min-w-0 flex-1 rounded-xl border border-white/10 bg-slate-900 px-3 py-2.5 text-sm text-white">
                        <option value="">Start from a saved template</option>{templates.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                      </AppSelect>
                      <button type="button" disabled={!selectedTemplateId} onClick={() => { const selected = templates.find(item => item.id === selectedTemplateId); if (selected && window.confirm(`Delete the “${selected.name}” template?`)) { void deleteTemplate(selected.id); setSelectedTemplateId('') } }} aria-label="Delete selected template" className="rounded-xl border border-white/10 px-3 text-slate-400 hover:text-rose-300 disabled:opacity-30"><Trash2 className="w-4 h-4" /></button>
                    </div>}
                    <div className="flex gap-2"><input value={templateName} maxLength={48} onChange={event => setTemplateName(event.target.value)} placeholder="Name this draft" className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/20 px-3 py-2.5 text-sm text-white placeholder:text-white/30" /><button type="button" disabled={templateBusy || !templateName.trim()} onClick={() => void saveTemplate()} className="inline-flex items-center gap-2 rounded-xl bg-indigo-500/20 px-3 py-2 text-sm font-semibold text-indigo-200 disabled:opacity-40"><BookmarkPlus className="w-4 h-4" />Save</button></div>
                    <p className="text-[11px] text-slate-400">Templates start a fresh draft dated today. Contacts, transaction IDs, and completed workflow state are never copied.</p>
                  </section>
                  <div className="flex flex-col items-center gap-2">
                    <input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" capture="environment" className="hidden" ref={fileInputRef} onChange={e => { const file = e.target.files?.[0]; if (file) void processFile(file) }} />
                    <button type="button" onClick={openReceiptScanner} disabled={isAiScanning || isSubmitting || geminiKeyConfigured === null} className="flex items-center px-4 py-2 bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 rounded-xl text-sm font-bold hover:bg-indigo-500/30 transition-all disabled:opacity-50">
                      {isAiScanning ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Scanning receipt...</> : <><Camera className="w-4 h-4 mr-2" /> Scan receipt</>}
                    </button>
                    {aiScanStatus && <p role="status" className="mt-2 text-xs text-[var(--muted)]">{aiScanStatus}</p>}
                    {showGeminiKeyPrompt && <FinancialModal title="Connect an AI" eyebrow="Receipt scanning" onClose={() => setShowGeminiKeyPrompt(false)}><div className="fm-body"><p className="text-sm text-[var(--muted)]">Add an image-capable AI connection in Settings. Your enabled models are tried in your chosen order when you start a scan.</p></div><footer className="fm-footer"><button type="button" onClick={() => setShowGeminiKeyPrompt(false)}>Later</button><button type="button" className="fm-primary" onClick={() => { setShowGeminiKeyPrompt(false); handleClose(true); window.location.assign('/settings?section=integrations') }}>Open Settings</button></footer></FinancialModal>}
                    <p className="text-xs text-white/45 text-center">Receipt images are sent to Google Gemini. Review the fields before saving.</p>
                  </div>
                  <ModalPresence show={showFeeInput && !loanRepayment}>
                    <div data-fm-motion="transaction-fee" className="flex flex-col items-center justify-center space-y-1 py-3 bg-rose-500/10 rounded-2xl border border-rose-500/20">
                      <label htmlFor="transaction-fee" className="text-rose-400/80 text-xs font-semibold uppercase tracking-wider">Gateway processing fee (₹)</label>
                      <div className="flex items-center justify-center text-2xl font-black">
                        <input id="transaction-fee" type="number" min="0" step="0.01" placeholder="0.00" value={feeAmount} onChange={(e) => setFeeAmount(e.target.value)} className="bg-transparent border-none outline-none text-center w-full max-w-[150px] text-rose-400 placeholder:text-rose-400/30 appearance-none" disabled={isSubmitting} />
                      </div>
                    </div>
                  </ModalPresence>
                  <TransactionReferencePicker ownerId={currentUserId} value={referenceTags} onChange={setReferenceTags} query={searchQuery} onQueryChange={setSearchQuery} disabled={isSubmitting} />
                </div>
              </ModalDisclosure>}

              </div>
              <footer className="fm-footer"><button type="submit" disabled={isSubmitting || (vaultTransfer && vaultsLoading)} className="w-full flex items-center justify-center py-4 mt-2 rounded-xl bg-white text-slate-900 font-bold text-lg hover:bg-slate-200 transition-all shadow-[0_0_20px_rgba(255,255,255,0.1)] hover:shadow-[0_0_25px_rgba(255,255,255,0.2)] disabled:opacity-50">
                {isSubmitting ? <Loader2 className="w-6 h-6 animate-spin" /> : <ModalChangeText text={vaultTransfer ? (fromVault ? 'Record withdrawal' : 'Record contribution') : 'Log Transaction'}/>}
              </button></footer>
            </form>
          </>
        )}</ModalChangeContent>
    </FinancialModal>
  )
}
