import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const isWindows = process.platform === 'win32'
const npxCommand = isWindows ? 'npx.cmd' : 'npx'

if (!process.argv.includes('--execute')) {
  console.error('This test writes two accounts and two transactions to the linked Supabase project.')
  console.error('Run it only when you intend to retain those records: node scripts/verify-req7.mjs --execute')
  process.exit(2)
}

function sqlText(value) {
  return `'${String(value).replaceAll("'", "''")}'`
}

function runSupabaseQuery(sqlFile) {
  const result = spawnSync(
    npxCommand,
    ['--yes', 'supabase', 'db', 'query', '--linked', '--file', sqlFile],
    { cwd: repoRoot, encoding: 'utf8', shell: isWindows, windowsHide: true },
  )
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(`Supabase CLI failed (exit ${result.status ?? 'unknown'}).\n${result.stderr || result.stdout}`)
  }
  return `${result.stdout || ''}${result.stderr || ''}`
}

const runId = `${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}-${randomUUID().slice(0, 8)}`
const poolId = randomUUID()
const masterId = randomUUID()
const childId = randomUUID()
const masterRequestId = randomUUID()
const childRequestId = randomUUID()
const poolName = `REQ7 AUTO TEST POOL ${runId}`
const masterName = `REQ7 AUTO MASTER ${runId}`
const childName = `REQ7 AUTO CHILD ${runId}`
const masterDescription = `REQ7 AUTO TEST MASTER SPEND ${runId}`
const childDescription = `REQ7 AUTO TEST CHILD SPEND ${runId}`

