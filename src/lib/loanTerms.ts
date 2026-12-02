export type LoanTerms = {
  loan_original_amount?: number | null
  loan_started_on?: string | null
  loan_ends_on?: string | null
  loan_tenure_months?: number | null
  loan_monthly_emi?: number | null
  loan_interest_rate?: number | null
  loan_interest_type?: string | null
}
export type LoanTermsDraft = {originalAmount:string; startedOn:string; endsOn:string; tenureMonths:string; monthlyEmi:string; interestRate:string; interestType:string}
export function loanTermsDraft(terms:LoanTerms = {}):LoanTermsDraft {
  return {originalAmount:terms.loan_original_amount==null?'':String(terms.loan_original_amount),startedOn:terms.loan_started_on || '',endsOn:terms.loan_ends_on || '',tenureMonths:terms.loan_tenure_months==null?'':String(terms.loan_tenure_months),monthlyEmi:terms.loan_monthly_emi==null?'':String(terms.loan_monthly_emi),interestRate:terms.loan_interest_rate==null?'':String(terms.loan_interest_rate),interestType:terms.loan_interest_type || 'unknown'}
}
export function loanTermsPayload(draft:LoanTermsDraft):LoanTerms {
  const numeric = (value:string) => value.trim()===''?null:Number(value)
  return {loan_original_amount:numeric(draft.originalAmount),loan_started_on:draft.startedOn || null,loan_ends_on:draft.endsOn || null,loan_tenure_months:numeric(draft.tenureMonths),loan_monthly_emi:numeric(draft.monthlyEmi),loan_interest_rate:numeric(draft.interestRate),loan_interest_type:draft.interestType}
}
