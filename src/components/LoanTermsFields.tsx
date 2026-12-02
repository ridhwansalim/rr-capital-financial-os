import DateInput from './ui/DateInput'
import AppSelect from './ui/AppSelect'
import type { LoanTermsDraft } from '../lib/loanTerms'
import './account-entry.css'

export default function LoanTermsFields({value,onChange,dueDay,onDueDay,statementDay,onStatementDay,disabled=false,includeOriginal=false}:{value:LoanTermsDraft;onChange:(value:LoanTermsDraft)=>void;dueDay:string;onDueDay:(value:string)=>void;statementDay:string;onStatementDay:(value:string)=>void;disabled?:boolean;includeOriginal?:boolean}) {
  const set = (key:keyof LoanTermsDraft,next:string) => onChange({...value,[key]:next})
  return <div className="account-create-grid account-create-extras">
    {includeOriginal && <label className="account-create-field"><span>Original loan amount</span><input aria-label="Original loan amount" type="number" min="0.01" max="9999999999.99" step="0.01" value={value.originalAmount} onChange={e=>set('originalAmount',e.target.value)} disabled={disabled}/></label>}
    <label className="account-create-field"><span>Loan start date</span><DateInput aria-label="Loan start date" value={value.startedOn} onChange={e=>set('startedOn',e.target.value)} disabled={disabled}/></label>
    <label className="account-create-field"><span>Loan end / maturity date</span><DateInput aria-label="Loan end date" min={value.startedOn || undefined} value={value.endsOn} onChange={e=>set('endsOn',e.target.value)} disabled={disabled}/></label>
    <label className="account-create-field"><span>Total tenure (months)</span><input aria-label="Loan tenure" type="number" min="1" max="600" step="1" value={value.tenureMonths} onChange={e=>set('tenureMonths',e.target.value)} disabled={disabled}/></label>
    <label className="account-create-field"><span>Monthly EMI (total payment)</span><input aria-label="Monthly loan EMI" type="number" min="0.01" max="9999999999.99" step="0.01" value={value.monthlyEmi} onChange={e=>set('monthlyEmi',e.target.value)} disabled={disabled}/></label>
    <label className="account-create-field"><span>Payment due day</span><input aria-label="Loan payment due day" type="number" min="1" max="31" step="1" value={dueDay} onChange={e=>onDueDay(e.target.value)} disabled={disabled}/></label>
    <label className="account-create-field"><span>Bill / statement day (optional)</span><input aria-label="Loan statement day" type="number" min="1" max="31" step="1" value={statementDay} onChange={e=>onStatementDay(e.target.value)} disabled={disabled}/></label>
    <label className="account-create-field"><span>Annual interest rate (%)</span><input aria-label="Loan annual interest rate" type="number" min="0" max="1000" step="0.0001" value={value.interestRate} onChange={e=>set('interestRate',e.target.value)} disabled={disabled}/></label>
    <label className="account-create-field"><span>Interest method</span><AppSelect aria-label="Loan interest method" value={value.interestType} onChange={e=>set('interestType',e.target.value)} disabled={disabled}><option value="unknown">Not specified</option><option value="reducing">Reducing balance</option><option value="flat">Flat rate</option></AppSelect></label>
    <p className="account-create-notes account-edit-help">Copy these terms from your lender. They are reference details; they do not post payments or calculate interest automatically. Calendar manages repayment dates.</p>
  </div>
}