const sql = `
BEGIN;

-- Resolve the current app owner from the exact visible test transaction marker.
-- If it is missing or ambiguous, the assertion below aborts before any insert.
SELECT set_config(
  'request.jwt.claim.sub',
  COALESCE((
    SELECT owner_id::text
    FROM (
      SELECT DISTINCT t.owner_id
      FROM public.transactions t
      JOIN public.accounts a ON a.id = t.from_account_id
      WHERE a.name = 'Test'
        AND t.description = 'Fee'
        AND t.amount = 500
        AND t.status = 'COMPLETED'
    ) AS app_owner_candidates
  ), ''),
  true
);

SET LOCAL ROLE authenticated;

DO $req7$
DECLARE
  v_candidate_count integer;
  v_owner uuid;
  v_master_balance numeric;
  v_child_balance numeric;
  v_combined numeric;
  v_available numeric;
  v_utilization numeric;
  v_over_limit boolean;
BEGIN
  SELECT count(*) INTO v_candidate_count
  FROM (
    SELECT DISTINCT t.owner_id
    FROM public.transactions t
    JOIN public.accounts a ON a.id = t.from_account_id
    WHERE a.name = 'Test'
      AND t.description = 'Fee'
      AND t.amount = 500
      AND t.status = 'COMPLETED'
  ) AS app_owner_candidates;

  IF v_candidate_count <> 1 THEN
    RAISE EXCEPTION 'Expected exactly one current app owner from the visible Test/Fee marker; found %. No test rows were committed.', v_candidate_count;
  END IF;

  SELECT owner_id INTO v_owner
  FROM (
    SELECT DISTINCT t.owner_id
    FROM public.transactions t
    JOIN public.accounts a ON a.id = t.from_account_id
    WHERE a.name = 'Test'
      AND t.description = 'Fee'
      AND t.amount = 500
      AND t.status = 'COMPLETED'
  ) AS app_owner_candidates
  LIMIT 1;

  IF auth.uid() IS DISTINCT FROM v_owner THEN
    RAISE EXCEPTION 'Authenticated test identity did not resolve to the owner of the visible app marker. No test rows were committed.';
  END IF;

  INSERT INTO public.shared_credit_limit_groups (id, owner_id, name, credit_limit)
  VALUES ('${poolId}'::uuid, v_owner, ${sqlText(poolName)}, 50000);

  INSERT INTO public.accounts
    (id, owner_id, name, type, credit_limit, opening_balance, opening_date,
     credit_limit_group_id, card_network, notes)
  VALUES
    ('${masterId}'::uuid, v_owner, ${sqlText(masterName)}, 'credit', 50000, 0, current_date,
     '${poolId}'::uuid, 'Test', 'Requirement 7 automated shared-pool test; retained by user request'),
    ('${childId}'::uuid, v_owner, ${sqlText(childName)}, 'credit', 50000, 0, current_date,
     '${poolId}'::uuid, 'Test', 'Requirement 7 automated shared-pool test; retained by user request');

  PERFORM public.post_ledger_transaction(
    '${masterRequestId}'::uuid, '${masterId}'::uuid, NULL,
    10000, 0, ${sqlText(masterDescription)}, now(), NULL, NULL, NULL, NULL
  );
  PERFORM public.post_ledger_transaction(
    '${childRequestId}'::uuid, '${childId}'::uuid, NULL,
    41000, 0, ${sqlText(childDescription)}, now(), NULL, NULL, NULL, NULL
  );

  SELECT balance INTO v_master_balance
  FROM public.account_balances WHERE id = '${masterId}'::uuid;
  SELECT balance INTO v_child_balance
  FROM public.account_balances WHERE id = '${childId}'::uuid;
  SELECT combined_outstanding, available_credit, utilization_percent, is_over_limit
    INTO v_combined, v_available, v_utilization, v_over_limit
  FROM public.shared_credit_pool_balances WHERE id = '${poolId}'::uuid;

  IF v_master_balance IS DISTINCT FROM -10000::numeric THEN
    RAISE EXCEPTION 'Master ledger assertion failed: expected balance -10000, got %', v_master_balance;
  END IF;
  IF v_child_balance IS DISTINCT FROM -41000::numeric THEN
    RAISE EXCEPTION 'Child ledger assertion failed: expected balance -41000, got %', v_child_balance;
  END IF;
  IF v_combined IS DISTINCT FROM 51000::numeric
     OR v_available IS DISTINCT FROM -1000::numeric
     OR round(v_utilization, 2) IS DISTINCT FROM 102.00::numeric
     OR v_over_limit IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Pool assertion failed: combined=%, available=%, utilization=%, over_limit=%',
      v_combined, v_available, v_utilization, v_over_limit;
  END IF;
END
$req7$;

SELECT json_build_object(
  'status', 'PASS',
  'run_id', ${sqlText(runId)},
  'pool', ${sqlText(poolName)},
  'credit_limit', p.credit_limit,
  'master_card', json_build_object('name', m.name, 'outstanding', -mb.balance),
  'child_card', json_build_object('name', c.name, 'outstanding', -cb.balance),
  'combined_outstanding', p.combined_outstanding,
  'available_credit', p.available_credit,
  'utilization_percent', round(p.utilization_percent, 2),
  'over_limit', p.is_over_limit,
  'retained_test_data', true
) AS req7_result
FROM public.shared_credit_pool_balances p
JOIN public.accounts m ON m.id = '${masterId}'::uuid
JOIN public.accounts c ON c.id = '${childId}'::uuid
JOIN public.account_balances mb ON mb.id = m.id
JOIN public.account_balances cb ON cb.id = c.id
WHERE p.id = '${poolId}'::uuid;

COMMIT;
`

const tempDir = await mkdtemp(join(tmpdir(), 'rr-capital-req7-'))
const sqlPath = join(tempDir, 'verify-req7.sql')

try {
  await writeFile(sqlPath, sql, 'utf8')
  const output = runSupabaseQuery(sqlPath)
  if (!output.includes('REQ7 AUTO TEST') && !output.includes('req7_result')) {
    throw new Error(`Supabase returned no Requirement 7 result payload.\n${output}`)
  }
  console.log('Requirement 7 Supabase integration self-test completed.')
  console.log(`Run ID: ${runId}`)
  console.log(`Visible test cards: ${masterName} and ${childName}`)
  console.log('SQL assertions passed: master -10000, child -41000, combined 51000, available -1000, utilization 102%, over-limit true.')
  console.log('Test account and transaction rows were committed and retained as requested.')
  console.log('\nSupabase CLI output:\n')
  console.log(output.trim())
} finally {
  await rm(tempDir, { recursive: true, force: true })
}
