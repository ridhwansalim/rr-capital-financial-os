const tables = new Set(['accounts','account_members','account_health_settings','shared_credit_limit_groups','transactions','transaction_categories','obligations','debt_adjustments','settlements','recurring_emis','chittis','contacts','split_groups','budget_envelopes','savings_goals','savings_goal_contributions','shopping_lists','shopping_list_items','savings_vaults','savings_vault_movements'])
const rpcs = new Set(['update_account_profile_and_adjustment_with_secondary_owner','update_account_profile_and_adjustment','post_ledger_transaction','post_ledger_transaction_with_references','correct_ledger_transaction','void_ledger_transaction','set_transaction_category','process_p2p_transaction','process_p2p_transaction_funded','request_settlement','request_debt_adjustment','decide_debt_adjustment','decline_settlement','dismiss_declined_settlement','process_group_split','process_group_split_funded','record_obligation_repayments','correct_payment_group','void_split_bill','undo_repayment','request_split_change','decide_split_change','cancel_split_change','request_repayment_undo','mark_split_change_reopened','save_split_group','accept_split_share','accept_p2p_emi','propose_p2p_emi','cancel_owned_emi','pay_bank_emi','claim_chitti_pot','pay_chitti_installment','set_historical_installment_status','merge_shadow_contact','adjust_savings_vault_balance','create_savings_vault','update_loan_account_details','pay_loan_installment'])

/** Invalidate only acknowledged data writes, never auth, preference or read RPCs. */
export function isPageDataMutation(pathname: string, method: string): boolean {
  if (['GET','HEAD','OPTIONS'].includes(method.toUpperCase())) return false
  const parts = pathname.split('/').filter(Boolean)
  if (parts[0] !== 'rest' || parts[1] !== 'v1') return false
  return parts[2] === 'rpc' ? rpcs.has(parts[3]) : tables.has(parts[2])
}
