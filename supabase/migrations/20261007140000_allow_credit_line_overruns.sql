-- Credit limits remain visible for utilization and warning UI, but they are a
-- soft logging threshold. Bank fees/interest and statement-matching entries
-- must be recordable even when they take the outstanding amount over a limit.
-- Account ownership, opening-date, account-type, and ledger-shape guards stay
-- enforced by their independent transaction triggers.
DROP TRIGGER IF EXISTS z_validate_credit_line_limit ON public.transactions;
DROP TRIGGER IF EXISTS zz_validate_account_credit_timeline ON public.transactions;

NOTIFY pgrst, 'reload schema';
