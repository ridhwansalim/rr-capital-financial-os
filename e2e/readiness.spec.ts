import { passkeyProvider } from '../src/lib/webauthn'
import { expect, test, type Page, type Route } from '@playwright/test'
import { currentRelease } from '../src/lib/releaseNotes'
import { formatINR } from '../src/lib/formatCurrency'

for (const theme of ['light','dark'] as const) for (const width of [1440,390]) test(`required initial setup ${theme} ${width}`, async ({ page }) => {
  const evidence = await installSyntheticBackend(page, theme)
  await page.emulateMedia({ reducedMotion: 'reduce' }); await page.setViewportSize({ width, height: 900 })
  let finished = false, failSave = true
  const saves: Record<string, unknown>[] = [], earlyFinance: string[] = []
  await page.route(`${backendOrigin}/rest/v1/profiles**`, route => fulfillJson(route, { ...syntheticProfile, username: finished ? 'rr_setup_test' : null, full_name: null, theme_mode: theme, onboarding_version: finished ? 1 : 0, onboarding_completed_at: finished ? '2026-11-04T00:00:00Z' : null }))
  await page.route(`${backendOrigin}/rest/v1/rpc/check_username_available`, route => fulfillJson(route, route.request().postDataJSON().p_username !== 'taken_name'))
  await page.route(`${backendOrigin}/rest/v1/rpc/complete_initial_setup`, async route => {
    saves.push(route.request().postDataJSON())
    if (failSave) { failSave = false; return fulfillJson(route, { message: 'Temporary failure', code: '40001' }, 409) }
    finished = true; await fulfillJson(route, '2026-11-04T00:00:00Z')
  })
  page.on('request', request => { if (!finished && /\/rest\/v1\/(accounts|transactions|contacts|recurring_emis)(\?|$)/.test(new URL(request.url()).pathname + new URL(request.url()).search)) earlyFinance.push(request.url()) })
  await page.goto('/ledger')
  const setup = page.getByRole('region', { name: 'Initial account setup' })
  await expect(setup).toBeVisible(); await expect(page.getByRole('complementary', { name: 'Workspace sidebar' })).not.toBeVisible()
  await page.screenshot({ path: `.qa-checkpoints/initial-setup-brand-${theme}-${width}.png`, fullPage: true })
  await setup.getByLabel('Username', { exact: true }).fill('taken_name'); await expect(setup.getByText('Already in use. Try another.', { exact: true })).toBeVisible()
  await expect(setup.getByRole('button', { name: 'Continue', exact: true })).toBeDisabled()
  await setup.getByLabel('Username', { exact: true }).fill('rr_setup_test'); await expect(setup.getByText('Available', { exact: true })).toBeVisible()
  await setup.getByRole('button', { name: 'Continue', exact: true }).click()
  await setup.getByRole('button', { name: theme === 'light' ? 'Light' : 'Dark', exact: true }).click()
  await setup.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(setup.getByRole('button', { name: 'Continue', exact: true })).toBeDisabled()
  if (theme === 'dark') {
    await setup.getByRole('radio', { name: 'Use PIN and autolock', exact: true }).check()
    await setup.getByLabel('Four-digit PIN', { exact: true }).fill('1234'); await setup.getByLabel('Confirm PIN', { exact: true }).fill('0000')
    await expect(setup.getByRole('button', { name: 'Continue', exact: true })).toBeDisabled()
    await setup.getByLabel('Confirm PIN', { exact: true }).fill('1234')
  } else await setup.getByRole('radio', { name: 'Keep autolock off', exact: true }).check()
  await setup.getByRole('button', { name: 'Continue', exact: true }).click()
  await setup.getByRole('button', { name: 'Mobile', exact: true }).click()
  await setup.getByRole('checkbox', { name: 'Accounts', exact: true }).check()
  await expect(setup.getByRole('checkbox', { name: 'Contacts', exact: true })).toBeDisabled()
  await setup.getByRole('checkbox', { name: 'Chittis', exact: true }).uncheck(); await setup.getByRole('checkbox', { name: 'Contacts', exact: true }).check()
  await setup.getByRole('button', { name: 'Move /contacts up', exact: true }).click()
  await setup.getByRole('button', { name: 'Desktop', exact: true }).click(); await setup.getByRole('checkbox', { name: 'Accounts', exact: true }).check()
  expect(earlyFinance).toEqual([])
  await setup.screenshot({ path: `.qa-checkpoints/initial-setup-nav-${theme}-${width}.png` })
  await setup.getByRole('button', { name: 'Finish setup', exact: true }).click(); await expect(setup.getByRole('alert')).toBeVisible(); await expect(setup).toBeVisible()
  await setup.getByRole('button', { name: 'Finish setup', exact: true }).click(); await expect(setup).not.toBeVisible({ timeout: 20000 })
  expect(saves[1]).toMatchObject({ p_username: 'rr_setup_test', p_theme_mode: theme, p_autolock_minutes: theme === 'dark' ? 3 : 0, p_navbar_layout: { mobileSelectedUrls: ['/ledger','/contacts','/accounts'], desktopSelectedUrls: ['/ledger','/calendar','/chittis','/accounts'] } })
  expect(JSON.stringify(saves)).not.toContain('1234')
  const local = await page.evaluate(() => ({ pin: localStorage.getItem('financial_os_pin'), hash: localStorage.getItem('financial_os_pin_hash'), autolock: localStorage.getItem('financial_os_autolock') }))
  expect(local.pin).toBeNull(); expect(local.autolock).toBe(String(theme === 'dark')); if (theme === 'dark') expect(local.hash).toMatch(/^pbkdf2-sha256\$/)
  await page.reload(); await expect(setup).not.toBeVisible()
  if (width >= 768) await expect(page.getByRole('complementary', { name: 'Workspace sidebar' })).toBeVisible()
  else await expect(page.getByRole('button', { name: 'Open more pages', exact: true })).toBeVisible()
  finished = false
  await page.evaluate(ownerId => window.dispatchEvent(new CustomEvent('rr:profile-reset', { detail: { ownerId } })), syntheticUserId)
  await expect(setup).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'Workspace sidebar' })).not.toBeVisible()
  expect(evidence.unexpectedOrigins).toEqual([])
})

test.describe('EMI account choices and help', () => {
  test.use({ hasTouch: true })
  for (const width of [1440, 390]) test(`EMI info stays optional and payment account can change ${width}`, async ({ page }) => {
    const evidence = await installSyntheticBackend(page, 'light')
    await page.emulateMedia({ reducedMotion: 'reduce' }); await page.setViewportSize({ width, height: 900 })
    const secondAccount = '10000000-0000-4000-a000-000000000085', emiId = '10000000-0000-4000-a000-000000000077'
    let mode = 'borrowed', paid = 0
    const requests: { source: unknown; month: unknown }[] = []
    await page.route(`${backendOrigin}/rest/v1/accounts**`, route => fulfillJson(route, [
      { id: syntheticAccountId, name: 'Default bank', type: 'bank' }, { id: secondAccount, name: 'Different bank', type: 'bank' },
    ]))
    await page.route(`${backendOrigin}/rest/v1/recurring_emis**`, route => fulfillJson(route, [{
      id: emiId, owner_id: syntheticUserId, name: 'Flexible payment account', type: mode, status: 'ACTIVE', amount: 10000,
      initiator_account_id: syntheticAccountId, related_obligation_id: '10000000-0000-4000-a000-000000000088',
      start_date: '2026-11-01', end_date: '2027-06-01', owner_months_paid: paid, counterparty_months_paid: 0,
    }]))
    for (const rpc of ['request_settlement', 'pay_bank_emi']) await page.route(`${backendOrigin}/rest/v1/rpc/${rpc}`, async route => {
      const data = route.request().postDataJSON()
      requests.push({ source: data.p_source_account_id || data.p_account_id, month: data.p_expected_month })
      paid++; await fulfillJson(route, '30000000-0000-4000-a000-000000000078')
    })
    page.on('dialog', dialog => void dialog.accept())
    await page.goto('/calendar'); await page.getByRole('button', { name: /Add Recurring/ }).click()
    const schedule = page.getByRole('dialog', { name: 'New EMI Schedule', exact: true })
    await expect(schedule.getByText(/Your own repayment schedule/)).toHaveCount(0)
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    const help = schedule.getByRole('button', { name: 'About this EMI schedule', exact: true })
    if (width === 1440) await help.hover(); else await help.tap()
    const hint = page.getByRole('tooltip')
    await expect(hint).toContainText('You can choose a different account for every installment')
    const bounds = await hint.boundingBox(); expect(bounds!.x).toBeGreaterThanOrEqual(0); expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width)
    await page.keyboard.press('Escape'); await expect(hint).not.toBeVisible(); await expect(schedule).toBeVisible()
    await expect(schedule.getByLabel('Default payment account', { exact: true })).toBeVisible()
    await schedule.screenshot({ path: `.qa-checkpoints/emi-info-clean-${width}.png` })
    await schedule.getByRole('button', { name: 'Close recurring plan', exact: true }).click()
    for (const nextMode of ['borrowed', 'lent']) {
      mode = nextMode; paid = 0; await page.reload()
      await page.getByRole('button', { name: nextMode === 'borrowed' ? 'Pay Peer' : 'Pay Bank', exact: true }).click()
      const payment = page.getByRole('dialog', { name: nextMode === 'borrowed' ? 'Send Payment to Peer' : 'Log Bank Payment', exact: true })
      await expect(payment.getByLabel('Pay From', { exact: true })).toHaveValue(syntheticAccountId)
      await payment.getByLabel('Pay From', { exact: true }).selectOption(secondAccount)
      await payment.getByRole('button', { name: 'Log Payment', exact: true }).click(); await expect(payment).not.toBeVisible()
      await page.getByRole('button', { name: nextMode === 'borrowed' ? 'Pay Peer' : 'Pay Bank', exact: true }).click()
      await expect(payment.getByLabel('Pay From', { exact: true })).toHaveValue(syntheticAccountId)
      await payment.getByRole('button', { name: 'Cancel', exact: true }).click()
    }
    expect(requests.map(request => request.source)).toEqual([secondAccount, secondAccount])
    expect(evidence.unexpectedOrigins).toEqual([])
  })
})

for (const width of [1440, 390]) test(`calendar schedule: existing loan and private people ${width}`, async ({ page }) => {
  const evidence = await installSyntheticBackend(page, 'light')
  await page.emulateMedia({ reducedMotion: 'reduce' }); await page.setViewportSize({ width, height: 900 })
  const loanId = '10000000-0000-4000-a000-000000000079'
  const schedules: Record<string, unknown>[] = [], contacts: Record<string, unknown>[] = [], proposals: Record<string, unknown>[] = [], financialWrites: string[] = []
  let failProposal = true
  await page.route(`${backendOrigin}/rest/v1/accounts**`, route => fulfillJson(route, [
    { id: syntheticAccountId, name: 'Repayment bank', type: 'bank' }, { id: loanId, name: 'Existing 80k loan', type: 'loan' },
  ]))
  await page.route(`${backendOrigin}/rest/v1/recurring_emis**`, async route => {
    if (route.request().method() === 'GET') return fulfillJson(route, [])
    schedules.push(route.request().postDataJSON()); await fulfillJson(route, [], 201)
  })
  await page.route(`${backendOrigin}/rest/v1/contacts**`, async route => {
    if (route.request().method() === 'GET') return fulfillJson(route, [])
    contacts.push(route.request().postDataJSON()); await fulfillJson(route, [], 201)
  })
  await page.route(`${backendOrigin}/rest/v1/rpc/search_users`, route => fulfillJson(route, []))
  await page.route(`${backendOrigin}/rest/v1/rpc/propose_p2p_emi`, async route => {
    proposals.push(route.request().postDataJSON())
    if (failProposal) { failProposal = false; return fulfillJson(route, { message: 'Temporary failure', code: '40001' }, 409) }
    await fulfillJson(route, null)
  })
  page.on('request', request => {
    if (request.method() === 'POST' && /\/rest\/v1\/(transactions|obligations|rpc\/(post_ledger_transaction|pay_loan_installment))/.test(request.url())) financialWrites.push(request.url())
  })
  page.on('dialog', dialog => void dialog.accept())
  await page.goto('/calendar')
  const open = async () => { await page.getByRole('button', { name: /Add Recurring/ }).click(); return page.getByRole('dialog', { name: 'New EMI Schedule', exact: true }) }
  const fillPlan = async (modal: ReturnType<Page['getByRole']>) => {
    await modal.getByPlaceholder('e.g., Phone installment').fill('Remaining eight installments')
    await modal.getByPlaceholder('5000', { exact: true }).fill('10000')
    await modal.getByLabel('Start Date', { exact: true }).fill('2026-12-05')
    await modal.getByLabel('End Date', { exact: true }).fill('2027-07-05')
  }
  let modal = await open(); await fillPlan(modal)
  await modal.getByLabel('Linked loan or credit account', { exact: true }).selectOption(loanId)
  await expectCompactModalFits(modal, width, 900)
  await modal.getByRole('button', { name: 'Save Personal EMI', exact: true }).click(); await expect(modal).not.toBeVisible()
  expect(schedules).toHaveLength(1)
  expect(schedules[0]).toMatchObject({ type: 'personal', amount: 10000, credit_account_id: loanId, owner_months_paid: 0, start_date: '2026-12-05', end_date: '2027-07-05' })
  expect(financialWrites).toEqual([]); expect(proposals).toHaveLength(0)
  for (const type of ['lent', 'borrowed']) {
    modal = await open(); await modal.locator(`[data-glass-key="${type}"]`).click(); await fillPlan(modal)
    const personLabel = type === 'lent' ? 'Who repays you?' : 'Who do you repay?'
    await modal.getByLabel(personLabel, { exact: true }).fill('My cousin')
    await modal.getByRole('button', { name: 'Add My cousin as private contact', exact: true }).click()
    await modal.getByPlaceholder('60000').fill('80000'); await modal.getByPlaceholder('1500').fill('0')
    await expectCompactModalFits(modal, width, 900)
    await modal.screenshot({ path: `.qa-checkpoints/calendar-private-${type}-${width}.png` })
    await modal.getByRole('button', { name: 'Send EMI Request', exact: true }).click()
    if (type === 'lent') {
      await expect(modal).toBeVisible(); await expect(modal.getByLabel(personLabel, { exact: true })).toHaveValue('My cousin')
      await modal.getByRole('button', { name: 'Send EMI Request', exact: true }).click()
    }
    await expect(modal).not.toBeVisible()
  }
  expect(contacts).toHaveLength(2); expect(proposals).toHaveLength(3)
  expect(proposals[0].p_shadow_contact_id).toBe(contacts[0].id); expect(proposals[1].p_shadow_contact_id).toBe(contacts[0].id)
  expect(proposals[2]).toMatchObject({ p_type: 'borrowed', p_shadow_contact_id: contacts[1].id, p_counterparty_profile_id: null })
  expect(evidence.unexpectedOrigins).toEqual([])
})

for (const theme of ['light', 'dark'] as const) for (const width of [1440, 390]) test(`standalone loan account: ${theme} ${width}`, async ({page}) => {
  const evidence = await installSyntheticBackend(page, theme)
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.setViewportSize({width, height:900})
  const writes: Record<string, unknown>[] = []
  await page.route(`${backendOrigin}/rest/v1/accounts**`, async route => {
    if (route.request().method() === 'GET') return fulfillJson(route, [])
    writes.push(route.request().postDataJSON())
    await fulfillJson(route, [], 201)
  })
  await page.goto('/accounts')
  await page.getByRole('button', {name:/Add Account/}).click()
  const modal = page.getByRole('dialog', {name:'Add New Account'})
  await modal.getByRole('button', {name:'Credit line', exact:true}).click()
  await modal.getByLabel('Account type', {exact:true}).selectOption('loan')
  await expect(modal.getByLabel('Credit limit', {exact:true})).not.toBeVisible()
  await expect(modal.getByLabel('Credit limit sharing', {exact:true})).not.toBeVisible()
  await modal.getByLabel('Account name', {exact:true}).fill('Existing personal loan')
  await modal.getByLabel('Original loan amount',{exact:true}).fill('100000')
  await modal.getByLabel('Outstanding', {exact:true}).fill('25000')
  await modal.getByLabel('Lender (optional)', {exact:true}).fill('Independent lender')
  await expect(modal.getByRole('button', {name:'Create Account',exact:true})).toBeInViewport()
  const geometry = await modal.evaluate(el => ({left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right,horizontal:el.scrollWidth-el.clientWidth}))
  expect(geometry.left).toBeGreaterThanOrEqual(0)
  expect(geometry.right).toBeLessThanOrEqual(width)
  expect(geometry.horizontal).toBeLessThanOrEqual(1)
  await modal.screenshot({path:`.qa-checkpoints/loan-account-${theme}-${width}.png`})
  await modal.getByRole('button', {name:'Create Account',exact:true}).click()
  await expect(modal).not.toBeVisible()
  expect(writes).toHaveLength(1)
  expect(writes[0]).toMatchObject({type:'loan',opening_balance:-25000,credit_limit:0,credit_limit_group_id:null,institution:'Independent lender'})
  expect(evidence.unexpectedOrigins).toEqual([])
})

for (const width of [1440, 390]) test(`loan account detail: repayment transfer ${width}`, async ({page}) => {
  const evidence = await installSyntheticBackend(page, 'light')
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.setViewportSize({width,height:900})
  const loanId = '10000000-0000-4000-a000-000000000079'
  const loan = {id:loanId,owner_id:syntheticUserId,name:'Existing lender loan',type:'loan',credit_limit:0,opening_balance:-25000,opening_date:'2026-01-01',institution:'Independent lender'}
  const bank = {id:syntheticAccountId,owner_id:syntheticUserId,name:'Repayment bank',type:'bank',credit_limit:0,opening_date:'2026-01-01'}
  await page.route(`${backendOrigin}/rest/v1/accounts**`, route => fulfillJson(route, new URL(route.request().url()).searchParams.has('id') ? [loan] : [bank,loan]))
  await page.route(`${backendOrigin}/rest/v1/account_balances**`, route => fulfillJson(route,[{id:loanId,balance:-25000},{id:syntheticAccountId,balance:50000}]))
  await page.goto(`/accounts/${loanId}`)
  await expect(page.getByText('Outstanding', {exact:true})).toBeVisible()
  await expect(page.getByText('Available credit', {exact:true})).not.toBeVisible()
  await page.getByRole('button', {name:'Record repayment',exact:true}).click()
  const modal = page.getByRole('dialog', {name:'New Transaction',exact:true})
  await expect(modal.getByLabel('To Account', {exact:true})).toHaveValue(loanId)
  await expect(modal.getByLabel('Description', {exact:true})).toHaveValue('Loan repayment · Existing lender loan')
  await expectCompactModalFits(modal,width,900)
  expect(evidence.tableMutations).toEqual([])
  expect(evidence.unexpectedOrigins).toEqual([])
})

for (const theme of ['light','dark'] as const) for (const viewport of [{width:1440,height:900},{width:390,height:852},{width:320,height:568}]) test(`separate vault opening balance: ${theme} ${viewport.width}`, async ({page})=>{
  const {evidence,rows} = await installVaultDetailFixtures(page,theme)
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.setViewportSize(viewport)
  const creates:Record<string,unknown>[]=[]
  await page.route(`${backendOrigin}/rest/v1/rpc/create_savings_vault`,async route=>{
    const p=route.request().postDataJSON();creates.push(p)
    const row={...rows[0],id:p.p_vault_id,name:p.p_name,target_amount:p.p_target_amount,current_balance:p.p_opening_balance,opening_balance:p.p_opening_balance,opening_date:p.p_opening_date,balance_mode:p.p_balance_mode,exclude_from_liquidity:p.p_exclude_from_liquidity}
    rows.push(row);await fulfillJson(route,row)
  })
  await page.goto('/vaults')
  for (const mode of ['separate']) {
    await page.getByRole('button',{name:'Create vault',exact:true}).click()
    const modal=page.getByRole('dialog',{name:'Create a savings vault',exact:true})
    await modal.getByLabel('Vault name',{exact:true}).fill(`${mode} opening test`)
    await modal.getByLabel('Starting balance',{exact:true}).fill('25000')
    await modal.getByLabel('Start tracking from',{exact:true}).fill('2023-11-04')
    await expect(modal.getByLabel('Vault funding basis',{exact:true})).toHaveCount(0)
    await expectCompactModalFits(modal,viewport.width,viewport.height)
    await expect(modal.getByRole('note')).toContainText('Vault money is held separately')
    await modal.screenshot({path:`.qa-checkpoints/vault-opening-${mode}-${theme}-${viewport.width}.png`})
    await modal.getByRole('button',{name:'Create vault',exact:true}).click()
    await expect(modal).not.toBeVisible()
    await page.getByRole('link',{name:`Open ${mode} opening test`,exact:true}).click()
    const detail=page.locator('.vault-detail-page')
    await expect(detail).toContainText('Starting balance')
    await expect(detail).toContainText('4 Nov 2023')
    await expect(detail.getByText(mode==='separate'?'Separate savings added to net worth':'Already included in account balances',{exact:false})).toBeVisible()
    await expect(detail.getByText('₹25,000.00',{exact:true})).toHaveCount(0)
    await page.goto('/vaults')
  }
  expect(creates).toHaveLength(1)
  expect(creates.map(p=>p.p_balance_mode)).toEqual(['separate'])
  for(const p of creates)expect(p).toMatchObject({p_opening_balance:25000,p_opening_date:'2023-11-04'})
  expect(evidence.tableMutations).toEqual([])
  expect(evidence.unexpectedOrigins).toEqual([])
})

test('vault opening accounting: dashboard keeps vault assets separate from bank balances',async({page})=>{
  const evidence=await installSyntheticBackend(page,'light',true)
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.setViewportSize({width:1440,height:900})
  await page.route(`${backendOrigin}/rest/v1/accounts**`,route=>fulfillJson(route,[{id:syntheticAccountId,owner_id:syntheticUserId,name:'Opening test bank',type:'bank',credit_limit:0}]))
  await page.route(`${backendOrigin}/rest/v1/account_balances**`,route=>fulfillJson(route,[{id:syntheticAccountId,balance:1000}]))
  await page.route(`${backendOrigin}/rest/v1/savings_vaults**`,route=>fulfillJson(route,[
    {id:'40000000-0000-4000-a000-000000000095',user_id:syntheticUserId,name:'Already in bank',balance_mode:'separate',current_balance:200,exclude_from_liquidity:true,target_amount:0},
    {id:'40000000-0000-4000-a000-000000000096',user_id:syntheticUserId,name:'Outside savings',balance_mode:'separate',current_balance:300,exclude_from_liquidity:true,target_amount:0},
  ]))
  await page.goto('/')
  await expect(page.locator('.ed-total').first()).toContainText('1,500.00')
  await expect(page.getByText('Spendable liquidity',{exact:true}).locator('..')).toContainText('1,000.00')
  expect(evidence.unexpectedOrigins).toEqual([])
})

for(const theme of ['light','dark'] as const) for(const width of [1440,390,320]) test(`loan terms and charges: creation and calendar ${theme} ${width}`,async({page})=>{
  const evidence=await installSyntheticBackend(page,theme)
  await page.emulateMedia({reducedMotion:'reduce'});await page.setViewportSize({width,height:900})
  const loanId='10000000-0000-4000-a000-000000000079', emiId='10000000-0000-4000-a000-000000000077'
  const loan={id:loanId,owner_id:syntheticUserId,name:'Loan with terms',type:'loan',credit_limit:0,opening_balance:-80000,opening_date:'2026-01-01'}
  const bank={id:syntheticAccountId,owner_id:syntheticUserId,name:'Repayment bank',type:'bank',credit_limit:0,opening_date:'2026-01-01'}
  const inserts:Record<string,unknown>[]=[],payments:Record<string,unknown>[]=[]
  await page.route(`${backendOrigin}/rest/v1/accounts**`,async route=>{
    if(route.request().method()==='GET')return fulfillJson(route,[loan,bank])
    inserts.push(route.request().postDataJSON());await fulfillJson(route,[],201)
  })
  await page.route(`${backendOrigin}/rest/v1/account_balances**`,route=>fulfillJson(route,[{id:loanId,balance:-80000},{id:syntheticAccountId,balance:25000}]))
  await page.route(`${backendOrigin}/rest/v1/recurring_emis**`,route=>fulfillJson(route,[{id:emiId,owner_id:syntheticUserId,name:'Loan EMI with charges',type:'personal',status:'ACTIVE',amount:5000,account_id:syntheticAccountId,credit_account_id:loanId,start_date:'2026-01-01',end_date:'2028-01-01',owner_months_paid:0,counterparty_months_paid:0}]))
  await page.route(`${backendOrigin}/rest/v1/rpc/list_installment_occurrences`,route=>fulfillJson(route,[{installment_number:1,due_date:'2026-11-04',amount:5000,status:'SCHEDULED',historical:false}]))
  await page.route(`${backendOrigin}/rest/v1/rpc/pay_loan_installment`,async route=>{payments.push(route.request().postDataJSON());await fulfillJson(route,'30000000-0000-4000-a000-000000000078')})
  page.on('dialog',dialog=>void dialog.accept())
  await page.goto('/accounts');await page.getByRole('button',{name:/Add Account/}).click()
  const account=page.getByRole('dialog',{name:'Add New Account'})
  await account.getByRole('button',{name:'Credit line',exact:true}).click();await account.getByLabel('Account type',{exact:true}).selectOption('loan')
  await account.getByLabel('Account name',{exact:true}).fill('Loan with terms')
  await account.getByLabel('Original loan amount',{exact:true}).fill('100000');await account.getByLabel('Outstanding',{exact:true}).fill('80000')
  await account.getByText('Loan terms & repayment plan',{exact:false}).click()
  await account.getByLabel('Loan start date',{exact:true}).fill('2025-11-04');await account.getByLabel('Loan end date',{exact:true}).fill('2027-11-04')
  await account.getByLabel('Loan tenure',{exact:true}).fill('24');await account.getByLabel('Monthly loan EMI',{exact:true}).fill('5000')
  await account.getByLabel('Loan payment due day',{exact:true}).fill('5');await account.getByLabel('Loan statement day',{exact:true}).fill('1')
  await account.getByLabel('Loan annual interest rate',{exact:true}).fill('12');await account.getByLabel('Loan interest method',{exact:true}).selectOption('reducing')
  await expect(account.getByRole('button',{name:'Create Account',exact:true})).toBeInViewport()
  await expect.poll(()=>account.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1)
  await account.screenshot({path:`.qa-checkpoints/loan-terms-${theme}-${width}.png`})
  await account.getByRole('button',{name:'Create Account',exact:true}).click();await expect(account).not.toBeVisible()
  expect(inserts[0]).toMatchObject({loan_original_amount:100000,opening_balance:-80000,loan_tenure_months:24,loan_monthly_emi:5000,loan_interest_rate:12,loan_interest_type:'reducing',due_day:5,statement_day:1})
  await page.goto('/calendar');await page.getByRole('button',{name:'Pay Bank',exact:true}).click()
  const payment=page.getByRole('dialog',{name:'Log Bank Payment',exact:true})
  await payment.getByLabel('Pay From',{exact:true}).selectOption(syntheticAccountId)
  await payment.getByLabel('Interest and fees included in this EMI',{exact:true}).fill('1000')
  await expect(payment).toContainText('Principal reduction: ₹4,000')
  await expectCompactModalFits(payment,width,900)
  await payment.screenshot({path:`.qa-checkpoints/loan-emi-charges-${theme}-${width}.png`})
  await payment.getByRole('button',{name:'Log Payment',exact:true}).click()
  await expect(payment).not.toBeVisible()
  expect(payments).toHaveLength(1);expect(payments[0]).toMatchObject({p_interest_and_fees:1000,p_emi_id:emiId,p_account_id:syntheticAccountId})
  expect(evidence.unexpectedOrigins).toEqual([])
})

for(const width of [1440,390]) test(`loan terms: atomic editor and manual repayment ${width}`,async({page})=>{
  const evidence=await installSyntheticBackend(page,'light');await page.emulateMedia({reducedMotion:'reduce'});await page.setViewportSize({width,height:900})
  const loanId='10000000-0000-4000-a000-000000000079'
  const loan={id:loanId,owner_id:syntheticUserId,name:'Editable loan',type:'loan',credit_limit:0,opening_balance:-80000,opening_date:'2026-01-01',loan_original_amount:100000,loan_started_on:'2025-11-04',loan_ends_on:'2027-11-04',loan_tenure_months:24,loan_monthly_emi:5000,loan_interest_rate:12,loan_interest_type:'reducing',due_day:5,statement_day:1}
  const bank={id:syntheticAccountId,owner_id:syntheticUserId,name:'Repayment bank',type:'bank',credit_limit:0,opening_date:'2026-01-01'}
  const edits:Record<string,any>[]=[],ledger:Record<string,unknown>[]=[]
  await page.route(`${backendOrigin}/rest/v1/accounts**`,route=>fulfillJson(route,new URL(route.request().url()).searchParams.has('id')?[loan]:[loan,bank]))
  await page.route(`${backendOrigin}/rest/v1/account_balances**`,route=>fulfillJson(route,[{id:loanId,balance:-80000},{id:syntheticAccountId,balance:25000}]))
  await page.route(`${backendOrigin}/rest/v1/rpc/update_loan_account_details`,async route=>{edits.push(route.request().postDataJSON());await fulfillJson(route,null)})
  await page.route(`${backendOrigin}/rest/v1/rpc/post_ledger_transaction**`,async route=>{ledger.push(route.request().postDataJSON());await fulfillJson(route,'30000000-0000-4000-a000-000000000079')})
  page.on('dialog',dialog=>void dialog.accept())
  await page.goto('/accounts');await page.getByRole('button',{name:'Edit Editable loan',exact:true}).click()
  const edit=page.getByRole('dialog',{name:'Edit account',exact:true})
  await edit.getByText('Loan terms & repayment plan',{exact:false}).click()
  await expect(edit.getByLabel('Original loan amount',{exact:true})).toHaveValue('100000')
  await edit.getByLabel('Loan annual interest rate',{exact:true}).fill('10')
  await edit.getByRole('button',{name:'Save account',exact:true}).click();await expect(edit).not.toBeVisible()
  expect(edits).toHaveLength(1);expect(edits[0].p_terms).toMatchObject({loan_original_amount:100000,loan_interest_rate:10,loan_tenure_months:24})
  expect(edits[0].p_profile).toMatchObject({p_account_id:loanId,p_type:'loan'})
  await page.goto(`/accounts/${loanId}`);await page.getByRole('button',{name:'Record repayment',exact:true}).click()
  const modal=page.getByRole('dialog',{name:'New Transaction',exact:true})
  await modal.getByLabel('From Account',{exact:true}).selectOption(syntheticAccountId)
  await modal.getByLabel('Principal paid',{exact:true}).fill('4000')
  await modal.getByLabel('Interest and fees (additional)',{exact:true}).fill('1000')
  await expect(modal).toContainText('₹5,000')
  await expectCompactModalFits(modal,width,900)
  await modal.screenshot({path:`.qa-checkpoints/loan-manual-repayment-${width}.png`})
  await modal.getByRole('button',{name:'Log Transaction',exact:true}).click();await expect(modal).not.toBeVisible()
  expect(ledger).toHaveLength(1);expect(ledger[0]).toMatchObject({p_amount:4000,p_fee_amount:1000,p_from_account_id:syntheticAccountId,p_to_account_id:loanId})
  expect(evidence.unexpectedOrigins).toEqual([])
})

test('loan terms: inline target creation keeps the selected paying account',async({page})=>{
  const evidence=await installSyntheticBackend(page,'light');await page.emulateMedia({reducedMotion:'reduce'});await page.setViewportSize({width:390,height:900})
  const rows:Array<Record<string,unknown>>=[{id:syntheticAccountId,owner_id:syntheticUserId,name:'Paying bank',type:'bank',credit_limit:0,opening_date:'2026-01-01'}]
  const inserts:Record<string,unknown>[]=[]
  await page.route(`${backendOrigin}/rest/v1/accounts**`,async route=>{
    if(route.request().method()==='GET')return fulfillJson(route,rows)
    const body=route.request().postDataJSON();const row=Array.isArray(body)?body[0]:body;inserts.push(row);rows.push(row);await fulfillJson(route,[],201)
  })
  await page.goto('/accounts');await page.locator('.app-mobile-fab').click();await page.getByRole('button',{name:'Transaction',exact:true}).click()
  const modal=page.getByRole('dialog',{name:'New Transaction',exact:true})
  await modal.getByRole('group',{name:'Transaction type'}).getByRole('button',{name:'transfer',exact:true}).click()
  await modal.getByLabel('From Account',{exact:true}).selectOption(syntheticAccountId)
  await modal.getByLabel('To Account',{exact:true}).selectOption('NEW')
  const inline=page.getByRole('dialog',{name:'Create New Account',exact:true})
  await inline.getByLabel('New account name',{exact:true}).fill('Inline loan')
  await inline.getByLabel('New account type',{exact:true}).selectOption('loan')
  await inline.getByLabel('Original loan amount',{exact:true}).fill('100000')
  await inline.getByLabel('New account opening balance',{exact:true}).fill('80000')
  await inline.getByLabel('Lender (optional)',{exact:true}).fill('Example lender')
  await expectCompactModalFits(inline,390,900)
  await inline.getByRole('button',{name:'Save Account',exact:true}).click()
  await expect(modal).toBeVisible()
  expect(inserts).toHaveLength(1);expect(inserts[0]).toMatchObject({type:'loan',loan_original_amount:100000,opening_balance:-80000,institution:'Example lender'})
  await expect(modal.getByLabel('From Account',{exact:true})).toHaveValue(syntheticAccountId)
  await expect(modal.getByLabel('To Account',{exact:true})).toHaveValue(String(inserts[0].id))
  expect(evidence.unexpectedOrigins).toEqual([])
})

async function expectCompactModalFits(dialog: import('@playwright/test').Locator, width: number, height: number) {
  await expect(dialog).toBeVisible()
  const geometry = await dialog.evaluate(element => {
    const panel = element.getBoundingClientRect()
    const body = element.querySelector<HTMLElement>('.fm-body')!
    const footer = element.querySelector<HTMLElement>('.fm-footer')!
    const button = footer.querySelector<HTMLElement>('button:last-child')!
    const box = button.getBoundingClientRect()
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
    return { top: panel.top, bottom: panel.bottom, left: panel.left, right: panel.right, horizontal: element.scrollWidth - element.clientWidth, bodyHorizontal: body.scrollWidth - body.clientWidth, bodyScroll: body.scrollHeight - body.clientHeight, footerBottom: footer.getBoundingClientRect().bottom, clickable: !!hit && (button === hit || button.contains(hit)), overflow: getComputedStyle(body).overflowY }
  })
  expect(geometry.top).toBeGreaterThanOrEqual(0)
  expect(geometry.bottom).toBeLessThanOrEqual(height - (width < 768 ? 94 : 20))
  expect(geometry.left).toBeGreaterThanOrEqual(0)
  expect(geometry.right).toBeLessThanOrEqual(width)
  expect(geometry.horizontal).toBeLessThanOrEqual(1)
  expect(geometry.bodyHorizontal).toBeLessThanOrEqual(1)
  expect(geometry.footerBottom).toBeLessThanOrEqual(geometry.bottom)
  expect(geometry.clickable).toBe(true)
  expect(geometry.overflow).toBe('auto')
  return geometry
}

for (const theme of ['light', 'dark'] as const) for (const viewport of [{ width: 1366, height: 768 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
  test(`compact modal suite: quick entries ${theme} ${viewport.width}`, async ({ page }) => {
    const evidence = await installSyntheticBackend(page, theme, false, true)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize(viewport)
    page.on('dialog', dialog => void dialog.accept())
    await page.goto('/')
    const open = async (action: string) => {
      await page.locator(viewport.width >= 768 ? '.app-desktop-fab' : '.app-mobile-fab').click()
      await page.getByRole('button', { name: action, exact: true }).click()
    }
    await open('Transaction')
    const transaction = page.getByRole('dialog', { name: 'New Transaction', exact: true })
    const defaultFit = await expectCompactModalFits(transaction, viewport.width, viewport.height)
    if (viewport.width >= 768) expect(defaultFit.bodyScroll).toBeLessThanOrEqual(1)
    await transaction.getByRole('button', { name: 'Close transaction', exact: true }).focus()
    await page.keyboard.press('Shift+Tab')
    await expect(transaction.getByRole('button', { name: 'Log Transaction', exact: true })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(transaction.getByRole('button', { name: 'Close transaction', exact: true })).toBeFocused()
    if (viewport.width === 390) {
      await page.setViewportSize({ width: 390, height: 420 })
      await expect.poll(()=>transaction.evaluate(el=>el.getBoundingClientRect().bottom),{timeout:1500}).toBeLessThanOrEqual(326)
      await expectCompactModalFits(transaction, 390, 420)
      await page.setViewportSize(viewport)
    }
    for (const mode of ['income', 'transfer', 'expense']) {
      await transaction.getByRole('group', { name: 'Transaction type' }).getByRole('button', { name: mode, exact: true }).click()
      await expectModalSwitcherEven(transaction.getByRole('group', { name: 'Transaction type' }))
      await expectCompactModalFits(transaction, viewport.width, viewport.height)
    }
    await expect(transaction.getByText('Advanced options', { exact: true })).toBeVisible()
    await transaction.locator('summary').click()
    await expect(transaction.getByRole('button', { name: 'Scan receipt', exact: true })).toBeEnabled()
    await transaction.getByRole('button', { name: 'Scan receipt', exact: true }).click()
    const key = page.getByRole('dialog', { name: 'Connect an AI', exact: true })
    await expectCompactModalFits(key, viewport.width, viewport.height)
    await page.keyboard.press('Escape')
    await expect(key).not.toBeVisible()
    await expect(transaction).toBeVisible()
    await expectCompactModalFits(transaction, viewport.width, viewport.height)
    // Receipt prompt is a separate portal; dismissing it must retain the original draft.
    await transaction.getByLabel('Amount', { exact: true }).fill('1250')
    await transaction.getByLabel('Description', { exact: true }).fill('Synthetic draft')
    await transaction.getByLabel('From Account', { exact: true }).selectOption('NEW')
    const inline = page.getByRole('dialog', { name: 'Create New Account', exact: true })
    await expectCompactModalFits(inline, viewport.width, viewport.height)
    await inline.getByRole('button', { name: 'Back', exact: true }).click()
    await expect(transaction.getByLabel('Description', { exact: true })).toHaveValue('Synthetic draft')
    if (await transaction.locator('details').evaluate(element => (element as HTMLDetailsElement).open)) await transaction.locator('summary').click()
    await transaction.screenshot({ path: `.qa-checkpoints/compact-transaction-${theme}-${viewport.width}.png` })
    await transaction.getByRole('button', { name: 'Close transaction', exact: true }).click()
    await expect(transaction).not.toBeVisible()

    await open(viewport.width >= 768 ? 'Debt / IOU' : 'Add Debt / IOU')
    const debt = page.getByRole('dialog', { name: 'Track P2P Debt', exact: true })
    const debtFit = await expectCompactModalFits(debt, viewport.width, viewport.height)
    if (viewport.width >= 768) expect(debtFit.bodyScroll).toBeLessThanOrEqual(1)
    await debt.getByRole('button', { name: 'I borrowed', exact: true }).click()
    await expectModalSwitcherEven(debt.getByRole('group', { name: 'Debt direction' }))
    await debt.getByLabel('Person', { exact: true }).fill('Synthetic')
    await debt.getByRole('option', { name: /Synthetic Customer/ }).click()
    await expect(debt.getByLabel('Person', { exact: true })).toHaveValue('Synthetic Customer')
    await expectCompactModalFits(debt, viewport.width, viewport.height)
    await debt.screenshot({ path: `.qa-checkpoints/compact-debt-${theme}-${viewport.width}.png` })
    await debt.getByRole('button', { name: 'Close debt form', exact: true }).click()

    await open('Split a Bill')
    const split = page.getByRole('dialog', { name: 'Split a Bill', exact: true })
    const splitStyle=await split.evaluate(el=>{const icon=el.querySelector('.fm-money svg')!,input=el.querySelector('.fm-money input')!,selector=el.querySelector('.app-split-mode-switcher')!,money=el.querySelector('.fm-money-date')!;return {iconWidth:icon.getBoundingClientRect().width,stroke:icon.getAttribute('stroke-width'),fontSize:getComputedStyle(input).fontSize,selectorAbove:selector.getBoundingClientRect().bottom<=money.getBoundingClientRect().top,first:el.querySelector('.fm-body')!.firstElementChild===selector}})
    expect(splitStyle).toMatchObject({iconWidth:22,stroke:'2',fontSize:viewport.width<640?'24px':'32px',selectorAbove:true,first:true})
    const splitFit = await expectCompactModalFits(split, viewport.width, viewport.height)
    if (viewport.width >= 768) expect(splitFit.bodyScroll).toBeLessThanOrEqual(1)
    await split.getByLabel('Total bill amount').fill('1200')
    await split.getByLabel('Bill description').fill('Synthetic shared dinner')
    await split.getByLabel('Search participants').fill('Synthetic')
    await split.getByRole('button', { name: /Synthetic Customer.*RR Capital user/ }).click()
    await expect(split.getByRole('button', { name: 'Record Split' })).toBeEnabled()
    for (const mode of ['Exact', 'Percent', 'Equal']) {
      await split.getByRole('group', { name: 'Split calculation mode' }).getByRole('button', { name: mode, exact: true }).click()
      await expectModalSwitcherEven(split.getByRole('group', { name: 'Split calculation mode' }))
      await expectCompactModalFits(split, viewport.width, viewport.height)
    }
    await split.screenshot({ path: `.qa-checkpoints/compact-split-${theme}-${viewport.width}.png` })
    await split.getByRole('button', { name: 'Close split bill' }).click()
    await expect(split).not.toBeVisible()
    expect(await page.evaluate(() => document.body.style.overflow)).not.toBe('hidden')
    expect(evidence.tableMutations).toEqual([])
    expect(evidence.unexpectedRpcs).toEqual([])
    expect(evidence.unexpectedOrigins).toEqual([])
  })
}

for(const theme of ['light','dark'] as const) for(const viewport of [{width:1366,height:768},{width:390,height:844},{width:320,height:568}]) test(`global inputs: no spinners, clear eyebrows and themed double-click calendar ${theme} ${viewport.width}`,async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});await page.setViewportSize(viewport)
  const evidence=await installSyntheticBackend(page,theme,false,true)
  await page.goto('/accounts');await page.locator(viewport.width>=768?'.app-desktop-fab':'.app-mobile-fab').click();await page.getByRole('button',{name:'Transaction',exact:true}).click()
  const modal=page.getByRole('dialog',{name:'New Transaction',exact:true})
  await expect(modal).toBeVisible()
  expect(await modal.locator('#transaction-amount').evaluate(el=>getComputedStyle(el).appearance)).toBe('textfield')
  const eyebrow=await modal.locator('.fm-eyebrow').evaluate(el=>({color:getComputedStyle(el).color,weight:getComputedStyle(el).fontWeight,brand:getComputedStyle(el).getPropertyValue('--brand-primary')}))
  expect(Number(eyebrow.weight)).toBeGreaterThanOrEqual(700)
  const input=modal.getByLabel('Occurrence date',{exact:true})
  await modal.locator('.fm-date').dblclick()
  const calendar=page.getByRole('dialog',{name:'Choose date',exact:true})
  await expect(calendar).toBeVisible()
  await expect(calendar.locator('.rdp-day_button').first()).toBeVisible()
  await calendar.screenshot({path:`.qa-checkpoints/shared-calendar-${theme}-${viewport.width}.png`})
  const rect=await calendar.boundingBox();expect(rect!.x).toBeGreaterThanOrEqual(0);expect(rect!.x+rect!.width).toBeLessThanOrEqual(viewport.width)
  await calendar.locator('.rdp-day_button').filter({hasText:/^15$/}).first().click()
  await expect(calendar).toHaveCount(0)
  await expect(input).toHaveValue(/-15$/)
  await modal.getByRole('button',{name:'income',exact:true}).click()
  await expect(input).toHaveValue(/-15$/)
  await modal.locator('.fm-date').getByRole('button',{name:'Open calendar',exact:true}).click()
  await expect(calendar).toBeVisible()
  await page.keyboard.press('Escape');await expect(calendar).toHaveCount(0);await expect(modal).toBeVisible()
  await input.focus();await page.keyboard.press('Alt+ArrowDown');await expect(calendar).toBeVisible()
  await calendar.getByRole('button',{name:'Cancel',exact:true}).click()
  expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})

const backendOrigin = 'https://rr-capital-test.invalid'

for (const width of [1366, 390]) test(`reference tags: multiple people persist without debts at ${width}`, async ({ page }) => {
  const evidence = await installSyntheticBackend(page, 'light', false, true)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width, height: width === 390 ? 844 : 768 })
  const alice = {id:'50000000-0000-4000-a000-000000000071',name:'Reference Alice'}
  const bob = {id:'50000000-0000-4000-a000-000000000072',name:'Reference Bob'}
  let references: Array<{transaction_id:string;profile_id:string|null;contact_id:string|null;name:string}> = []
  const calls: Array<Record<string,unknown>> = []
  const newId = '30000000-0000-4000-a000-000000000071'
  await page.route('**/rest/v1/contacts?*',async route => {
    const query = new URL(route.request().url()).searchParams.get('name')?.replace(/^ilike\./,'').replace(/[%*]/g,'').toLowerCase() || ''
    await fulfillJson(route,[alice,bob].filter(row=>!query||row.name.toLowerCase().includes(query)))
  })
  await page.route('**/rest/v1/rpc/list_transaction_reference_tags**',route=>fulfillJson(route,references))
  await page.route('**/rest/v1/rpc/post_ledger_transaction_with_references',async route=>{
    const body=route.request().postDataJSON() as Record<string,unknown>;calls.push(body)
    references=(body.p_reference_tags as Array<{kind:string;id?:string;name?:string}>).map(tag=>({transaction_id:newId,profile_id:tag.kind==='profile'?tag.id!:null,contact_id:tag.kind==='contact'?tag.id!:tag.kind==='new'?'50000000-0000-4000-a000-000000000073':null,name:tag.kind==='new'?tag.name!:tag.kind==='profile'?'Synthetic Customer':[alice,bob].find(row=>row.id===tag.id)!.name}))
    await fulfillJson(route,newId)
  })
  await page.route('**/rest/v1/transactions?*',route=>fulfillJson(route,calls.length?[...syntheticTransactions,{...syntheticTransactions[0],id:newId,description:'Reference-only dinner',amount:1200}]:syntheticTransactions))
  await page.goto('/accounts')
  await page.locator(width>=768?'.app-desktop-fab':'.app-mobile-fab').click()
  await page.getByRole('button',{name:'Transaction',exact:true}).click()
  const modal=page.getByRole('dialog',{name:'New Transaction',exact:true})
  await modal.getByLabel('Amount',{exact:true}).fill('1200')
  await modal.getByLabel('Description',{exact:true}).fill('Reference-only dinner')
  await expect(modal.getByText('About credit limits',{exact:true})).toHaveCount(0)
  await modal.getByLabel('From Account',{exact:true}).selectOption(syntheticCardAccountId)
  await modal.getByText('About credit limits',{exact:true}).click()
  await expect(modal.getByRole('note')).toContainText('Credit limit is shown for tracking')
  await modal.getByLabel('From Account',{exact:true}).selectOption(syntheticAccountId)
  await expect(modal.getByRole('note')).toHaveCount(0)
  await modal.locator('summary').click()
  const search=modal.locator('#transaction-reference-search')
  await search.fill('Reference Alice');await modal.getByRole('button',{name:'Reference Alice Contact',exact:true}).click()
  await search.fill('Reference Bob');await modal.getByRole('button',{name:'Reference Bob Contact',exact:true}).click()
  await expect(modal.getByRole('list',{name:'Selected reference tags'}).getByRole('listitem')).toHaveCount(2)
  await modal.getByRole('button',{name:'Remove reference Reference Bob',exact:true}).click()
  await search.fill('Synthetic');await modal.getByRole('button',{name:'Synthetic Customer Registered person',exact:true}).click()
  await search.fill('New reference friend');await modal.getByRole('button',{name:/Add.*New reference friend.*as a contact/}).click()
  await expect(modal.getByRole('list',{name:'Selected reference tags'}).getByRole('listitem')).toHaveCount(3)
  await search.fill('Reference Alice')
  await expect(modal.getByRole('button',{name:'Reference Alice Contact',exact:true})).toHaveCount(0)
  await search.fill('')
  await expectCompactModalFits(modal,width,width===390?844:768)
  await modal.screenshot({path:`.qa-checkpoints/reference-tags-${width}.png`})
  await modal.getByRole('button',{name:'Log Transaction',exact:true}).click()
  await expect(modal).toHaveCount(0)
  expect(calls).toHaveLength(1)
  expect(calls[0]).toMatchObject({p_amount:1200,p_from_account_id:syntheticAccountId,p_to_account_id:null,p_reference_tags:[{kind:'contact',id:alice.id},{kind:'profile',id:syntheticSearchProfileId},{kind:'new',name:'New reference friend'}]})
  expect(calls[0]).not.toHaveProperty('p_obligation_id')
  await page.goto('/ledger')
  await expect(page.getByText('Reference-only dinner',{exact:true})).toHaveCount(1)
  for(const name of ['Reference Alice','Synthetic Customer','New reference friend']) await expect(page.getByRole('link',{name:`Reference: ${name}`,exact:true})).toBeVisible()
  await page.goto(`/ledger?profile_id=${syntheticSearchProfileId}`)
  await expect(page.getByText('Reference-only dinner',{exact:true})).toBeVisible()
  await page.goto(`/customers/${syntheticSearchProfileId}?kind=profile`)
  await expect(page.getByText('Reference-only dinner',{exact:true})).toBeVisible()
  await expect(page.getByText('0 active obligations',{exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Open search',exact:true}).click()
  const headerSearch=page.locator('.liquid-search-dialog')
  await headerSearch.getByRole('combobox').fill('Synthetic')
  await expect(headerSearch.getByText('Synthetic Customer',{exact:true})).toBeVisible()
  await page.keyboard.press('Escape')
  expect(evidence.tableMutations).toEqual([])
  expect(evidence.unexpectedRpcs).toEqual([])
  expect(evidence.unexpectedOrigins).toEqual([])
})

test('reference tags: an offline draft replays the same people and request ID',async({page,context})=>{
  const evidence=await installSyntheticBackend(page,'light')
  await page.setViewportSize({width:390,height:844})
  const contact={id:'50000000-0000-4000-a000-000000000074',name:'Offline reference'}
  await page.route('**/rest/v1/contacts?*',route=>fulfillJson(route,[contact]))
  const calls:Array<Record<string,unknown>>=[]
  await page.route('**/rest/v1/rpc/post_ledger_transaction_with_references',async route=>{calls.push(route.request().postDataJSON() as Record<string,unknown>);await fulfillJson(route,'30000000-0000-4000-a000-000000000074')})
  page.on('dialog',dialog=>void dialog.accept())
  await page.goto('/accounts')
  await page.locator('.app-mobile-fab').click();await page.getByRole('button',{name:'Transaction',exact:true}).click()
  const modal=page.getByRole('dialog',{name:'New Transaction',exact:true})
  await modal.getByLabel('Amount',{exact:true}).fill('75')
  await modal.getByLabel('Description',{exact:true}).fill('Offline referenced entry')
  await modal.locator('summary').click()
  await modal.locator('#transaction-reference-search').fill('Offline')
  await modal.getByRole('button',{name:'Offline reference Contact',exact:true}).click()
  await context.setOffline(true)
  await modal.getByRole('button',{name:'Log Transaction',exact:true}).click()
  await expect(modal).toHaveCount(0)
  const queued=await page.evaluate(async()=>{
    const database=await new Promise<IDBDatabase>((resolve,reject)=>{const request=indexedDB.open('FinancialOS_OfflineDB');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)})
    return new Promise<{request_id:string;reference_tags:Array<{kind:string;id:string;name:string}>}>(resolve=>{const request=database.transaction('outbox','readonly').objectStore('outbox').getAll();request.onsuccess=()=>{resolve(request.result.find(item=>item.description==='Offline referenced entry'));database.close()}})
  })
  expect(queued.reference_tags).toEqual([{kind:'contact',...contact}])
  expect(calls).toHaveLength(0)
  await context.setOffline(false)
  await expect.poll(()=>calls.length,{timeout:20000}).toBe(1)
  expect(calls[0]).toMatchObject({p_request_id:queued.request_id,p_reference_tags:[{kind:'contact',id:contact.id}],p_amount:75})
  expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([])
})

for (const viewport of [{ width: 1366, height: 768 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
  test(`compact modal suite: schedules and editing ${viewport.width}`, async ({ page }) => {
    const evidence = await installSyntheticBackend(page, 'light')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize(viewport)
    page.on('dialog', dialog => void dialog.accept())
    const chitti = { id: '10000000-0000-4000-a000-000000000088', owner_id: syntheticUserId, name: 'Synthetic Chitti', total_pot: 120000, duration_months: 24, monthly_installment: 5000, start_date: '2026-01-01', months_paid: 0, received_month_number: null, payout_received: 0, fee_deducted: 0, status: 'ACTIVE' }
    const emi = { id: '10000000-0000-4000-a000-000000000087', owner_id: syntheticUserId, name: 'Synthetic EMI', type: 'personal', status: 'ACTIVE', amount: 2500, account_id: syntheticAccountId, start_date: '2026-01-01', end_date: '2028-12-01', owner_months_paid: 0, counterparty_months_paid: 0, credit_account_id: null }
    await page.route('**/rest/v1/chittis?*', route => fulfillJson(route, [chitti]))
    await page.route('**/rest/v1/recurring_emis?*', route => fulfillJson(route, [emi]))
    await page.route('**/rest/v1/rpc/list_installment_occurrences', route => fulfillJson(route, Array.from({ length: 24 }, (_, index) => ({ installment_number: index + 1, due_date: '2026-10-26', amount: 5000, status: 'SCHEDULED', historical: true }))))
    await page.goto('/chittis')
    await page.getByRole('button', { name: 'New Plan', exact: true }).click()
    let dialog = page.getByRole('dialog', { name: 'Create New Chitti', exact: true })
    await expectCompactModalFits(dialog, viewport.width, viewport.height)
    await dialog.getByRole('button', { name: 'Close', exact: true }).click()
    await page.getByRole('button', { name: 'Edit Synthetic Chitti', exact: true }).click()
    dialog = page.getByRole('dialog', { name: 'Edit Chitti Plan', exact: true })
    await expectCompactModalFits(dialog, viewport.width, viewport.height)
    await expect(dialog.locator('input').first()).toHaveValue('Synthetic Chitti')
    await dialog.getByRole('button', { name: 'Close', exact: true }).click()
    await page.getByRole('button', { name: 'Claim Pot', exact: true }).click()
    dialog = page.getByRole('dialog', { name: 'Claim Pot', exact: true })
    await expectCompactModalFits(dialog, viewport.width, viewport.height)
    await dialog.getByRole('button', { name: 'Close', exact: true }).click()
    await page.getByRole('button', { name: 'Pay', exact: true }).click()
    dialog = page.getByRole('dialog', { name: 'Pay Installment', exact: true })
    await expectCompactModalFits(dialog, viewport.width, viewport.height)
    await dialog.getByRole('button', { name: 'Close', exact: true }).click()
    await page.getByRole('button', { name: 'Review installment history', exact: true }).click()
    dialog = page.getByRole('dialog', { name: 'Payment history', exact: true })
    await expect(dialog.getByText('Installment 24', { exact: true })).toBeAttached()
    const historyFit = await expectCompactModalFits(dialog, viewport.width, viewport.height)
    expect(historyFit.bodyScroll).toBeGreaterThan(0)
    await dialog.getByRole('button', { name: 'Close payment history', exact: true }).click()

    await page.goto('/calendar')
    await page.getByRole('button', { name: /Add Recurring/ }).click()
    dialog = page.getByRole('dialog', { name: 'New EMI Schedule', exact: true })
    for (const mode of ['personal', 'lent', 'borrowed']) {
      await dialog.locator(`[data-glass-key="${mode}"]`).click()
      await expectCompactModalFits(dialog, viewport.width, viewport.height)
      await expectModalSwitcherEven(dialog.getByRole('group', { name: 'Recurring plan type' }))
    }
    await dialog.locator('[data-glass-key="personal"]').click()
    await dialog.getByLabel('End Date',{exact:true}).locator('..').getByRole('button',{name:'Open calendar',exact:true}).click()
    const picker=page.getByRole('dialog',{name:'Choose date',exact:true})
    await expect(picker.locator('.rdp-day_button').first()).toBeVisible()
    await expectCompactModalFits(picker,viewport.width,viewport.height)
    await picker.screenshot({path:`.qa-checkpoints/shared-calendar-schedule-${viewport.width}.png`})
    await picker.getByRole('button',{name:'Cancel',exact:true}).click()
    await expectCompactModalFits(dialog, viewport.width, viewport.height)
    await dialog.screenshot({ path: `.qa-checkpoints/compact-schedule-${viewport.width}.png` })
    await dialog.getByRole('button', { name: 'Close recurring plan', exact: true }).click()
    await page.getByRole('button', { name: 'Pay Bank', exact: true }).click()
    dialog = page.getByRole('dialog', { name: 'Log Bank Payment', exact: true })
    await expectCompactModalFits(dialog, viewport.width, viewport.height)
    await dialog.getByRole('button', { name: 'Close', exact: true }).click()

    await page.goto('/reports')
    await page.getByRole('button', { name: 'Edit', exact: true }).first().click()
    dialog = page.getByRole('dialog', { name: 'Edit entry', exact: true })
    await expectCompactModalFits(dialog, viewport.width, viewport.height)
    await expect(dialog.getByLabel('Correction reason')).toHaveValue('Corrected data entry')
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await page.goto('/settings?section=appearance')
    await page.getByRole('button', { name: 'Customize navigation shortcuts' }).click()
    dialog = page.getByRole('dialog', { name: 'Customize navigation shortcuts', exact: true })
    await expectCompactModalFits(dialog, viewport.width, viewport.height)
    await dialog.getByRole('tab', { name: /Desktop/ }).click()
    await expectModalSwitcherEven(dialog.getByRole('tablist', { name: 'Navigation shortcut layout' }))
    await expectCompactModalFits(dialog, viewport.width, viewport.height)
    await dialog.getByRole('button', { name: 'Done', exact: true }).click()
    expect(evidence.tableMutations).toEqual([])
    expect(evidence.unexpectedRpcs).toEqual([])
    expect(evidence.unexpectedOrigins).toEqual([])
  })

  test(`compact modal suite: settlement ${viewport.width}`, async ({ page }) => {
    const evidence = await installSyntheticBackend(page, 'dark')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize(viewport)
    await page.route('**/rest/v1/obligations?*', route => fulfillJson(route, [{ id: '10000000-0000-4000-a000-000000000086', type: 'borrowed', amount: 1250, description: 'Synthetic loan', status: 'ACCEPTED', creditor_profile_id: syntheticSearchProfileId, debtor_profile_id: syntheticUserId, created_at: new Date().toISOString(), is_emi: false }]))
    await page.goto(`/customers/${syntheticSearchProfileId}?kind=profile`)
    await expect(page.getByText('Synthetic loan',{exact:true})).toBeVisible()
    await page.getByRole('button', { name: 'Settle up', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Send Payment', exact: true })
    await expectCompactModalFits(dialog, viewport.width, viewport.height)
    await expect(dialog.getByLabel('Amount to Pay')).toHaveValue('1250')
    await expect(dialog.getByRole('button', { name: 'Send for approval', exact: true })).toBeEnabled()
    await dialog.screenshot({ path: `.qa-checkpoints/compact-settlement-${viewport.width}.png` })
    await dialog.getByRole('button', { name: 'Close settlement', exact: true }).click()
    expect(evidence.tableMutations).toEqual([])
    expect(evidence.unexpectedRpcs).toEqual([])
    expect(evidence.unexpectedOrigins).toEqual([])
  })
}
const syntheticUserId = '00000000-0000-4000-a000-000000000099'
const syntheticUser = {
  id: syntheticUserId,
  aud: 'authenticated',
  role: 'authenticated',
  email: 'synthetic-owner@example.invalid',
  app_metadata: { provider: 'email', providers: ['email'] },
  user_metadata: { full_name: 'Synthetic Owner' },
  identities: [],
  created_at: '2026-01-01T00:00:00.000Z',
}
const syntheticAccountId = '10000000-0000-4000-a000-000000000099'
const syntheticCardAccountId = '10000000-0000-4000-a000-000000000098'
const syntheticSearchProfileId = '00000000-0000-4000-a000-000000000098'
const syntheticCategoryId = '20000000-0000-4000-a000-000000000099'
const syntheticTransactions = [
  {
    id: '30000000-0000-4000-a000-000000000099',
    amount: 1250,
    fee_amount: 0,
    description: 'Synthetic groceries',
    created_at: new Date(Date.now() - 15 * 60 * 1000).toISOString(),
    from_account_id: syntheticAccountId,
    to_account_id: null,
    tagged_profile_id: null,
    contact_id: null,
    category_id: syntheticCategoryId,
    status: 'COMPLETED',
    owner_id: syntheticUserId,
  },
  {
    id: '30000000-0000-4000-a000-000000000098',
    amount: 50000,
    fee_amount: 0,
    description: 'Synthetic salary',
    created_at: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
    from_account_id: null,
    to_account_id: syntheticAccountId,
    tagged_profile_id: null,
    contact_id: null,
    category_id: null,
    status: 'COMPLETED',
    owner_id: syntheticUserId,
  },
]

function encodeJwtPayload(payload: Record<string, unknown>) {
  return Buffer.from(JSON.stringify(payload)).toString('base64url')
}

function syntheticSession() {
  const now = Math.floor(Date.now() / 1000)
  const accessToken = `e30.${encodeJwtPayload({
    sub: syntheticUserId,
    aud: 'authenticated',
    role: 'authenticated',
    exp: now + 3600,
    iat: now,
  })}.synthetic-signature`

  return {
    access_token: accessToken,
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: now + 3600,
    refresh_token: 'synthetic-refresh-token',
    user: syntheticUser,
  }
}

const enabledFeatures = [
  'budgets',
  'calculators',
  'savings_goals',
  'shopping_lists',
  'financial_health_score',
  'account_health',
].map(feature_key => ({ feature_key, enabled: true }))

const syntheticProfile = {
  onboarding_version: 1,
  onboarding_completed_at: '2026-11-01T00:00:00Z',
  id: syntheticUserId,
  full_name: 'Synthetic Owner',
  username: 'synthetic-owner',
  theme_mode: 'dark',
  theme_accent: 'amber',
  ai_model: null,
  ai_persona: null,
  is_biometric_enabled: false,
  registered_devices: [],
  navbar_layout: { mobileSelectedUrls: ['/ledger', '/chittis'], desktopSelectedUrls: ['/ledger', '/calendar', '/chittis'] },
}

function contrastRatio(foreground: string, background: string) {
  const parseChannels = (color: string) => {
    const channels = color.match(/[\d.]+/g)?.slice(0, 3).map(Number)
    if (!channels || channels.length !== 3) throw new Error(`Unexpected computed color: ${color}`)
    return color.startsWith('color(srgb') ? channels : channels.map(value => value / 255)
  }
  const luminance = (color: string) => {
    const [red, green, blue] = parseChannels(color).map(channel => {
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue
  }
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a)
  return (values[0] + 0.05) / (values[1] + 0.05)
}

/** Read a drawn pixel: glass surfaces are translucent, so their computed background is not what the eye sees. */
async function renderedColor(control: import('@playwright/test').Locator, xRatio: number, yRatio: number) {
  const image = (await control.screenshot()).toString('base64')
  return control.page().evaluate(async ({ image, xRatio, yRatio }) => {
    const picture = new Image()
    picture.src = `data:image/png;base64,${image}`
    await picture.decode()
    const canvas = document.createElement('canvas')
    canvas.width = picture.width
    canvas.height = picture.height
    const context = canvas.getContext('2d')!
    context.drawImage(picture, 0, 0)
    const [red, green, blue] = context.getImageData(Math.round(picture.width * xRatio), Math.round(picture.height * yRatio), 1, 1).data
    return `rgb(${red}, ${green}, ${blue})`
  }, { image, xRatio, yRatio })
}

async function expectModalSwitcherEven(switcher: import('@playwright/test').Locator) {
  const layout = await switcher.evaluate(element => {
    const track = element.getBoundingClientRect()
    const items = Array.from(element.querySelectorAll<HTMLElement>('.liquid-switcher__item'))
    const widths = items.map(item => item.getBoundingClientRect().width)
    const active = items.find(item => item.classList.contains('is-active'))
    return {
      trackWidth: track.width,
      widths,
      capWidth: Number.parseFloat(getComputedStyle(element).getPropertyValue('--cap-w')),
      activeWidth: active?.offsetWidth ?? 0,
      capX: Number.parseFloat(getComputedStyle(element).getPropertyValue('--cap-x')),
      activeX: active?.offsetLeft ?? 0,
    }
  })
  expect(layout.trackWidth).toBeGreaterThan(0)
  expect(Math.max(...layout.widths) - Math.min(...layout.widths)).toBeLessThanOrEqual(1)
  expect(layout.widths.reduce((sum, width) => sum + width, 0)).toBeGreaterThan(layout.trackWidth * 0.75)
  expect(Math.abs(layout.capWidth - layout.activeWidth)).toBeLessThanOrEqual(1)
  expect(Math.abs(layout.capX - layout.activeX)).toBeLessThanOrEqual(1)
  expect(layout.capX + layout.capWidth).toBeLessThanOrEqual(layout.activeX + layout.activeWidth + 1)
}

type MockEvidence = {
  unexpectedOrigins: string[]
  blockedBrowserExtensionOrigins: string[]
  tableMutations: string[]
  unexpectedRpcs: string[]
  navbarLayoutUpdates: Record<string, unknown>[]
}

async function fulfillJson(route: Route, body: unknown, status = 200) {
  await route.fulfill({
    status,
    contentType: 'application/json',
    headers: {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'apikey,authorization,content-type,x-client-info,prefer,range,accept-profile,content-profile',
      'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS',
      'access-control-expose-headers': 'content-range,range,content-profile',
      'content-range': '0-0/0',
    },
    body: JSON.stringify(body),
  })
}

async function installSyntheticBackend(page: Page, themeMode: 'light' | 'dark' = 'dark', emptyFinanceData = false, includeSpotlightFixtures = false): Promise<MockEvidence> {
  await page.routeWebSocket('wss://rr-capital-test.invalid/**',socket=>{socket.onMessage(()=>{})})
  const evidence: MockEvidence = { unexpectedOrigins: [], blockedBrowserExtensionOrigins: [], tableMutations: [], unexpectedRpcs: [], navbarLayoutUpdates: [] }
  let featureFlags = [...enabledFeatures]
  let navbarLayout: Record<string, unknown> = structuredClone(syntheticProfile.navbar_layout)
  let recentSearches: string[] = []
  let recentSearchRevision = 0

  await page.addInitScript(({ storageKey, session }) => {
    localStorage.setItem(storageKey, JSON.stringify(session))
  }, {
    storageKey: 'sb-rr-capital-test-auth-token',
    session: syntheticSession(),
  })

  await page.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === 'http://127.0.0.1:5191' || url.origin === 'http://localhost:5191') {
      await route.continue()
      return
    }

    if (url.origin !== backendOrigin) {
      // Managed browsers may inject their security extension into pages. Keep
      // blocking its request and report it separately from application traffic.
      if (/\.kis\.v2\.scr\.kaspersky-labs\.com$/i.test(url.hostname)) {
        evidence.blockedBrowserExtensionOrigins.push(url.origin)
      } else {
        evidence.unexpectedOrigins.push(url.origin)
      }
      await route.abort('blockedbyclient')
      return
    }

    const method = request.method().toUpperCase()
    const path = url.pathname
    if (method === 'OPTIONS') {
      await fulfillJson(route, {}, 204)
      return
    }

    if (path === '/auth/v1/user' && method === 'GET') {
      await fulfillJson(route, syntheticUser)
      return
    }

    if (path === '/rest/v1/user_feature_flags' && method === 'GET') {
      const requestedFeature = url.searchParams.get('feature_key')?.replace(/^eq\./, '')
      await fulfillJson(route, requestedFeature ? featureFlags.filter(flag => flag.feature_key === requestedFeature) : featureFlags)
      return
    }

    if (path === '/rest/v1/user_feature_flags' && ['POST', 'PATCH'].includes(method)) {
      const body = request.postDataJSON() as { feature_key?: string; enabled?: boolean } | Array<{ feature_key?: string; enabled?: boolean }> | null
      const requestedFeature = url.searchParams.get('feature_key')?.replace(/^eq\./, '')
      const updates = (Array.isArray(body) ? body : body ? [body] : []).map(update => ({ ...update, feature_key: update.feature_key ?? requestedFeature }))
      featureFlags = featureFlags.filter(flag => !updates.some(update => update.feature_key === flag.feature_key))
      featureFlags.push(...updates.filter((update): update is { feature_key: string; enabled: boolean } => typeof update.feature_key === 'string' && typeof update.enabled === 'boolean'))
      await fulfillJson(route, [], method === 'POST' ? 201 : 200)
      return
    }

    if (path === '/rest/v1/profiles' && method === 'GET') {
      await fulfillJson(route, { ...syntheticProfile, navbar_layout: navbarLayout, theme_mode: themeMode })
      return
    }

    if (path === '/rest/v1/profiles' && method === 'PATCH') {
      const body = request.postDataJSON() as { navbar_layout?: Record<string, unknown>; theme_mode?: 'light' | 'dark' }
      if (body.theme_mode === 'light' || body.theme_mode === 'dark') themeMode = body.theme_mode
      if (body.navbar_layout) {
        navbarLayout = body.navbar_layout
        evidence.navbarLayoutUpdates.push(structuredClone(body.navbar_layout))
      }
      await fulfillJson(route, { ...syntheticProfile, navbar_layout: navbarLayout, theme_mode: themeMode })
      return
    }

    if (path === '/rest/v1/accounts' && method === 'GET') {
      const accounts: Array<Record<string, unknown>> = [{ id: syntheticAccountId, owner_id: syntheticUserId, name: 'Synthetic primary bank', type: 'bank', institution: null, card_network: null, last_four: null, credit_limit: null, opening_balance: 20_000, opening_date: '2026-01-01' }]
      if (includeSpotlightFixtures) accounts.push({ id: syntheticCardAccountId, owner_id: syntheticUserId, name: 'Synthetic Visa card', type: 'credit_card', institution: 'Synthetic Bank', card_network: 'Visa', last_four: '4321', credit_limit: 50_000, opening_balance: 0, opening_date: '2026-01-01' })
      await fulfillJson(route, emptyFinanceData ? [] : accounts)
      return
    }

    if (path === '/rest/v1/account_balances' && method === 'GET') {
      await fulfillJson(route, emptyFinanceData ? [] : [{ id: syntheticAccountId, balance: 68_750 }])
      return
    }

    if (path === '/rest/v1/transactions' && method === 'GET') {
      await fulfillJson(route, emptyFinanceData ? [] : syntheticTransactions)
      return
    }

    if (path === '/rest/v1/transaction_categories' && method === 'GET') {
      await fulfillJson(route, emptyFinanceData ? [] : [{ id: syntheticCategoryId, name: 'Synthetic household', color: '#34d399' }])
      return
    }

    if (path.startsWith('/rest/v1/rpc/')) {
      const rpcName = path.slice('/rest/v1/rpc/'.length)
      if (rpcName === 'sync_recent_searches') {
        const body = request.postDataJSON() as { p_action?: string; p_terms?: string[] } | null
        const terms = body?.p_terms || []
        const candidates = body?.p_action === 'clear' ? []
          : body?.p_action === 'remember' ? [...terms, ...recentSearches]
          : body?.p_action === 'import' ? [...recentSearches, ...terms] : recentSearches
        const seen = new Set<string>()
        const next = candidates.map(term => term.trim().replace(/\s+/g, ' ').slice(0, 100)).filter(term => {
          const key = term.toLocaleLowerCase()
          if (term.length < 2 || seen.has(key)) return false
          seen.add(key)
          return true
        }).slice(0, 5)
        if (JSON.stringify(next) !== JSON.stringify(recentSearches)) recentSearchRevision += 1
        recentSearches = next
        await fulfillJson(route, [{ queries: recentSearches, revision: recentSearchRevision }])
        return
      }
      const readOnlyRpcs = new Set([
        'get_financial_reset_state',
        'get_profile_reset_state',
        'list_transaction_reference_tags',
        'financial_health_excluded_transaction_ids',
        'get_telegram_link_status',
        'list_installment_occurrences',
        'profile_labels',
        'search_users',
        'list_pending_account_invites',
        'split_change_inbox',
        'ledger_entry_kinds',
      ])
      if (!readOnlyRpcs.has(rpcName)) evidence.unexpectedRpcs.push(`${method} ${rpcName}`)
      if (rpcName === 'search_users') {
        const body = request.postDataJSON() as { search_term?: string } | null
        const results = includeSpotlightFixtures && body?.search_term?.toLowerCase().includes('synthetic')
          ? [{ id: syntheticSearchProfileId, full_name: 'Synthetic Customer', username: 'synthetic-customer' }]
          : []
        await fulfillJson(route, results)
        return
      }
      await fulfillJson(route, [])
      return
    }

    if (path === '/functions/v1/manage-ai-connections' && method === 'POST') {
      const requestBody = request.postDataJSON() as {action?:string}
      if(requestBody?.action!=='list' && requestBody?.action!=='models')evidence.tableMutations.push(`POST ${path} unexpected action`)
      await fulfillJson(route,requestBody?.action==='models'?{models:[]}:{connections:[]})
      return
    }

    if (path === '/functions/v1/manage-gemini-key' && method === 'POST') {
      const requestBody = request.postDataJSON() as { action?: unknown } | null
      if (requestBody?.action !== 'status') evidence.tableMutations.push(`POST ${path} unexpected action`)
      await fulfillJson(route, { hasKey: false, configured: false })
      return
    }

    if (path.startsWith('/rest/v1/') && !path.startsWith('/rest/v1/rpc/')) {
      if (!['GET', 'HEAD'].includes(method)) evidence.tableMutations.push(`${method} ${path}`)
      await fulfillJson(route, [])
      return
    }

    evidence.tableMutations.push(`${method} ${path}`)
    await fulfillJson(route, { message: 'Unexpected synthetic backend route' }, 404)
  })

  return evidence
}

async function navigateWithinWorkspace(page: Page, route: string) {
  await page.evaluate(route => { history.pushState({key:crypto.randomUUID()}, '', route); window.dispatchEvent(new PopStateEvent('popstate')) }, route)
}

async function installVaultTransferFixtures(page: Page, theme: 'light' | 'dark' = 'light') {
  const evidence=await installSyntheticBackend(page,theme,false,true)
  const rows=[{id:'40000000-0000-4000-a000-000000000091',user_id:syntheticUserId,name:'Emergency reserve',target_amount:100000,current_balance:12500,color:'emerald',icon:'vault',exclude_from_liquidity:true,created_at:'2026-01-01',updated_at:'2026-01-01'},
    {id:'40000000-0000-4000-a000-000000000092',user_id:syntheticUserId,name:'Travel reserve',target_amount:80000,current_balance:34500,color:'indigo',icon:'travel',exclude_from_liquidity:true,created_at:'2026-01-01',updated_at:'2026-01-01'}]
  const calls:Array<Record<string,unknown>>=[]
  await page.route(`${backendOrigin}/rest/v1/savings_vaults**`,route=>fulfillJson(route,rows))
  await page.route(`${backendOrigin}/rest/v1/rpc/adjust_savings_vault_balance`,async route=>{
    const body=route.request().postDataJSON() as Record<string,unknown>;calls.push(body)
    const vault=rows.find(row=>row.id===body.p_vault_id)!
    vault.current_balance+=Number(body.p_amount)*(body.p_direction==='contribution'?1:-1)
    await fulfillJson(route,'30000000-0000-4000-a000-000000000091')
  })
  return {evidence,rows,calls}
}

async function installVaultDetailFixtures(page:Page,theme:'light'|'dark'='light',count=30) {
  const fixture=await installVaultTransferFixtures(page,theme)
  const movements=Array.from({length:count},(_,index)=>({id:`60000000-0000-4000-a000-${String(index+1).padStart(12,'0')}`,vault_id:fixture.rows[0].id,transaction_id:`70000000-0000-4000-a000-${String(index+1).padStart(12,'0')}`,account_id:syntheticAccountId,direction:index%2===0?'contribution':'withdrawal',amount:index%2===0?10:5,created_at:new Date(Date.UTC(2026,9,31,6)-index*86400000).toISOString(),account:{id:syntheticAccountId,name:'Synthetic primary bank',type:'bank'}}))
  const offsets:number[]=[]
  await page.route(`${backendOrigin}/rest/v1/savings_vault_movements**`,route=>{
    const params=new URL(route.request().url()).searchParams,offset=Number(params.get('offset') || 0),limit=Number(params.get('limit') || 500)
    offsets.push(offset)
    const matching=params.get('vault_id')===`eq.${fixture.rows[0].id}`?movements:[]
    return fulfillJson(route,matching.slice(offset,offset+limit))
  })
  return {...fixture,movements,offsets}
}

for(const theme of ['light','dark'] as const) for(const viewport of [{width:1366,height:768},{width:390,height:844},{width:320,height:568}]) test(`vault overview modal: full-width cards and contained create/edit ${theme} ${viewport.width}`,async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});await page.setViewportSize(viewport)
  const {evidence,rows}=await installVaultDetailFixtures(page,theme)
  for(let index=0;index<6;index++)rows.push({...rows[0],id:`40000000-0000-4000-a000-${String(index+101).padStart(12,'0')}`,name:`Synthetic vault ${index+1}`})
  await page.goto('/vaults')
  const grid=page.locator('.vault-overview-grid')
  await expect(grid.locator('article')).toHaveCount(8)
  await expect(page.getByLabel('Vault name',{exact:true})).toHaveCount(0)
  const layout=await grid.evaluate(el=>({width:el.getBoundingClientRect().width,page:el.closest('.page-shell')!.getBoundingClientRect().width,columns:getComputedStyle(el).gridTemplateColumns.split(' ').length,overflow:document.documentElement.scrollWidth-innerWidth}))
  expect(layout.overflow).toBeLessThanOrEqual(1)
  if(viewport.width>=1024){expect(layout.width/layout.page).toBeGreaterThan(.9);expect(layout.columns).toBe(3)}else expect(layout.columns).toBe(1)
  await page.screenshot({path:`.qa-checkpoints/vault-overview-grid-${theme}-${viewport.width}.png`})
  await page.getByRole('button',{name:'Create vault',exact:true}).click()
  const create=page.getByRole('dialog',{name:'Create a savings vault',exact:true})
  await expectCompactModalFits(create,viewport.width,viewport.height)
  await expect(create.getByLabel('Vault name',{exact:true})).toHaveValue('')
  await create.getByLabel('Vault name',{exact:true}).fill('Unsaved vault draft')
  await create.screenshot({path:`.qa-checkpoints/vault-create-modal-${theme}-${viewport.width}.png`})
  await create.getByRole('button',{name:'Cancel',exact:true}).click()
  await expect(create).toHaveCount(0)
  await page.getByRole('button',{name:'Create vault',exact:true}).click()
  await expect(create.getByLabel('Vault name',{exact:true})).toHaveValue('')
  await create.getByRole('button',{name:'Cancel',exact:true}).click()
  await grid.locator('article').first().getByRole('button',{name:'Edit',exact:true}).click()
  const edit=page.getByRole('dialog',{name:'Edit savings vault',exact:true})
  await expect(edit.getByLabel('Vault name',{exact:true})).toHaveValue('Emergency reserve')
  await expectCompactModalFits(edit,viewport.width,viewport.height)
  await edit.getByRole('button',{name:'Cancel edit',exact:true}).click()
  expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})

test('vault detail page: create and edit modals preserve fields and empty-vault deletion',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'})
  const {evidence,rows,calls}=await installVaultDetailFixtures(page)
  const creates:Array<Record<string,unknown>>=[], deletes:string[]=[]
  let id=''
  await page.route(`${backendOrigin}/rest/v1/rpc/create_savings_vault`,async route=>{
    const body=route.request().postDataJSON();creates.push(body);id=body.p_vault_id
    const row={...rows[0],id,name:body.p_name,target_amount:body.p_target_amount,target_date:body.p_target_date,color:body.p_color,icon:body.p_icon,exclude_from_liquidity:body.p_exclude_from_liquidity,current_balance:body.p_opening_balance,opening_balance:body.p_opening_balance,opening_date:body.p_opening_date,balance_mode:body.p_balance_mode}
    rows.push(row);await fulfillJson(route,row)
  })
  await page.route(`${backendOrigin}/rest/v1/savings_vaults**`,async route=>{
    const method=route.request().method()
    if(method==='DELETE'){const value=new URL(route.request().url()).searchParams.get('id')!;deletes.push(value);expect(value).toBe(`eq.${id}`);rows.splice(rows.findIndex(row=>row.id===id),1);return fulfillJson(route,null)}
    return route.fallback()
  })
  page.on('dialog',dialog=>void dialog.accept())
  await page.goto('/vaults')
  await page.getByRole('button',{name:'Create vault',exact:true}).click()
  await page.getByLabel('Vault name',{exact:true}).fill('Rainy day fund')
  await page.getByLabel('Target amount',{exact:true}).fill('20000')
  await page.getByLabel('Target date (optional)',{exact:true}).fill('2027-12-31')
  await page.getByLabel(/^Icon/).selectOption('travel');await page.getByLabel(/^Color/).selectOption('cyan')
  await page.getByRole('checkbox',{name:/Exclude from spendable liquidity/}).uncheck()
  await page.getByRole('dialog',{name:'Create a savings vault',exact:true}).getByRole('button',{name:'Create vault',exact:true}).click()
  await expect(page.getByRole('link',{name:'Open Rainy day fund',exact:true})).toBeVisible()
  expect(creates).toHaveLength(1);expect(creates[0]).toMatchObject({p_opening_balance:0,p_balance_mode:'separate',p_name:'Rainy day fund',p_target_amount:20000,p_target_date:'2027-12-31',p_color:'cyan',p_icon:'travel',p_exclude_from_liquidity:false})
  const card=page.locator('article').filter({hasText:'Rainy day fund'})
  await card.getByRole('button',{name:'Edit',exact:true}).click()
  await expect(page.getByLabel('Vault name',{exact:true})).toHaveValue('Rainy day fund')
  await page.getByRole('button',{name:'Cancel edit',exact:true}).click()
  await expect(page.getByRole('dialog',{name:'Edit savings vault',exact:true})).toHaveCount(0)
  await page.getByRole('link',{name:'Open Rainy day fund',exact:true}).click()
  await page.getByRole('button',{name:'Delete empty vault',exact:true}).click()
  await expect(page).toHaveURL('/vaults')
  await expect(page.getByRole('link',{name:'Open Rainy day fund',exact:true})).toHaveCount(0)
  expect(deletes).toEqual([`eq.${id}`]);expect(calls).toHaveLength(0)
  expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})

test('vault detail page: PIN reveal is limited to this vault view and remasks across navigation',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'})
  const {evidence,rows}=await installVaultDetailFixtures(page)
  await page.addInitScript(()=>{localStorage.setItem('financial_os_pin','2468');localStorage.setItem('financial_os_autolock','false')})
  await page.goto(`/vaults/${rows[0].id}`)
  await page.getByRole('button',{name:'Reveal vault balance',exact:true}).click()
  const pin=page.getByRole('dialog',{name:'Verify to reveal balance'})
  await expect(pin).toBeVisible()
  await pin.getByLabel('4-digit app PIN',{exact:true}).fill('2468')
  await expect(pin).toHaveCount(0)
  await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(1)
  await navigateWithinWorkspace(page,`/vaults/${rows[1].id}`)
  await expect(page.getByRole('heading',{name:'Travel reserve',exact:true})).toBeVisible()
  await expect(page.locator('[aria-label="Vault balance hidden"]')).toHaveCount(1)
  await expect(page.locator('.vault-detail-page')).not.toContainText('34,500')
  await expect(page.getByText('No vault activity yet.',{exact:true})).toBeVisible()
  await expect(page.locator('.vault-history-row')).toHaveCount(0)
  await page.locator('.vault-detail-page').getByRole('link',{name:'Savings',exact:true}).click()
  await expect(page.locator('[aria-label="Vault balance hidden"]')).toHaveCount(2)
  expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})

for(const theme of ['light','dark'] as const) for(const viewport of [{width:1366,height:768},{width:390,height:844},{width:320,height:568}]) test(`vault detail page: bank-style layout, private metrics, edit and transfer ${theme} ${viewport.width}`,async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});await page.setViewportSize(viewport)
  const {evidence,rows}=await installVaultDetailFixtures(page,theme)
  await page.goto('/vaults')
  await expect(page.getByRole('heading',{name:'Vault activity',exact:true})).toHaveCount(0)
  await page.getByRole('link',{name:'Open Emergency reserve',exact:true}).click()
  await expect(page).toHaveURL(`/vaults/${rows[0].id}`)
  const detail=page.locator('.vault-detail-page')
  await expect(detail.getByRole('heading',{name:'Emergency reserve',exact:true})).toBeVisible()
  await expect(detail.getByRole('heading',{name:'Vault history',exact:true})).toBeVisible()
  await expect(detail.locator('.vault-history-row')).toHaveCount(25)
  await expect(detail.locator('[aria-label="Vault balance hidden"]')).toHaveCount(1)
  await expect(detail).not.toContainText('12,500')
  await expect(detail.getByRole('progressbar')).toHaveCount(0)
  const box=await detail.evaluate(el=>({overflow:el.scrollWidth-el.clientWidth,window:document.documentElement.scrollWidth-innerWidth,scroll:getComputedStyle(el.querySelector('.vault-history-list')!).overscrollBehaviorY}))
  expect(box.overflow).toBeLessThanOrEqual(1);expect(box.window).toBeLessThanOrEqual(1);expect(box.scroll).toBe('auto')
  await page.evaluate(()=>window.scrollTo(0,0))
  expect(await detail.getByRole('heading',{name:'Emergency reserve',exact:true}).evaluate(el=>el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(54)
  await page.screenshot({path:`.qa-checkpoints/vault-detail-${theme}-${viewport.width}.png`,fullPage:true})
  await detail.getByRole('button',{name:'Edit vault details',exact:true}).click()
  const edit=page.getByRole('dialog',{name:'Edit savings vault',exact:true})
  await expect(edit.getByLabel('Vault name',{exact:true})).toHaveValue('Emergency reserve')
  await expect(edit.getByLabel('Target amount',{exact:true})).toHaveValue('100000')
  await expectCompactModalFits(edit,viewport.width,viewport.height)
  await edit.getByRole('button',{name:'Cancel edit',exact:true}).click()
  await detail.getByRole('button',{name:'Add money',exact:true}).click()
  const transfer=page.getByRole('dialog',{name:'New Transaction',exact:true})
  await expect(transfer.getByLabel('To Account',{exact:true})).toHaveValue(`vault:${rows[0].id}`)
  await expectCompactModalFits(transfer,viewport.width,viewport.height)
  await transfer.getByRole('button',{name:'Close transaction',exact:true}).click()
  await detail.getByRole('button',{name:'Withdraw',exact:true}).click()
  await expect(transfer.getByLabel('From Account',{exact:true})).toHaveValue(`vault:${rows[0].id}`)
  await transfer.getByRole('button',{name:'Close transaction',exact:true}).click()
  await detail.getByRole('button',{name:'Reveal vault balance',exact:true}).click()
  await expect(detail.locator('[aria-label="Vault balance revealed"]')).toHaveText(formatINR(12500,2))
  await expect(detail.getByRole('progressbar')).toHaveAttribute('aria-valuenow','13')
  await detail.getByRole('link',{name:'Savings',exact:true}).click()
  await expect(page.locator('[aria-label="Vault balance hidden"]')).toHaveCount(2)
  expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})

test('vault detail page: complete history totals, filters, paging and account links',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'})
  const {evidence,rows,offsets}=await installVaultDetailFixtures(page,'light',505)
  await page.goto(`/vaults/${rows[0].id}`)
  const detail=page.locator('.vault-detail-page')
  await expect(detail.getByText('505 entries',{exact:true})).toBeVisible()
  expect(offsets).toContain(0);expect(offsets).toContain(500)
  await detail.getByRole('button',{name:'Reveal vault balance',exact:true}).click()
  await expect(detail.locator('dl').getByText(formatINR(2530,2),{exact:true})).toBeVisible()
  await expect(detail.locator('dl').getByText(formatINR(1260,2),{exact:true})).toBeVisible()
  await expect(detail.getByText('1\u201325 of 505',{exact:true})).toBeVisible()
  await detail.getByRole('button',{name:'Next',exact:true}).click()
  await expect(detail.getByText('26\u201350 of 505',{exact:true})).toBeVisible()
  await detail.getByLabel('Movement',{exact:true}).selectOption('withdrawal')
  await expect(detail.getByText('1\u201325 of 252',{exact:true})).toBeVisible()
  await detail.getByLabel('Search history',{exact:true}).fill('no matching bank')
  await expect(detail.getByText('No movements match these filters.',{exact:true})).toBeVisible()
  await detail.getByRole('button',{name:'Clear filters',exact:true}).click()
  await detail.getByLabel('From',{exact:true}).fill('2026-10-31');await detail.getByLabel('To',{exact:true}).fill('2026-10-31')
  await expect(detail.locator('.vault-history-row')).toHaveCount(1)
  await detail.locator('.vault-history-row').getByRole('link',{name:'Synthetic primary bank',exact:true}).click()
  await expect(page).toHaveURL(`/accounts/${syntheticAccountId}`)
  expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})

test('vault detail page: Accounts and search link to details, edit persists without balance posting',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'})
  const {evidence,rows,calls}=await installVaultDetailFixtures(page)
  const edits:Array<Record<string,unknown>>=[]
  await page.route(`${backendOrigin}/rest/v1/savings_vaults**`,async route=>{
    if(route.request().method()!=='PATCH')return route.fallback()
    expect(new URL(route.request().url()).searchParams.get('id')).toBe(`eq.${rows[0].id}`)
    const body=route.request().postDataJSON();edits.push(body);Object.assign(rows[0],body)
    return fulfillJson(route,null)
  })
  await page.goto('/accounts')
  await page.getByRole('link',{name:'Open Emergency reserve',exact:true}).click()
  await expect(page).toHaveURL(`/vaults/${rows[0].id}`)
  await page.locator('.vault-detail-page').getByRole('button',{name:'Edit vault details',exact:true}).click()
  const edit=page.getByRole('dialog',{name:'Edit savings vault',exact:true})
  await edit.getByLabel('Vault name',{exact:true}).fill('Updated emergency reserve')
  await edit.getByRole('button',{name:'Save changes',exact:true}).click()
  await expect(edit).toHaveCount(0)
  await expect(page.getByRole('heading',{name:'Updated emergency reserve',exact:true})).toBeVisible()
  expect(edits).toHaveLength(1);expect(edits[0]).not.toHaveProperty('current_balance');expect(calls).toHaveLength(0)
  await page.keyboard.press('Control+k')
  const search=page.getByRole('dialog',{name:'Search RR Capital',exact:true})
  await search.getByRole('combobox').fill('Updated')
  const match=search.getByRole('group',{name:'Vaults',exact:true}).getByRole('option').filter({hasText:'Updated emergency reserve'})
  await expect(match).not.toContainText('12,500')
  await match.click();await expect(search).toHaveCount(0)
  await expect(page).toHaveURL(`/vaults/${rows[0].id}`)
  await expect(page.locator('[aria-label="Vault balance hidden"]')).toHaveCount(1)
  expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})

test('vault detail page: unavailable owners and failed history never show another vault or fabricated totals',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'})
  const {evidence,rows}=await installVaultDetailFixtures(page)
  await page.goto('/vaults/not-a-vault')
  await expect(page.getByRole('heading',{name:'Vault unavailable',exact:true})).toBeVisible()
  await expect(page.locator('.vault-detail-page')).toHaveCount(0)
  await page.route(`${backendOrigin}/rest/v1/savings_vault_movements**`,route=>fulfillJson(route,{message:'not available'},500))
  await page.goto(`/vaults/${rows[0].id}`)
  await expect(page.getByRole('alert')).toContainText('Could not load vault history')
  await expect(page.getByLabel('History not loaded')).toHaveCount(4)
  await page.route(`${backendOrigin}/rest/v1/savings_vaults**`,route=>fulfillJson(route,[{...rows[0],user_id:syntheticSearchProfileId,name:'Other profile vault'}]))
  await page.reload()
  await expect(page.getByRole('heading',{name:'Vault unavailable',exact:true})).toBeVisible()
  await expect(page.locator('.vault-detail-page')).toHaveCount(0)
  expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})

for(const theme of ['light','dark'] as const) for(const viewport of [{width:1366,height:768},{width:390,height:844},{width:320,height:568}]) test(`vault transfer modal: grouped choices, prefilled contribution and withdrawal ${theme} ${viewport.width}`,async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});await page.setViewportSize(viewport)
  const {evidence,rows,calls}=await installVaultTransferFixtures(page,theme)
  await page.goto('/vaults')
  const card=page.locator('article').filter({hasText:'Emergency reserve'})
  await expect(card).toHaveCount(1)
  await expect(page.getByRole('heading',{name:'Move money',exact:true})).toHaveCount(0)
  await card.getByRole('button',{name:'Add money',exact:true}).click()
  const modal=page.getByRole('dialog',{name:'New Transaction',exact:true})
  await expect(modal.getByLabel('To Account',{exact:true})).toHaveValue(`vault:${rows[0].id}`)
  await expect(modal.getByLabel('From Account',{exact:true})).toHaveValue(syntheticAccountId)
  await expect(modal.locator('optgroup[label="Savings Vaults"]')).toHaveCount(2)
  expect((await modal.locator('optgroup[label="Savings Vaults"]').allTextContents()).join(' ')).not.toContain('12,500')
  await expect(modal.getByLabel('Occurrence date')).toHaveAttribute('readonly','')
  await expect(modal.getByLabel('Description',{exact:true})).toHaveAttribute('readonly','')
  await expect(modal.getByText('Advanced options',{exact:true})).toHaveCount(0)
  await modal.getByLabel('Amount',{exact:true}).fill('1250')
  await expectCompactModalFits(modal,viewport.width,viewport.height)
  await modal.screenshot({path:`.qa-checkpoints/vault-transfer-${theme}-${viewport.width}.png`})
  await modal.getByRole('button',{name:'Record contribution',exact:true}).click()
  await expect(modal).toHaveCount(0)
  expect(calls).toHaveLength(1)
  expect(calls[0]).toMatchObject({p_vault_id:rows[0].id,p_account_id:syntheticAccountId,p_amount:1250,p_direction:'contribution'})
  await card.getByRole('button',{name:'Withdraw',exact:true}).click()
  await expect(modal.getByLabel('From Account',{exact:true})).toHaveValue(`vault:${rows[0].id}`)
  await expect(modal.getByLabel('To Account',{exact:true})).toHaveValue(syntheticAccountId)
  await modal.getByLabel('To Account',{exact:true}).selectOption(`vault:${rows[1].id}`)
  await expect(modal.getByLabel('From Account',{exact:true})).toHaveValue(syntheticAccountId)
  await modal.getByLabel('From Account',{exact:true}).selectOption(`vault:${rows[0].id}`)
  await expect(modal.getByLabel('To Account',{exact:true})).toHaveValue(syntheticAccountId)
  await modal.getByLabel('Amount',{exact:true}).fill('500')
  await modal.getByRole('button',{name:'Record withdrawal',exact:true}).click()
  await expect(modal).toHaveCount(0)
  expect(calls).toHaveLength(2)
  expect(calls[1]).toMatchObject({p_vault_id:rows[0].id,p_account_id:syntheticAccountId,p_amount:500,p_direction:'withdrawal'})
  expect(calls[0].p_request_id).not.toBe(calls[1].p_request_id)
  expect(await page.evaluate(async()=>{const request=indexedDB.open('FinancialOS_OfflineDB');return await new Promise(resolve=>{request.onsuccess=()=>{const db=request.result;if(!db.objectStoreNames.contains('outbox')){db.close();resolve(0);return}const q=db.transaction('outbox').objectStore('outbox').count();q.onsuccess=()=>{db.close();resolve(q.result)}}})})).toBe(0)
  expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})

test('vault transfer modal: global entry routes vaults separately, preserves normal transfers and mode changes',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'})
  const {evidence,rows,calls}=await installVaultTransferFixtures(page)
  const ledger:Array<Record<string,unknown>>=[]
  await page.route(`${backendOrigin}/rest/v1/rpc/post_ledger_transaction`,async route=>{ledger.push(route.request().postDataJSON());await fulfillJson(route,'30000000-0000-4000-a000-000000000093')})
  await page.goto('/accounts')
  await page.locator('.app-desktop-fab').click();await page.getByRole('button',{name:'Transaction',exact:true}).click()
  const modal=page.getByRole('dialog',{name:'New Transaction',exact:true})
  await expect(modal.locator('optgroup[label="Savings Vaults"]')).toHaveCount(0)
  await modal.getByRole('button',{name:'transfer',exact:true}).click()
  await modal.getByLabel('From Account',{exact:true}).selectOption(syntheticCardAccountId)
  await modal.getByLabel('To Account',{exact:true}).selectOption(`vault:${rows[0].id}`)
  await expect(modal.getByRole('button',{name:'Record contribution',exact:true})).toBeVisible()
  await expect(modal.getByLabel('From Account',{exact:true})).toHaveValue(syntheticAccountId)
  await modal.getByLabel('From Account',{exact:true}).selectOption(`vault:${rows[1].id}`)
  await expect(modal.getByLabel('To Account',{exact:true})).toHaveValue(syntheticAccountId)
  await expect(modal.getByRole('button',{name:'Record withdrawal',exact:true})).toBeVisible()
  await modal.getByRole('button',{name:'income',exact:true}).click()
  await expect(modal.getByLabel('To Account',{exact:true})).toHaveValue(syntheticAccountId)
  await expect(modal.locator('optgroup[label="Savings Vaults"]')).toHaveCount(0)
  await expect(modal.getByLabel('Description',{exact:true})).not.toHaveAttribute('readonly','')
  await modal.getByRole('button',{name:'transfer',exact:true}).click()
  await modal.getByLabel('From Account',{exact:true}).selectOption(syntheticAccountId)
  await modal.getByLabel('To Account',{exact:true}).selectOption(syntheticCardAccountId)
  await modal.getByLabel('Description',{exact:true}).fill('Normal account transfer')
  await modal.getByLabel('Amount',{exact:true}).fill('100')
  await modal.getByRole('button',{name:'Log Transaction',exact:true}).click()
  await expect(modal).toHaveCount(0)
  expect(ledger).toHaveLength(1);expect(calls).toHaveLength(0)
  expect(ledger[0]).toMatchObject({p_from_account_id:syntheticAccountId,p_to_account_id:syntheticCardAccountId,p_amount:100})
  expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})

test('vault transfer modal: failed save retries the same request and offline draft is retained',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'})
  const {evidence,rows}=await installVaultTransferFixtures(page)
  page.on('dialog',dialog=>void dialog.accept())
  const calls:Array<Record<string,unknown>>=[]
  await page.route(`${backendOrigin}/rest/v1/rpc/adjust_savings_vault_balance`,async route=>{const body=route.request().postDataJSON();calls.push(body);if(body.p_amount===999999)return fulfillJson(route,{code:'22023',message:'The vault does not have enough balance for this withdrawal.'},400);await fulfillJson(route,calls.length===1?{code:'XX000',message:'temporary failure'}:'30000000-0000-4000-a000-000000000094',calls.length===1?500:200)})
  await page.goto('/vaults');const card=page.locator('article').filter({hasText:'Emergency reserve'})
  await card.getByRole('button',{name:'Add money',exact:true}).click()
  const modal=page.getByRole('dialog',{name:'New Transaction',exact:true})
  await modal.getByLabel('Amount',{exact:true}).fill('125')
  await page.evaluate(()=>Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false}))
  await modal.getByRole('button',{name:'Record contribution',exact:true}).click()
  await expect(modal.getByRole('alert')).toContainText('internet connection')
  expect(calls).toHaveLength(0);await expect(modal.getByLabel('Amount',{exact:true})).toHaveValue('125')
  await page.evaluate(()=>Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>true}))
  await modal.getByRole('button',{name:'Record contribution',exact:true}).click()
  await expect(modal.getByRole('alert')).toBeVisible()
  await expect(modal.getByRole('button',{name:'Record contribution',exact:true})).toBeEnabled()
  await modal.getByRole('button',{name:'Close transaction',exact:true}).click()
  await card.getByRole('button',{name:'Add money',exact:true}).click()
  await modal.getByLabel('Amount',{exact:true}).fill('125')
  await modal.getByRole('button',{name:'Record contribution',exact:true}).click()
  await expect(modal).toHaveCount(0)
  expect(calls).toHaveLength(2);expect(calls[0].p_request_id).toBe(calls[1].p_request_id)
  await card.getByRole('button',{name:'Add money',exact:true}).click()
  await modal.getByLabel('Amount',{exact:true}).fill('125')
  await modal.getByRole('button',{name:'Record contribution',exact:true}).click()
  await expect(modal).toHaveCount(0)
  expect(calls).toHaveLength(3);expect(calls[2].p_request_id).not.toBe(calls[0].p_request_id)
  await card.getByRole('button',{name:'Withdraw',exact:true}).click()
  await modal.getByLabel('Amount',{exact:true}).fill('999999')
  await modal.getByRole('button',{name:'Record withdrawal',exact:true}).click()
  await expect(modal.getByRole('alert')).toContainText('not have enough')
  expect(calls).toHaveLength(4)
  expect(rows[0].id).toBeTruthy()
  expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})

async function installVaultRevealFixtures(page: Page, pin = true) {
  const evidence=await installSyntheticBackend(page,'light')
  if(pin) await page.addInitScript(()=>{localStorage.setItem('financial_os_pin','2468');localStorage.setItem('financial_os_autolock','false')})
  const rows=[{id:'vault-one',user_id:syntheticUserId,name:'Emergency reserve',target_amount:100000,current_balance:12500,color:'emerald',icon:'vault',exclude_from_liquidity:true,created_at:'2026-01-01',updated_at:'2026-01-01'},
    {id:'vault-two',user_id:syntheticUserId,name:'Travel reserve',target_amount:80000,current_balance:34500,color:'indigo',icon:'travel',exclude_from_liquidity:true,created_at:'2026-01-01',updated_at:'2026-01-01'}]
  await page.route(`${backendOrigin}/rest/v1/savings_vaults**`,async route=>route.request().method()==='GET'?fulfillJson(route,rows):route.fallback())
  return evidence
}

test('vault reveal: one PIN fallback reveals all, hide/remask and route boundaries close the view grant',async({page})=>{
  const evidence=await installVaultRevealFixtures(page)
  await page.goto('/vaults')
  await expect(page.locator('[aria-label="Vault balance hidden"]')).toHaveCount(2)
  await expect(page.getByRole('button',{name:'Use app PIN',exact:true})).toHaveCount(0)
  await expect(page.locator('.vault-visibility-button')).toHaveCount(0)
  await page.locator('.vault-balance-toggle').first().click()
  const dialog=page.getByRole('dialog',{name:'Verify to reveal all balances'})
  await expect(dialog).toBeVisible()
  await expect(dialog.getByLabel('4-digit app PIN')).toHaveAttribute('type','password')
  await expect(dialog.getByRole('button',{name:'Verify',exact:true})).toHaveCount(0)
  await dialog.getByLabel('4-digit app PIN').fill('000')
  await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(0)
  await dialog.getByLabel('4-digit app PIN').press('0')
  
  await expect(dialog.getByRole('alert')).toContainText('Incorrect')
  expect(await page.evaluate(()=>localStorage.getItem('financial_os_pin_failures'))).toBe('1')
  await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(0)
  await dialog.getByLabel('4-digit app PIN').fill('246')
  await expect(page.locator('[aria-label="Vault balance hidden"]')).toHaveCount(2)
  await dialog.getByLabel('4-digit app PIN').press('8')
  
  await expect(dialog).not.toBeVisible()
  await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(2)
  await page.locator('.vault-balance-toggle').first().click()
  await expect(page.locator('[aria-label="Vault balance hidden"]')).toHaveCount(2)
  await page.locator('.vault-balance-toggle').first().click()
  await dialog.getByLabel('4-digit app PIN').fill('2468');
  await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(2)
  await page.evaluate(()=>window.dispatchEvent(new Event('rr:workspace-locked')))
  await expect(page.locator('[aria-label="Vault balance hidden"]')).toHaveCount(2)
  await navigateWithinWorkspace(page,'/accounts')
  await expect(page.getByRole('heading',{name:'Accounts',exact:true})).toBeVisible()
  await expect(page.locator('[aria-label="Vault balance hidden"]')).toHaveCount(2)
  expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})

test('vault reveal: registered browser biometrics take priority over an existing PIN and reveal every balance once',async({page,context})=>{
  const evidence=await installVaultRevealFixtures(page)
  let devices:Array<{id:string}>=[]
  await page.route(`${backendOrigin}/rest/v1/profiles**`,async route=>{
    if(route.request().method()!=='GET') return route.fallback()
    await fulfillJson(route,{...syntheticProfile,theme_mode:'light',is_biometric_enabled:devices.length>0,registered_devices:devices})
  })
  await page.addInitScript(()=>localStorage.setItem('financial_os_devices',JSON.stringify([{id:'invalid-old-owner-device'}])))
  const cdp=await context.newCDPSession(page)
  await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true})
  await cdp.send('WebAuthn.enable')
  const {authenticatorId}=await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}})
  await page.goto('http://localhost:5191/vaults')
  const id=await page.evaluate(async()=>{
    const credential=await navigator.credentials.create({publicKey:{challenge:crypto.getRandomValues(new Uint8Array(32)),rp:{name:'Synthetic vault test'},user:{id:crypto.getRandomValues(new Uint8Array(16)),name:'test@example.invalid',displayName:'Synthetic user'},pubKeyCredParams:[{type:'public-key',alg:-7}],authenticatorSelection:{authenticatorAttachment:'platform',userVerification:'required'},timeout:10000}}) as PublicKeyCredential
    return btoa(String.fromCharCode(...new Uint8Array(credential.rawId)))
  })
  devices=[{id}]
  const assertions:string[]=[];cdp.on('WebAuthn.credentialAsserted',event=>assertions.push(event.authenticatorId))
  await page.locator('.vault-balance-toggle').first().click()
  await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(2)
  await expect(page.getByRole('dialog',{name:'Verify to reveal all balances'})).toHaveCount(0)
  expect(assertions).toEqual([authenticatorId])
  await cdp.send('WebAuthn.removeVirtualAuthenticator',{authenticatorId})
  await cdp.send('WebAuthn.disable')
  expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})

test('vault reveal: an inactive foreground view remasks after the existing timeout',async({page})=>{
  test.setTimeout(60000) // The view hides itself after 30 seconds without activity.
  await installVaultRevealFixtures(page)
  await page.goto('/vaults')
  await page.locator('.vault-balance-toggle').first().click()
  const dialog=page.getByRole('dialog',{name:'Verify to reveal all balances'})
  await dialog.getByLabel('4-digit app PIN').fill('2468')
  
  await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(2)
  await expect(page.locator('[aria-label="Vault balance hidden"]')).toHaveCount(2,{timeout:35000})
})

test('vault reveal: PIN fallback dialog stays above the mobile dock and balances stay hidden on cancel',async({page})=>{
  await installVaultRevealFixtures(page)
  await page.goto('/vaults')
  for(const size of [{width:1440,height:900},{width:390,height:852},{width:320,height:568}]){
    await page.setViewportSize(size)
    await page.locator('.vault-balance-toggle').first().click()
    const dialog=page.getByRole('dialog',{name:'Verify to reveal all balances'})
    await expect(dialog).toBeVisible()
    const box=await dialog.evaluate(el=>{const r=el.getBoundingClientRect();return {top:r.top,bottom:r.bottom,horizontal:el.scrollWidth-el.clientWidth,locked:document.body.style.overflow}})
    expect(box.top).toBeGreaterThanOrEqual(0);expect(box.bottom).toBeLessThanOrEqual(size.height-(size.width<768?96:0));expect(box.horizontal).toBeLessThanOrEqual(1);expect(box.locked).toBe('hidden')
    await page.screenshot({path:`.qa-checkpoints/vault-pin-fallback-${size.width}.png`})
    await page.keyboard.press('Escape')
    await expect(dialog).not.toBeVisible()
    await expect(page.locator('[aria-label="Vault balance hidden"]')).toHaveCount(2)
  }
})

async function installNativeVaultBridge(page:Page){
  await page.addInitScript(()=>{
    const w=window as any,callbacks=new Map<string,{event:string;callback:(value:any)=>void}>();let next=0
    const state={active:true,enabled:false,biometryAvailable:true,calls:0,permissionRequests:0,finish:null as null|((ok:boolean)=>void),lastOptions:null as any}
    const methods:Record<string,string[]>={App:['getState','getInfo','getLaunchUrl','removeListener'],BiometricPreference:['isEnabled','setEnabled'],BiometricAuthNative:['checkBiometry','internalAuthenticate'],DashboardWidget:['syncSummary'],LauncherIcon:['getIcon'],MessagingIntake:['getCandidates','setActiveOwner','checkSmsPermissions','checkNotificationAccess','checkNotificationPermission','requestSmsPermissions','requestNotificationPermission','openNotificationAccessSettings']}
    w.CapacitorCustomPlatform={name:'android'}
    w.Capacitor={PluginHeaders:Object.entries(methods).map(([name,list])=>({name,methods:[...list.map(name=>({name,rtype:'promise'})),...(name==='App'?[{name:'addListener',rtype:'callback'}]:[])]})),nativeCallback:(_plugin:string,_method:string,options:any,callback:(value:any)=>void)=>{const id=String(++next);callbacks.set(id,{event:options.eventName,callback});return Promise.resolve(id)},nativePromise:(plugin:string,method:string,options:any)=>{
      if(plugin==='App'){
        if(method==='getState')return Promise.resolve({isActive:state.active})
        if(method==='getInfo')return Promise.resolve({version:'test',build:'999999999'})
        if(method==='getLaunchUrl')return Promise.resolve({})
        if(method==='removeListener'){callbacks.delete(options.callbackId);return Promise.resolve({})}
      }
      if(plugin==='BiometricPreference')return Promise.resolve({enabled:state.enabled})
      if(plugin==='BiometricAuthNative'&&method==='checkBiometry')return Promise.resolve({isAvailable:state.biometryAvailable,biometryType:3,biometryTypes:[3],deviceIsSecure:true,strongBiometryIsAvailable:true})
      if(plugin==='BiometricAuthNative'&&method==='internalAuthenticate'){state.calls++;state.lastOptions=options;return new Promise((resolve,reject)=>{state.finish=(ok:boolean)=>{state.finish=null;ok?resolve({}):reject(new Error('Synthetic biometric cancellation'))}})}
      if(plugin==='MessagingIntake'&&(method.startsWith('request')||method==='openNotificationAccessSettings')){state.permissionRequests++;return Promise.resolve({granted:false})}
      if(plugin==='MessagingIntake'&&method.startsWith('check'))return Promise.resolve({granted:false,enabled:false})
      if(plugin==='MessagingIntake'&&method==='getCandidates')return Promise.resolve({candidates:[]})
      if(plugin==='LauncherIcon')return Promise.resolve({icon:'system'})
      return Promise.resolve({})
    }}
    w.__rrNativeVault={state,emit:(active:boolean)=>{state.active=active;callbacks.forEach(value=>{if(value.event==='appStateChange')value.callback({isActive:active})})},complete:(ok:boolean)=>state.finish?.(ok)}
  })
  await page.route(`${backendOrigin}/rest/v1/profiles**`,async route=>{
    if(route.request().method()!=='GET')return route.fallback()
    const enabled=await page.evaluate(()=>(window as any).__rrNativeVault.state.enabled)
    await fulfillJson(route,{...syntheticProfile,is_biometric_enabled:enabled})
  })
  await page.route('https://financial-os-orcin-ten.vercel.app/android/version.json**',async route=>fulfillJson(route,{version:'test',buildNumber:1,downloadUrl:'https://financial-os-orcin-ten.vercel.app/android/RR-Capital.apk',releaseNotes:'test',minSupportedVersion:'0',packageId:'com.rrcapital.finance',versionCode:1,sha256:'a'.repeat(64)}))
}

test('vault reveal: native bridge verifies once for all cards and survives its own biometric lifecycle',async({page})=>{
  const evidence=await installVaultRevealFixtures(page)
  await installNativeVaultBridge(page)
  await page.goto('/vaults')
  await expect(page.locator('[aria-label="Vault balance hidden"]')).toHaveCount(2)
  await page.evaluate(()=>(window as any).__rrNativeVault.state.enabled=true)
  await expect(page.locator('[aria-label="Vault balance hidden"]')).toHaveCount(2)
  await page.locator('.vault-balance-toggle').first().click()
  await expect.poll(()=>page.evaluate(()=>(window as any).__rrNativeVault.state.calls)).toBe(1)
  await page.evaluate(()=>{const bridge=(window as any).__rrNativeVault;bridge.state.enabled=true;bridge.emit(false);bridge.emit(true);bridge.complete(true)})
  await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(2)
  expect(await page.evaluate(()=>(window as any).__rrNativeVault.state.calls)).toBe(1)
  expect(await page.evaluate(()=>(window as any).__rrNativeVault.state.lastOptions.reason)).toContain('all your savings vault balances')
  await page.evaluate(()=>(window as any).__rrNativeVault.emit(false))
  await expect(page.locator('[aria-label="Vault balance hidden"]')).toHaveCount(2)
  expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})

test('vault reveal: cancelled native checks and late results never reveal a new route',async({page})=>{
  await installVaultRevealFixtures(page)
  await installNativeVaultBridge(page)
  await page.goto('/vaults')
  await expect(page.locator('[aria-label="Vault balance hidden"]')).toHaveCount(2)
  await page.evaluate(()=>(window as any).__rrNativeVault.state.enabled=true)
  await page.locator('.vault-balance-toggle').first().click()
  await expect.poll(()=>page.evaluate(()=>(window as any).__rrNativeVault.state.calls)).toBe(1)
  await page.evaluate(()=>(window as any).__rrNativeVault.complete(false))
  const dialog=page.getByRole('dialog',{name:'Verify to reveal all balances'})
  await expect(dialog).toBeVisible()
  await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(0)
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click()
  await page.locator('.vault-balance-toggle').first().click()
  await expect.poll(()=>page.evaluate(()=>(window as any).__rrNativeVault.state.calls)).toBe(2)
  await navigateWithinWorkspace(page,'/accounts')
  await expect(page.getByRole('heading',{name:'Accounts',exact:true})).toBeVisible()
  await page.evaluate(()=>(window as any).__rrNativeVault.complete(true))
  await expect(page.locator('[aria-label="Vault balance hidden"]')).toHaveCount(2)
  await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(0)
})

for (const outcome of ['cancelled', 'failed', 'mismatched'] as const) test(`vault reveal: browser biometrics ${outcome} always offer the configured PIN`,async({page})=>{
  const evidence=await installVaultRevealFixtures(page)
  await page.route(`${backendOrigin}/rest/v1/profiles**`,async route=>{
    if(route.request().method()!=='GET')return route.fallback()
    await fulfillJson(route,{...syntheticProfile,theme_mode:'light',is_biometric_enabled:true,registered_devices:[{id:'dGVzdA=='}]})
  })
  await page.addInitScript(outcome=>{
    ;(window as any).__vaultBioAttempts=0
    Object.defineProperty(navigator.credentials,'get',{configurable:true,value:async()=>{
      ;(window as any).__vaultBioAttempts++
      if(outcome==='mismatched')return null
      throw new DOMException(outcome==='cancelled'?'User cancelled':'Biometric mismatch',outcome==='cancelled'?'NotAllowedError':'UnknownError')
    }})
  },outcome)
  await page.goto('/vaults')
  await expect(page.locator('.vault-use-pin')).toHaveCount(0)
  await page.locator('.vault-balance-toggle').first().click()
  const pin=page.getByRole('dialog',{name:'Verify to reveal all balances'})
  await expect(pin).toBeVisible()
  expect(await page.evaluate(()=>(window as any).__vaultBioAttempts)).toBe(1)
  await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(0)
  await pin.getByLabel('4-digit app PIN').fill('2468')
  
  await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(2)
  await page.locator('.vault-balance-toggle').first().click()
  await page.locator('.vault-balance-toggle').first().click()
  await expect(pin).toBeVisible()
  expect(await page.evaluate(()=>(window as any).__vaultBioAttempts)).toBe(2)
  await pin.getByLabel('4-digit app PIN').fill('0000');
  await expect(pin.getByRole('alert')).toContainText('Incorrect')
  await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(0)
  await pin.getByLabel('4-digit app PIN').fill('2468');
  await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(2)
  expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})

test('vault reveal: Android PIN-only skips biometrics; cancelled and unavailable biometrics allow PIN',async({page})=>{
  const evidence=await installVaultRevealFixtures(page)
  await installNativeVaultBridge(page)
  await page.goto('/vaults')
  await page.locator('.vault-balance-toggle').first().click()
  const pin=page.getByRole('dialog',{name:'Verify to reveal all balances'})
  await expect(pin).toBeVisible()
  expect(await page.evaluate(()=>(window as any).__rrNativeVault.state.calls)).toBe(0)
  await pin.getByLabel('4-digit app PIN').fill('2468');
  await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(2)
  await page.locator('.vault-balance-toggle').first().click()
  await page.evaluate(()=>(window as any).__rrNativeVault.state.enabled=true)
  await page.locator('.vault-balance-toggle').first().click()
  await expect.poll(()=>page.evaluate(()=>(window as any).__rrNativeVault.state.calls)).toBe(1)
  await page.evaluate(()=>{const bridge=(window as any).__rrNativeVault;bridge.emit(false);bridge.emit(true);bridge.complete(false)})
  await expect(pin).toBeVisible()
  await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(0)
  await pin.getByLabel('4-digit app PIN').fill('2468');
  await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(2)
  await page.locator('.vault-balance-toggle').first().click()
  await page.evaluate(()=>(window as any).__rrNativeVault.state.biometryAvailable=false)
  await page.locator('.vault-balance-toggle').first().click();await expect(pin).toBeVisible()
  expect(await page.evaluate(()=>(window as any).__rrNativeVault.state.calls)).toBe(1)
  await pin.getByLabel('4-digit app PIN').fill('2468');
  await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(2)
  await page.locator('.vault-balance-toggle').first().click()
  await page.locator('.vault-balance-toggle').first().click()
  await expect(pin).toBeVisible()
  expect(await page.evaluate(()=>(window as any).__rrNativeVault.state.calls)).toBe(1)
  expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})

test('vault reveal: a cancelled native prompt in the background cannot leave a PIN handoff or reveal grant',async({page})=>{
  await installVaultRevealFixtures(page)
  await installNativeVaultBridge(page)
  await page.goto('/vaults')
  await expect(page.locator('[aria-label="Vault balance hidden"]')).toHaveCount(2)
  await page.evaluate(()=>(window as any).__rrNativeVault.state.enabled=true)
  await page.locator('.vault-balance-toggle').first().click()
  await expect.poll(()=>page.evaluate(()=>(window as any).__rrNativeVault.state.calls)).toBe(1)
  await page.evaluate(()=>{const bridge=(window as any).__rrNativeVault;bridge.emit(false);bridge.complete(false)})
  await expect(page.locator('.vault-balance-toggle').first()).toBeEnabled()
  await expect(page.getByRole('dialog',{name:'Verify to reveal all balances'})).toHaveCount(0)
  await page.evaluate(()=>(window as any).__rrNativeVault.emit(true))
  await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(0)
  await expect(page.getByRole('dialog',{name:'Verify to reveal all balances'})).toHaveCount(0)
})

test('vault reveal: configured PIN remains usable when the profile settings read fails',async({page})=>{
  await installVaultRevealFixtures(page)
  await page.route(`${backendOrigin}/rest/v1/profiles**`,async route=>{
    const select=new URL(route.request().url()).searchParams.get('select')||''
    if(!select.includes('registered_devices'))return route.fallback()
    await fulfillJson(route,{message:'Synthetic settings unavailable'},400)
  })
  await page.goto('/vaults');await page.locator('.vault-balance-toggle').first().click()
  const pin=page.getByRole('dialog',{name:'Verify to reveal all balances'})
  await expect(pin).toBeVisible();await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(0)
  await pin.getByLabel('4-digit app PIN').fill('2468');
  await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(2)
})

test('vault reveal: no configured lock reveals directly, while a mismatched authenticated owner stays masked',async({page})=>{
  const evidence=await installVaultRevealFixtures(page,false)
  await page.goto('/vaults')
  await page.locator('.vault-balance-toggle').first().click()
  await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(2)
  await expect(page.locator('.vault-visibility-error')).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.locator('.vault-balance-toggle').first().click()
  await expect(page.locator('[aria-label="Vault balance hidden"]')).toHaveCount(2)
  await page.route(`${backendOrigin}/auth/v1/user`,async route=>fulfillJson(route,{...syntheticUser,id:syntheticSearchProfileId}))
  await page.locator('.vault-balance-toggle').first().click()
  await expect(page.locator('.vault-visibility-error')).toContainText('Sign in again')
  await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(0)
  expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})

for(const pinConfigured of [true,false]) test(`vault reveal: disabled biometrics ignore retained devices with PIN ${pinConfigured}`,async({page})=>{
  const evidence=await installVaultRevealFixtures(page,pinConfigured)
  await page.route(`${backendOrigin}/rest/v1/profiles**`,async route=>{
    if(route.request().method()!=='GET')return route.fallback()
    await fulfillJson(route,{...syntheticProfile,is_biometric_enabled:false,registered_devices:[{id:'dGVzdA=='}]})
  })
  await page.addInitScript(()=>{
    ;(window as any).__vaultBioAttempts=0
    Object.defineProperty(navigator.credentials,'get',{configurable:true,value:async()=>{(window as any).__vaultBioAttempts++;throw new DOMException('Should not prompt','NotAllowedError')}})
  })
  await page.goto('/vaults')
  await page.locator('.vault-balance-toggle').first().click()
  const dialog=page.getByRole('dialog',{name:'Verify to reveal all balances'})
  if(pinConfigured){
    await expect(dialog).toBeVisible()
    await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(0)
    await dialog.getByLabel('4-digit app PIN').fill('2468')
    
  }else await expect(dialog).toHaveCount(0)
  await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(2)
  expect(await page.evaluate(()=>(window as any).__vaultBioAttempts)).toBe(0)
  expect(evidence.tableMutations).toEqual([])
})

test('vault reveal: configured biometrics and unreadable security settings never fall back to direct reveal',async({page})=>{
  await installVaultRevealFixtures(page,false)
  let fail=false
  await page.route(`${backendOrigin}/rest/v1/profiles**`,async route=>{
    const selection=new URL(route.request().url()).searchParams.get('select') || ''
    if(route.request().method()!=='GET'||!selection.includes('registered_devices'))return route.fallback()
    await fulfillJson(route,fail?{message:'Synthetic settings unavailable'}:{...syntheticProfile,is_biometric_enabled:true,registered_devices:[]},fail?400:200)
  })
  await page.goto('/vaults')
  await page.locator('.vault-balance-toggle').first().click()
  await expect(page.locator('.vault-visibility-error')).toContainText('no registered device authentication')
  await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(0)
  fail=true
  await page.locator('.vault-balance-toggle').first().click()
  await expect(page.locator('.vault-visibility-error')).toContainText('Could not verify your security settings')
  await expect(page.locator('[aria-label="Vault balance hidden"]')).toHaveCount(2)
})

test('vault reveal: native users without an app lock reveal directly even when phone biometrics are enrolled',async({page})=>{
  const evidence=await installVaultRevealFixtures(page,false)
  await installNativeVaultBridge(page)
  await page.goto('/vaults')
  await expect(page.locator('[aria-label="Vault balance hidden"]')).toHaveCount(2)
  await page.locator('.vault-balance-toggle').first().click()
  await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(2)
  expect(await page.evaluate(()=>(window as any).__rrNativeVault.state.calls)).toBe(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.locator('.vault-balance-toggle').first().click()
  await page.evaluate(()=>(window as any).__rrNativeVault.state.enabled=true)
  await page.locator('.vault-balance-toggle').first().click()
  await expect.poll(()=>page.evaluate(()=>(window as any).__rrNativeVault.state.calls)).toBe(1)
  expect(await page.evaluate(()=>(window as any).__rrNativeVault.state.lastOptions.reason)).toContain('all your savings vault balances')
  await page.evaluate(()=>(window as any).__rrNativeVault.complete(false))
  await expect(page.locator('[aria-label="Vault balance hidden"]')).toHaveCount(2)
  await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(0)
  expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})

test('vault reveal: a native result received in the background never reveals on a later resume',async({page})=>{
  await installVaultRevealFixtures(page)
  await installNativeVaultBridge(page)
  await page.goto('/vaults')
  await expect(page.locator('[aria-label="Vault balance hidden"]')).toHaveCount(2)
  await page.evaluate(()=>(window as any).__rrNativeVault.state.enabled=true)
  await page.locator('.vault-balance-toggle').first().click()
  await expect.poll(()=>page.evaluate(()=>(window as any).__rrNativeVault.state.calls)).toBe(1)
  await page.evaluate(()=>{const bridge=(window as any).__rrNativeVault;bridge.emit(false);bridge.complete(true)})
  await expect(page.locator('.vault-balance-toggle').first()).toBeEnabled()
  await expect(page.locator('[aria-label="Vault balance hidden"]')).toHaveCount(2)
  await page.evaluate(()=>(window as any).__rrNativeVault.emit(true))
  await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(0)
  await page.locator('.vault-balance-toggle').first().click()
  await expect.poll(()=>page.evaluate(()=>(window as any).__rrNativeVault.state.calls)).toBe(2)
  await page.evaluate(()=>(window as any).__rrNativeVault.complete(true))
  await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(2)
})

test('browser passkeys: provider labels use AAGUID with a safe unknown fallback',()=>{
  const provider=(id:string)=>{
    const bytes=new Uint8Array(53);bytes[32]=0x40
    bytes.set(id.replaceAll('-','').match(/../g)!.map(v=>Number.parseInt(v,16)),37)
    return passkeyProvider({getAuthenticatorData:()=>bytes.buffer} as AuthenticatorAttestationResponse)
  }
  expect(provider('ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4').provider_name).toBe('Google Password Manager')
  expect(provider('9ddd1817-af5a-4672-a2b9-3e3dd95000a9').provider_name).toBe('Windows Hello')
  expect(provider('00000000-0000-0000-0000-000000000000').provider_name).toBe('Passkey')
})

test('browser passkeys: real authenticator registration excludes duplicates and permits another provider',async({page,context})=>{
  await page.emulateMedia({reducedMotion:'reduce'})
  const evidence=await installVaultRevealFixtures(page)
  let devices:any[]=[]
  await page.route(`${backendOrigin}/rest/v1/profiles**`,async route=>{
    const method=route.request().method()
    if(method==='PATCH'){
      const body=route.request().postDataJSON()
      if(!Array.isArray(body.registered_devices))return route.fallback()
      devices=body.registered_devices
    }else if(method!=='GET')return route.fallback()
    await fulfillJson(route,{...syntheticProfile,is_biometric_enabled:true,registered_devices:devices})
  })
  await page.addInitScript(()=>{
    const create=navigator.credentials.create.bind(navigator.credentials)
    ;(window as any).__passkeyRequests=[]
    Object.defineProperty(navigator.credentials,'create',{configurable:true,value:(options:CredentialCreationOptions)=>{
      const key=options.publicKey!
      ;(window as any).__passkeyRequests.push({user:Array.from(new Uint8Array(key.user.id as ArrayBuffer)),exclude:(key.excludeCredentials||[]).map(v=>({id:Array.from(new Uint8Array(v.id as ArrayBuffer)),transports:v.transports})),attachment:key.authenticatorSelection?.authenticatorAttachment??null,residentKey:key.authenticatorSelection?.residentKey})
      return create(options).then(credential=>{
        if(credential && (window as any).__passkeyRequests.length===1){
          const response=(credential as PublicKeyCredential).response as AuthenticatorAttestationResponse
          const original=response.getAuthenticatorData.bind(response)
          Object.defineProperty(response,'getAuthenticatorData',{value:()=>{const bytes=new Uint8Array(original());bytes.set([0xea,0x9b,0x8d,0x66,0x4d,0x01,0x1d,0x21,0x3c,0xe4,0xb6,0xb4,0x8c,0xb5,0x75,0xd4],37);return bytes.buffer}})
        }
        return credential
      })
    }})
  })
  const cdp=await context.newCDPSession(page)
  await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true})
  await cdp.send('WebAuthn.enable')
  const first=await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}})
  await page.goto('http://localhost:5191/settings?section=security')
  await page.getByRole('button',{name:'Add Device',exact:true}).press('Enter')
  await expect(page.getByRole('button',{name:'Remove device Google Password Manager',exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Rename passkey Google Password Manager',exact:true}).click()
  await page.getByRole('textbox',{name:'Passkey name',exact:true}).fill('Windows Hello synthetic')
  for(const width of [390,320,1280]){
    await page.setViewportSize({width,height:852})
    const geometry=await page.getByRole('textbox',{name:'Passkey name',exact:true}).evaluate(el=>{const row=el.closest('div.p-3')!;const rect=row.getBoundingClientRect();return {left:rect.left,right:rect.right,overflow:row.scrollWidth-row.clientWidth}})
    expect(geometry.left).toBeGreaterThanOrEqual(0);expect(geometry.right).toBeLessThanOrEqual(width);expect(geometry.overflow).toBeLessThanOrEqual(1)
  }
  await page.getByRole('button',{name:'Save name',exact:true}).click()

  const save=()=>page.getByRole('region',{name:'Unsaved changes'}).getByRole('button',{name:'Save All Changes',exact:true}).press('Enter')
  await save();await expect(page.getByRole('region',{name:'Unsaved changes'})).toHaveCount(0)
  expect(devices).toHaveLength(1);expect(devices[0].rp_id).toBe('localhost');expect(devices[0].transports).toContain('internal')
  await page.getByRole('button',{name:'Add Device',exact:true}).press('Enter')
  await expect(page.getByRole('status').filter({hasText:'This authenticator is already registered'})).toBeVisible({timeout:15000})
  expect((await cdp.send('WebAuthn.getCredentials',{authenticatorId:first.authenticatorId})).credentials).toHaveLength(1)
  await expect(page.getByRole('button',{name:'Remove device Windows Hello synthetic',exact:true})).toHaveCount(1)
  await cdp.send('WebAuthn.removeVirtualAuthenticator',{authenticatorId:first.authenticatorId})
  const second=await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'usb',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}})
  await page.getByRole('button',{name:'Add Device',exact:true}).press('Enter')
  await expect(page.getByRole('button',{name:'Remove device Passkey',exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Rename passkey Passkey',exact:true}).click()
  await page.getByRole('textbox',{name:'Passkey name',exact:true}).fill('USB provider synthetic')
  await page.getByRole('textbox',{name:'Passkey name',exact:true}).press('Enter')

  await save();await expect(page.getByRole('region',{name:'Unsaved changes'})).toHaveCount(0)
  expect(devices).toHaveLength(2);expect(devices[1].transports).toContain('usb')
  const requests=await page.evaluate(()=>(window as any).__passkeyRequests)
  expect(requests.map((r:any)=>r.attachment)).toEqual([null,null,null])
  expect(requests.map((r:any)=>r.exclude.length)).toEqual([0,1,1])
  expect(requests[0].user).toEqual(requests[1].user);expect(requests[1].user).toEqual(requests[2].user)
  expect(requests[0].user).toHaveLength(32)
  await cdp.send('WebAuthn.removeVirtualAuthenticator',{authenticatorId:second.authenticatorId});await cdp.send('WebAuthn.disable')
  expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})

test('browser passkeys: unlock preserves transports, excludes other sites and accepts legacy IDs',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'})
  const evidence=await installVaultRevealFixtures(page)
  await page.route(`${backendOrigin}/rest/v1/profiles**`,async route=>{
    if(route.request().method()!=='GET')return route.fallback()
    await fulfillJson(route,{...syntheticProfile,is_biometric_enabled:true,registered_devices:[
      {id:'dGVzdA==',rp_id:'localhost',transports:['internal','hybrid']},{id:'dGVzdA',rp_id:'localhost',transports:['internal']},
      {id:'dXNi',transports:['usb']},{id:'b3RoZXI=',rp_id:'another.example',transports:['internal']},
    ]})
  })
  await page.addInitScript(()=>Object.defineProperty(navigator.credentials,'get',{configurable:true,value:async(options:CredentialRequestOptions)=>{
    ;(window as any).__passkeyUnlock=(options.publicKey?.allowCredentials||[]).map(v=>({id:Array.from(new Uint8Array(v.id as ArrayBuffer)),transports:v.transports}))
    throw new DOMException('User declined','NotAllowedError')
  }}))
  await page.goto('http://localhost:5191/vaults')
  await page.locator('.vault-balance-toggle').first().click()
  const pin=page.getByRole('dialog',{name:'Verify to reveal all balances'})
  await expect(pin).toBeVisible()
  expect(await page.evaluate(()=>(window as any).__passkeyUnlock)).toEqual([{id:[116,101,115,116],transports:['internal','hybrid']},{id:[117,115,98],transports:['usb']}])
  await pin.getByLabel('4-digit app PIN').fill('2468')
  await expect(pin).toHaveCount(0);await expect(page.locator('[aria-label="Vault balance revealed"]')).toHaveCount(2)
  expect(evidence.tableMutations).toEqual([])
})

test('browser passkeys: registration is single-flight and aborted when leaving Settings',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'})
  await installVaultRevealFixtures(page)
  await page.route(`${backendOrigin}/rest/v1/profiles**`,async route=>{
    if(route.request().method()!=='GET')return route.fallback()
    await fulfillJson(route,{...syntheticProfile,is_biometric_enabled:true,registered_devices:[{id:'dGVzdA=='}]})
  })
  await page.addInitScript(()=>Object.defineProperty(navigator.credentials,'create',{configurable:true,value:async(options:CredentialCreationOptions)=>{
    ;(window as any).__createCalls=((window as any).__createCalls||0)+1
    return new Promise((_resolve,reject)=>options.signal?.addEventListener('abort',()=>{(window as any).__createAborted=true;reject(new DOMException('Aborted','AbortError'))},{once:true}))
  }}))
  await page.goto('http://localhost:5191/settings?section=security')
  await page.getByRole('button',{name:'Add Device',exact:true}).click()
  await expect(page.getByRole('button',{name:'Registering...',exact:true})).toBeDisabled()
  await page.getByRole('button',{name:'Registering...',exact:true}).evaluate(el=>(el as HTMLButtonElement).click())
  expect(await page.evaluate(()=>(window as any).__createCalls)).toBe(1)
  await page.getByRole('button',{name:'Open all pages',exact:true}).click()
  await page.getByRole('dialog',{name:'All pages',exact:true}).getByRole('link',{name:'Savings',exact:true}).click()
  await expect(page.getByRole('heading',{name:'Savings',exact:true})).toBeVisible()
  await expect.poll(()=>page.evaluate(()=>(window as any).__createAborted)).toBe(true)
})

test('browser passkeys: workspace lock uses saved transports and four PIN digits unlock automatically',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'})
  await installVaultRevealFixtures(page)
  await page.addInitScript(()=>{
    localStorage.setItem('financial_os_autolock','true')
    localStorage.setItem('financial_os_last_active',String(Date.now()-600000))
    localStorage.setItem('financial_os_bio_enabled','true')
    localStorage.setItem('financial_os_devices',JSON.stringify([{id:'dGVzdA==',rp_id:'localhost',transports:['internal','hybrid']}]))
    Object.defineProperty(navigator.credentials,'get',{configurable:true,value:async(options:CredentialRequestOptions)=>{
      ;(window as any).__workspacePasskeyTransports=options.publicKey?.allowCredentials?.[0]?.transports
      throw new DOMException('Declined','NotAllowedError')
    }})
  })
  await page.goto('http://localhost:5191/vaults')
  await expect(page.getByRole('heading',{name:'App Locked',exact:true})).toBeVisible()
  await expect.poll(()=>page.evaluate(()=>(window as any).__workspacePasskeyTransports)).toEqual(['internal','hybrid'])
  await page.keyboard.type('29')
  await page.keyboard.press('Backspace')
  await page.keyboard.type('46')
  await expect(page.getByRole('heading',{name:'App Locked',exact:true})).toBeVisible()
  await page.keyboard.type('8')
  await expect(page.getByRole('heading',{name:'App Locked',exact:true})).toHaveCount(0)
  await expect(page.locator('[aria-label="Vault balance hidden"]')).toHaveCount(2)
})

async function installAccountsPolishFixtures(page: Page, theme: 'light' | 'dark') {
  const evidence = await installSyntheticBackend(page, theme)
  const poolId = '10000000-0000-4000-a000-000000000090'
  const account = (suffix: string, name: string, type: string, extra = {}) => ({id:`10000000-0000-4000-a000-0000000000${suffix}`,name,type,owner_id:syntheticUserId,opening_balance:0,opening_date:'2026-01-01',credit_limit:0,...extra})
  const rows = [
    account('99','Synthetic primary bank','bank',{institution:'Atlas Bank'}),
    account('97','Long named family operating account for household expenses','bank'),
    account('96','Travel wallet','wallet',{owner_id:syntheticSearchProfileId,secondary_owner_id:syntheticUserId}),
    account('95','Petty cash','cash'),
    account('98','Family Visa','credit_card',{credit_limit:75000,credit_limit_group_id:poolId,last_four:'4321',card_network:'Visa'}),
    account('94','Family Mastercard','credit_card',{credit_limit:75000,credit_limit_group_id:poolId,last_four:'8765',card_network:'Mastercard'}),
    account('93','Solo credit','credit_card',{credit_limit:100000}),
    account('92','Shopping Pay Later','pay_later',{credit_limit:10000}),
  ]
  const balances=[68750,-1234567890.55,1500,23400,-20000,-10000,-12345678.9,-2500]
  let accountReads=0
  await page.route(`${backendOrigin}/rest/v1/accounts**`,async route=>{
    if(route.request().method()!=='GET') return route.fallback()
    accountReads++; await fulfillJson(route,rows)
  })
  await page.route(`${backendOrigin}/rest/v1/account_balances**`,async route=>{
    if(route.request().method()!=='GET') return route.fallback()
    await fulfillJson(route,rows.map((row,index)=>({id:row.id,balance:balances[index]})))
  })
  await page.route(`${backendOrigin}/rest/v1/shared_credit_limit_groups**`,async route=>{
    if(route.request().method()!=='GET') return route.fallback()
    await fulfillJson(route,[{id:poolId,name:'Family shared credit',credit_limit:75000,owner_id:syntheticUserId}])
  })
  await page.route(`${backendOrigin}/rest/v1/account_members**`,async route=>{
    if(route.request().method()!=='GET') return route.fallback()
    await fulfillJson(route,[{id:'member-fixture',account_id:rows[2].id,profile_id:syntheticUserId,status:'ACCEPTED',invited_by:syntheticSearchProfileId}])
  })
  await page.route(`${backendOrigin}/rest/v1/rpc/profile_labels`,async route=>fulfillJson(route,[{id:syntheticSearchProfileId,full_name:'Family Co-owner',username:'family-owner'}]))
  await page.route(`${backendOrigin}/rest/v1/account_health_settings**`,async route=>{
    if(route.request().method()!=='GET') return route.fallback()
    await fulfillJson(route,[{account_id:syntheticAccountId,minimum_balance:1000,show_notices:true}])
  })
  return {evidence,rows,poolId,getAccountReads:()=>accountReads}
}

for(const theme of ['light','dark'] as const) test(`accounts polish: aligned cards, visible edits, mobile totals and one shared summary in ${theme}`,async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'})
  const {evidence,poolId}=await installAccountsPolishFixtures(page,theme)
  await page.goto('/accounts')
  await expect(page.getByRole('heading',{name:'Family shared credit',exact:true})).toBeVisible()
  const pool=page.locator(`[data-credit-pool="${poolId}"]`)
  await expect(pool.getByText('Combined limit',{exact:true})).toHaveCount(1)
  await expect(pool.getByText('Shared available',{exact:true})).toHaveCount(1)
  await expect(pool.locator('.accounts-shared-available dd .rr-motion-sr-only')).toHaveText(formatINR(45000))
  await expect(pool.locator('.accounts-card')).toHaveCount(2)
  await expect(pool.locator('.accounts-card').getByText('Available credit',{exact:true})).toHaveCount(0)
  for(const size of [{width:1440,height:900},{width:1024,height:768},{width:768,height:1024},{width:390,height:852},{width:320,height:568}]){
    await page.setViewportSize(size)
    const geometry=await page.evaluate(()=>{
      const cards=[...document.querySelectorAll<HTMLElement>('.accounts-card-grid--liquid > .accounts-card')]
      const heading=document.querySelector('.accounts-section-heading')!,title=heading.querySelector('h2')!.getBoundingClientRect(),total=heading.querySelector('.accounts-section-total')!.getBoundingClientRect()
      return {overflow:document.documentElement.scrollWidth-innerWidth,titleBottom:title.bottom,totalTop:total.top,
        cards:cards.map(card=>({top:Math.round(card.getBoundingClientRect().top),amountTop:card.querySelector('.accounts-card-values')!.getBoundingClientRect().top,actionsTop:card.querySelector('.accounts-card-actions')!.getBoundingClientRect().top})),
        numbers:[...document.querySelectorAll<HTMLElement>('.accounts-money,.accounts-pool-metrics dd')].map(el=>({width:el.clientWidth,textWidth:el.querySelector('.rr-motion-number__width')!.getBoundingClientRect().width})),
        edits:[...document.querySelectorAll<HTMLElement>('.accounts-edit')].map(el=>({opacity:getComputedStyle(el).opacity,width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height})),
        toolbar:[...document.querySelector('.accounts-toolbar')!.children].map(el=>el.getBoundingClientRect().top)}
    })
    expect(geometry.overflow).toBeLessThanOrEqual(1)
    expect(Math.max(...geometry.toolbar)-Math.min(...geometry.toolbar)).toBeLessThanOrEqual(1)
    for(const value of geometry.numbers) expect(value.textWidth).toBeLessThanOrEqual(value.width+1)
    for(const edit of geometry.edits){expect(edit.opacity).toBe('1');if(size.width<768){expect(edit.width).toBeGreaterThanOrEqual(44);expect(edit.height).toBeGreaterThanOrEqual(44)}}
    for(const top of new Set(geometry.cards.map(card=>card.top))){const row=geometry.cards.filter(card=>card.top===top);expect(Math.max(...row.map(card=>card.amountTop))-Math.min(...row.map(card=>card.amountTop))).toBeLessThanOrEqual(1);expect(Math.max(...row.map(card=>card.actionsTop))-Math.min(...row.map(card=>card.actionsTop))).toBeLessThanOrEqual(1)}
    if(size.width<768) expect(geometry.totalTop).toBeGreaterThan(geometry.titleBottom)
    await page.screenshot({path:`.qa-checkpoints/accounts-polish-${theme}-${size.width}.png`,fullPage:true})
  }
  expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})

test('accounts polish: immediate local filters preserve full pool totals and restore all sections',async({page})=>{
  const {evidence,poolId,getAccountReads}=await installAccountsPolishFixtures(page,'light')
  await page.goto('/accounts')
  await expect(page.getByRole('heading',{name:'Family shared credit',exact:true})).toBeVisible()
  await expect(page.locator('[data-page-refresh="updating"]')).toHaveCount(0)
  const reads=getAccountReads(),search=page.getByRole('searchbox',{name:'Search accounts'}),filter=page.getByRole('combobox',{name:'Account type filter'})
  await search.fill('4321')
  const pool=page.locator(`[data-credit-pool="${poolId}"]`)
  await expect(page.locator('.accounts-card')).toHaveCount(1)
  await expect(pool.getByRole('heading',{name:'Family Visa',exact:true})).toBeVisible()
  await expect(pool.locator('.accounts-shared-available dd .rr-motion-sr-only')).toHaveText(formatINR(45000))
  await expect(pool.getByText('1 of 2 shown · pool totals include all linked cards',{exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Clear filters',exact:true}).click()
  await filter.selectOption('credit')
  await expect(page.locator('.accounts-card')).toHaveCount(3)
  await filter.selectOption('cash')
  await expect(page.locator('.accounts-card')).toHaveCount(1)
  await expect(page.getByRole('heading',{name:'Petty cash',exact:true})).toBeVisible()
  await filter.selectOption('all');await search.fill('Atlas Bank')
  await expect(page.locator('.accounts-card')).toHaveCount(1)
  await expect(page.getByRole('heading',{name:'Synthetic primary bank',exact:true})).toBeVisible()
  await search.fill('No such account')
  await expect(page.getByRole('heading',{name:'No matching accounts',exact:true})).toBeVisible()
  await page.locator('.accounts-empty').getByRole('button',{name:'Clear filters'}).click()
  await expect(page.locator('.accounts-card')).toHaveCount(8)
  await expect(page.getByRole('heading',{name:'Savings Vaults',exact:true})).toBeVisible()
  const focusedRoute=`/accounts?focus=${syntheticCardAccountId}`
  for(let visit=0;visit<2;visit++){
    await filter.selectOption('cash');await search.fill('No such account')
    await expect(page.getByRole('heading',{name:'No matching accounts',exact:true})).toBeVisible()
    await navigateWithinWorkspace(page,focusedRoute)
    await expect(search).toHaveValue('');await expect(filter).toHaveValue('all')
    await expect(page.locator(`[id="account-${syntheticCardAccountId}"]`)).toBeFocused()
    await expect(page.locator('.accounts-card')).toHaveCount(8)
  }
  expect(getAccountReads()).toBe(reads)
  expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})

test('accounts polish: footer settings and account-specific edit actions remain available',async({page})=>{
  const {evidence,rows}=await installAccountsPolishFixtures(page,'light')
  await page.goto('/accounts')
  const bank=page.locator(`[id="account-${syntheticAccountId}"]`)
  await expect(bank.getByRole('button',{name:'Account settings',exact:true})).toBeVisible()
  await bank.getByRole('button',{name:'Account settings',exact:true}).click()
  await expect(bank.getByLabel('Minimum balance (₹)')).toHaveValue('1000')
  await bank.getByRole('button',{name:'Cancel',exact:true}).click()
  await expect(bank.getByRole('button',{name:'Record deduction / fee',exact:true})).toBeVisible()
  await bank.getByRole('button',{name:'Edit Synthetic primary bank',exact:true}).click()
  const editor=page.getByRole('dialog',{name:'Edit account'})
  await expect(editor.getByLabel('Account name',{exact:true})).toHaveValue('Synthetic primary bank')
  await editor.getByRole('button',{name:'Close',exact:true}).click()
  const joint=page.locator(`[id="account-${rows[2].id}"]`)
  await expect(joint.getByText('Joint · Family Co-owner',{exact:true})).toBeVisible()
  await expect(joint.getByRole('button',{name:/^Edit /})).toHaveCount(0)
  expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})

for (const width of [1440, 390]) test(`page snapshots: repeat visits render during pending reads, refresh, and recover from errors at ${width}`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 })
  const evidence = await installSyntheticBackend(page, 'light')
  let name = 'Synthetic primary bank', fail = false
  let gate: Promise<void> | null = null, release = () => {}
  await page.route(`${backendOrigin}/rest/v1/accounts**`, async route => {
    if (route.request().method() !== 'GET') return route.fallback()
    const pendingGate = gate
    if (pendingGate) await pendingGate
    await fulfillJson(route, fail ? {message:'Synthetic refresh failed'} : [{id:syntheticAccountId,owner_id:syntheticUserId,name,type:'bank',credit_limit:0,opening_balance:20000,opening_date:'2026-01-01'}], fail ? 400 : 200)
  })
  await page.goto('/accounts')
  await expect(page.getByRole('heading', {name,exact:true})).toBeVisible({timeout:15000})
  await navigateWithinWorkspace(page, '/ledger')
  await expect(page.getByText('Synthetic groceries', {exact:true})).toBeVisible()
  gate = new Promise(resolve => { release = resolve })
  await navigateWithinWorkspace(page, '/accounts')
  // The backend is deliberately held: this assertion cannot pass by waiting
  // for a normal response. The completed account snapshot must render first.
  await expect(page.getByRole('heading', {name,exact:true})).toBeVisible({timeout:1500})
  await expect(page.locator('[data-page-refresh="updating"]')).toBeVisible()
  name = 'Refreshed synthetic bank'; gate = null; release()
  await expect(page.getByRole('heading', {name,exact:true})).toBeVisible()
  await navigateWithinWorkspace(page, '/ledger')
  await expect(page.getByText('Synthetic groceries', {exact:true})).toBeVisible()
  fail = true
  await navigateWithinWorkspace(page, '/accounts')
  await expect(page.getByRole('heading', {name,exact:true})).toBeVisible()
  await expect(page.locator('[data-page-refresh="error"]')).toContainText('Showing last loaded data')
  fail = false; name = 'Recovered synthetic bank'
  await page.locator('[data-page-refresh="error"]').getByRole('button', {name:'Retry'}).click()
  await expect(page.getByRole('heading', {name,exact:true})).toBeVisible()
  await expect(page.locator('[data-page-refresh="error"]')).toHaveCount(0)
  expect(evidence.tableMutations).toEqual([])
  expect(evidence.unexpectedRpcs).toEqual([])
  expect(evidence.unexpectedOrigins).toEqual([])
})

test('page snapshots: a successful financial write invalidates other pages before returning', async ({ page }) => {
  const evidence = await installSyntheticBackend(page, 'light')
  let written = false
  await page.route(`${backendOrigin}/rest/v1/transactions**`, async route => {
    if (route.request().method() !== 'GET') return route.fallback()
    await fulfillJson(route, syntheticTransactions.map(row => written && row.id === syntheticTransactions[0].id ? {...row, description:'Updated synthetic ledger entry'} : row))
  })
  await page.route(`${backendOrigin}/rest/v1/rpc/update_account_profile_and_adjustment_with_secondary_owner`, async route => {
    written = true
    await fulfillJson(route, null)
  })
  await page.goto('/ledger')
  await expect(page.getByText('Synthetic groceries', {exact:true})).toBeVisible()
  await navigateWithinWorkspace(page, '/accounts')
  await page.getByRole('button', {name:'Edit Synthetic primary bank',exact:true}).click()
  const modal = page.getByRole('dialog', {name:'Edit account'})
  await expect(modal.getByRole('button', {name:'Save account',exact:true})).toBeEnabled()
  await modal.getByRole('button', {name:'Save account',exact:true}).click()
  await expect(modal).not.toBeVisible()
  expect(written).toBe(true)
  await navigateWithinWorkspace(page, '/ledger')
  await expect(page.getByText('Updated synthetic ledger entry', {exact:true})).toBeVisible()
  await expect(page.getByText('Synthetic groceries', {exact:true})).toHaveCount(0)
  expect(evidence.tableMutations).toEqual([])
  expect(evidence.unexpectedRpcs).toEqual([])
  expect(evidence.unexpectedOrigins).toEqual([])
})

test('page snapshots: parameterized account details retain completed rows without crossing account keys', async ({page}) => {
  const evidence=await installSyntheticBackend(page,'light',false,true)
  let gate:Promise<void>|null=null,release=()=>{}
  await page.route(`${backendOrigin}/rest/v1/accounts**`,async route=>{
    const id=new URL(route.request().url()).searchParams.get('id')?.replace('eq.','')
    if(route.request().method()!=='GET'||!id) return route.fallback()
    if(id===syntheticAccountId&&gate) await gate
    await fulfillJson(route,{id,owner_id:syntheticUserId,name:id===syntheticAccountId?'Synthetic primary bank':'Synthetic Visa card',type:id===syntheticAccountId?'bank':'credit_card',credit_limit:50000,opening_balance:20000,opening_date:'2026-01-01'})
  })
  const bankRoute=`/accounts/${syntheticAccountId}`
  await page.goto(bankRoute)
  await expect(page.getByRole('heading',{name:'Synthetic primary bank',exact:true})).toBeVisible()
  await expect(page.getByText('Synthetic groceries')).toBeVisible()
  await navigateWithinWorkspace(page,'/ledger')
  await expect(page.getByRole('heading',{name:'Transactions',exact:true})).toBeVisible()
  gate=new Promise(resolve=>{release=resolve})
  await navigateWithinWorkspace(page,bankRoute)
  await expect(page.getByRole('heading',{name:'Synthetic primary bank',exact:true})).toBeVisible({timeout:1500})
  await expect(page.locator('[data-page-refresh="updating"]')).toBeVisible()
  await navigateWithinWorkspace(page,`/accounts/${syntheticCardAccountId}`)
  await expect(page.getByRole('heading',{name:'Synthetic Visa card',exact:true})).toBeVisible()
  await expect(page.getByRole('heading',{name:'Synthetic primary bank',exact:true})).toHaveCount(0)
  gate=null;release()
  expect(evidence.tableMutations).toEqual([])
  expect(evidence.unexpectedRpcs).toEqual([])
  expect(evidence.unexpectedOrigins).toEqual([])
})

test('page snapshots: financial routes load and return within one authenticated workspace on desktop and mobile',async({page})=>{
  test.setTimeout(120000)
  const evidence=await installSyntheticBackend(page,'light')
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message))
  const routes=[['/accounts','Accounts'],['/ledger','Transactions'],['/chittis','Chitti / ROSCA'],['/debts','Debts & IOUs'],['/calendar','Calendar & EMIs'],['/contacts','Shadow Contacts'],['/budgets','Budgets'],['/savings-goals','Savings'],['/shopping-lists','Shopping lists'],['/financial-health','Financial wellness'],['/reports','Reports'],['/notifications','Notifications & approvals']]
  await page.goto('/accounts')
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:900})
    for(const [route,title] of routes){
      await navigateWithinWorkspace(page,route)
      await expect(page.getByRole('heading',{name:title,exact:true})).toBeVisible()
      await expect(page.locator('main .page-shell .animate-spin:visible')).toHaveCount(0)
      await expect(page.locator('[data-page-refresh="error"]')).toHaveCount(0)
      if(route==='/accounts') await expect(page.getByRole('heading',{name:'Synthetic primary bank',exact:true})).toBeVisible()
      if(route==='/ledger'||route==='/reports') await expect(page.getByText('Synthetic groceries',{exact:route==='/ledger'})).toBeVisible()
    }
  }
  expect(errors).toEqual([])
  expect(evidence.tableMutations).toEqual([])
  expect(evidence.unexpectedRpcs).toEqual([])
  expect(evidence.unexpectedOrigins).toEqual([])
})

test('protected pages send anonymous visitors to the invitation-only sign-in page', async ({ page }) => {
  await page.goto('/accounts')
  await expect(page).toHaveURL(/\/auth$/)
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
  await expect(page.getByText(/Access is invitation-only/i)).toBeVisible()
})

test('desktop navigation uses the Settings module hub and logo opens the creator profile', async ({ page }) => {
  const backendEvidence = await installSyntheticBackend(page)
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.goto('/')
  await expect(page.locator('.workspace-utility-header')).toHaveCSS('top', '0px')
  expect(await page.locator('.liquid-toggle-filters').evaluate(element => element.getBoundingClientRect().height)).toBe(0)

  const primary = page.getByRole('navigation', { name: 'Primary navigation' })
  for (const label of ['Dashboard', 'Calendar', 'Ledger', 'Chittis', 'Settings']) {
    await expect(primary.getByRole('link', { name: label })).toBeVisible()
  }
  await expect(primary.getByRole('link', { name: 'Reports' })).toBeHidden()
  await expect(primary.getByRole('link', { name: 'Accounts' })).toBeHidden()
  await page.getByRole('button', { name: 'About RR Capital and its creator' }).click()
  const creator = page.getByRole('dialog', { name: 'Ridhwan S.' })
  await expect(creator).toBeVisible()
  await page.evaluate(() => {
    const surface = document.createElement('div')
    surface.id = 'creator-contrast-test-surface'
    Object.assign(surface.style, { position: 'fixed', inset: '0', zIndex: '79', background: 'rgb(24, 28, 34)' })
    document.body.append(surface)
  })
  await page.evaluate(() => window.dispatchEvent(new Event('scroll')))
  await expect(creator).toHaveAttribute('data-contrast', 'dark-ink')
  await expect(creator.locator('.creator-profile-adaptive-copy').first()).toHaveCSS('color', 'rgb(255, 255, 255)')
  await page.locator('#creator-contrast-test-surface').evaluate(element => {
    const surface = element as HTMLElement
    surface.style.transition = 'none'
    surface.style.background = 'rgb(250, 250, 250)'
  })
  await page.evaluate(() => window.dispatchEvent(new Event('scroll')))
  await expect(creator).toHaveAttribute('data-contrast', 'light-ink')
  await page.locator('#creator-contrast-test-surface').evaluate(element => element.remove())
  const creatorBounds = await creator.boundingBox()
  expect(creatorBounds).not.toBeNull()
  expect(creatorBounds!.x).toBeGreaterThanOrEqual(0)
  expect(creatorBounds!.y).toBeGreaterThanOrEqual(0)
  expect(creatorBounds!.x + creatorBounds!.width).toBeLessThanOrEqual(1366)
  expect(creatorBounds!.y + creatorBounds!.height).toBeLessThanOrEqual(768)
  await expect(creator.getByRole('button', { name: 'Close creator profile' })).toBeInViewport()
  await expect(creator.getByRole('img', { name: 'Ridhwan S., creator of RR Capital' })).toHaveJSProperty('complete', true)
  await expect(creator.getByRole('img', { name: 'Ridhwan S., creator of RR Capital' })).not.toHaveJSProperty('naturalWidth', 0)
  await page.screenshot({ path: 'test-results/creator-modal-visual-check.png' })
  await expect(creator).toHaveClass(/glass-card/)
  const glassSurface = await creator.evaluate(element => ({
    backdropFilter: getComputedStyle(element).backdropFilter,
    backgroundColor: getComputedStyle(element).backgroundColor,
    boxShadow: getComputedStyle(element).boxShadow,
    topHighlight: getComputedStyle(element, '::before').backgroundImage,
    edgeHighlight: getComputedStyle(element, '::after').backgroundImage,
    adaptiveColor: getComputedStyle(element.querySelector('.creator-profile-adaptive-copy')!).color,
    adaptiveBlend: getComputedStyle(element.querySelector('.creator-profile-adaptive-copy')!).mixBlendMode,
    pointerHighlight: getComputedStyle(element, '::before').backgroundImage,
  }))
  expect(glassSurface.backdropFilter).toContain('blur(24px)')
  expect(glassSurface.backdropFilter).toContain('saturate(1.9)')
  expect(glassSurface.backgroundColor).toContain('oklab(')
  expect(glassSurface.backgroundColor).toContain(' / ')
  expect(glassSurface.boxShadow).toContain('inset')
  expect(glassSurface.topHighlight).toContain('linear-gradient')
  expect(glassSurface.edgeHighlight).toContain('linear-gradient')
  // The last sampled surface was light, so the copy must be dark.
  expect(glassSurface.adaptiveColor).toBe('rgb(20, 20, 19)')
  expect(glassSurface.adaptiveBlend).toBe('normal')
  expect(glassSurface.pointerHighlight).not.toContain('radial-gradient')
  await creator.hover({ position: { x: 80, y: 80 } })
  const tilt = await creator.evaluate(element => ({
    x: element.style.getPropertyValue('--glass-tilt-x'),
    y: element.style.getPropertyValue('--glass-tilt-y'),
  }))
  expect(tilt.x).not.toBe('0deg')
  expect(tilt.y).not.toBe('0deg')
  await page.mouse.move(0, 0)
  await expect.poll(() => creator.evaluate(element => element.style.getPropertyValue('--glass-tilt-x'))).toBe('0deg')
  await expect(creator.getByRole('button', { name: 'Close creator profile' })).toHaveCount(1)
  await expect(creator.getByRole('button', { name: 'Close profile' })).toHaveCount(0)
  for (const [label, expectedColor] of [['GitHub', 'rgb(240, 246, 252)'], ['Instagram', 'rgb(225, 48, 108)'], ['LinkedIn', 'rgb(10, 102, 194)'], ['Portfolio', 'rgb(182, 93, 63)']]) {
    const link = creator.getByRole('link', { name: new RegExp(label) })
    await expect(link).toBeVisible()
    await expect(link.locator('svg').first()).toHaveCSS('color', expectedColor)
  }
  await creator.getByRole('link', { name: /GitHub/ }).hover()
  await expect(creator.getByRole('link', { name: /GitHub/ })).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await creator.getByRole('button', { name: 'Close creator profile' }).click()

  await primary.getByRole('link', { name: 'Settings' }).click()
  await expect(page).toHaveURL(/\/settings$/)
  await page.getByRole('button', { name: 'Open all pages' }).click()
  const allPages = page.getByRole('dialog', { name: 'All pages' })
  await expect(allPages.getByRole('link', { name: 'Reports', exact: true })).toBeVisible()
  await expect(allPages.getByRole('link', { name: 'Accounts', exact: true })).toBeVisible()
  await allPages.getByRole('button', { name: 'Close all pages' }).click()
  await expect(allPages).toBeHidden()
  await page.goto('/settings?section=appearance')
  await expect(page.getByRole('button', { name: 'Customize navigation shortcuts' })).toContainText('2/3 mobile shortcuts')
  await page.getByRole('button', { name: 'Customize navigation shortcuts' }).click()
  const layoutDialog = page.getByRole('dialog', { name: 'Customize navigation shortcuts' })
  await expect(layoutDialog).toBeVisible()
  const viewportTabs = layoutDialog.getByRole('tablist', { name: 'Navigation shortcut layout' })
  await expect(viewportTabs).toContainText('2 / 3')
  await expect(viewportTabs).toContainText('3 / 10')
  await expect(viewportTabs).toHaveClass(/is-ready/)
  await expect.poll(() => viewportTabs.evaluate(element => Number.parseFloat(getComputedStyle(element).getPropertyValue('--cap-w')))).toBeGreaterThan(0)
  await viewportTabs.getByRole('tab', { name: /Mobile/ }).click()
  await expect(viewportTabs.getByRole('tab', { name: /Mobile/ })).toHaveAttribute('aria-selected', 'true')
  const mobileCapX = await viewportTabs.evaluate(element => Number.parseFloat(getComputedStyle(element).getPropertyValue('--cap-x')))
  await viewportTabs.getByRole('tab', { name: /Desktop/ }).click()
  await expect(viewportTabs.getByRole('tab', { name: /Desktop/ })).toHaveAttribute('aria-selected', 'true')
  await expect.poll(() => viewportTabs.evaluate(element => Number.parseFloat(getComputedStyle(element).getPropertyValue('--cap-x')))).not.toBe(mobileCapX)
  const desktopTab = viewportTabs.getByRole('tab', { name: /Desktop/ })
  await expect(desktopTab.locator('.navbar-viewport-switcher__count .fm-change-text-visible')).toHaveText('3 / 10')
  await page.setViewportSize({ width: 1024, height: 900 })
  await expect(desktopTab.locator('.navbar-viewport-switcher__count .fm-change-text-visible')).toHaveText('3 / 10')
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(desktopTab.locator('.navbar-viewport-switcher__count .fm-change-text-visible')).toHaveText('3 / 10')
  await expect.poll(() => viewportTabs.evaluate(element => Number.parseFloat(getComputedStyle(element).getPropertyValue('--cap-w')))).toBeGreaterThan(0)
  await viewportTabs.getByRole('tab', { name: /Mobile/ }).click()
  await expect(viewportTabs.getByRole('tab', { name: /Mobile/ })).toHaveAttribute('aria-selected', 'true')
  await viewportTabs.getByRole('tab', { name: /Desktop/ }).click()
  await expect(viewportTabs.getByRole('tab', { name: /Desktop/ })).toHaveAttribute('aria-selected', 'true')
  const desktopAddFab = page.locator('button.app-desktop-fab')
  const desktopAddContainer = page.locator('.app-desktop-add')
  await expect(desktopAddContainer).toHaveCSS('position', 'fixed')
  expect(await desktopAddContainer.evaluate(element => element.parentElement === document.body)).toBe(true)
  const fabBounds = await desktopAddFab.boundingBox()
  const viewport = page.viewportSize()
  expect(fabBounds).not.toBeNull()
  expect(viewport).not.toBeNull()
  expect(fabBounds!.y).toBeGreaterThan(viewport!.height - 100)
  expect(fabBounds!.x + fabBounds!.width).toBeGreaterThan(viewport!.width - 100)
  expect(fabBounds!.x + fabBounds!.width).toBeCloseTo(viewport!.width - 32, 0)
  expect(fabBounds!.y + fabBounds!.height).toBeCloseTo(viewport!.height - 32, 0)
  const accountsSwitch = layoutDialog.getByRole('switch', { name: 'Show Accounts in desktop quick access' })
  await accountsSwitch.click()
  await expect(accountsSwitch).toHaveAttribute('aria-checked', 'true')
  for (let i = 0; i < 3; i += 1) await layoutDialog.getByRole('button', { name: 'Move Accounts up' }).click()
  const ledgerSwitch = layoutDialog.getByRole('switch', { name: 'Show Ledger in desktop quick access' })
  await ledgerSwitch.click()
  await expect(ledgerSwitch).toHaveAttribute('aria-checked', 'false')
  await layoutDialog.getByRole('button', { name: 'Close navigation customization' }).click()
  await expect.poll(() => page.evaluate(userId => {
    const layout = JSON.parse(localStorage.getItem(`rr-capital.workspace-layout.v1.${userId}`) || '{}')
    return layout.navbarLayout.desktopSelectedUrls
  }, syntheticUserId)).toEqual(['/accounts', '/calendar', '/chittis'])
  await expect.poll(() => backendEvidence.navbarLayoutUpdates.at(-1)?.desktopSelectedUrls).toEqual(['/accounts', '/calendar', '/chittis'])
  await page.reload()
  await expect(page.getByRole('link', { name: 'Accounts' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Ledger' })).toHaveCount(0)
  await page.goto('/settings?section=appearance')
  await expect(primary.getByRole('link', { name: 'Accounts' })).toBeVisible()
  await expect(primary.getByRole('link', { name: 'Ledger' })).toHaveCount(0)
  // An unpinned page stays reachable from All pages.
  await page.getByRole('button', { name: 'Open all pages' }).click()
  await expect(allPages.getByRole('link', { name: 'Ledger', exact: true })).toBeVisible()
  await allPages.getByRole('link', { name: 'Reports', exact: true }).click()
  await expect(page).toHaveURL(/\/reports$/)
  await expect(allPages).toBeHidden()
  await primary.getByRole('link', { name: 'Dashboard' }).click()
  await expect(primary.getByRole('link', { name: 'Dashboard', exact: true })).toHaveAttribute('aria-current', 'page')
  const addButton = page.locator('button.app-desktop-fab')
  await expect(addButton).toBeVisible()
  await expect(addButton).toHaveClass(/app-desktop-fab/)
  await expect(addButton).toHaveClass(/rounded-full/)
  await addButton.click()
  const addActions = page.getByRole('button', { name: 'Transaction' })
  await expect(addActions).toBeVisible()
  await expect(page.getByRole('button', { name: 'Debt / IOU' })).toBeVisible()
  await expect(page.locator('nav[aria-label="Mobile navigation"]')).toBeHidden()
  await addButton.click()
  const dashboardHeading = page.getByRole('heading', { name: 'Financial overview' })
  await expect(dashboardHeading).toBeVisible()
  for (const label of ['Quick date ranges', 'Account filters', 'Transaction filters']) {
    const switcher = page.locator(`.liquid-switcher[aria-label="${label}"]`)
    const sizing = await switcher.evaluate(element => {
      const track = element.getBoundingClientRect()
      const card = element.closest('section')!.getBoundingClientRect()
      const active = element.querySelector<HTMLElement>('.liquid-switcher__item.is-active')!
      return { trackWidth: track.width, cardWidth: card.width, activeWidth: active.offsetWidth, activeX: active.offsetLeft, capX: Number.parseFloat(getComputedStyle(element).getPropertyValue('--cap-x')), capWidth: Number.parseFloat(getComputedStyle(element).getPropertyValue('--cap-w')) }
    })
    expect(sizing.trackWidth).toBeLessThan(sizing.cardWidth * 0.8)
    expect(Math.abs(sizing.capWidth - sizing.activeWidth)).toBeLessThanOrEqual(1)
    expect(Math.abs(sizing.capX - sizing.activeX)).toBeLessThanOrEqual(1)
  }
  const headingGap = await dashboardHeading.evaluate(element => {
    const main = element.closest('main')
    if (!main) throw new Error('Dashboard heading is outside the app main region')
    return element.getBoundingClientRect().top - main.getBoundingClientRect().top
  })
  expect(headingGap).toBeLessThan(100)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1440)
})

test('Global quick add exposes Split a Bill on desktop and mobile', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const evidence = await installSyntheticBackend(page)
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.goto('/')

  const desktopFab = page.locator('button.app-desktop-fab')
  await expect(desktopFab).toBeVisible()
  await expect(page.getByRole('button', { name: 'Split a bill' })).toHaveCount(0)
  await desktopFab.click()
  await expect(desktopFab).toHaveAttribute('aria-expanded', 'true')
  const splitButton = page.getByRole('button', { name: 'Split a Bill' })
  await expect(splitButton).toBeVisible()
  await splitButton.click()

  const dialog = page.getByRole('dialog', { name: 'Split a Bill' })
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('input[aria-label="Total bill amount"]')).toBeVisible()
  await expect(dialog.locator('input[aria-label="Bill description"]')).toBeVisible()
  await expect(dialog.locator('select[aria-label="Account that paid for the bill"]')).toBeVisible()
  const desktopFit = await dialog.evaluate(element => {
    const box = element.getBoundingClientRect()
    const tabs = element.querySelector('[aria-label="Split calculation mode"]')!
    const tabItems = Array.from(tabs.querySelectorAll<HTMLElement>('[data-glass-key]'))
    return { top: box.top, bottom: box.bottom, height: box.height, viewport: window.innerHeight, widths: tabItems.map(item => item.getBoundingClientRect().width) }
  })
  expect(desktopFit.top).toBeGreaterThanOrEqual(0)
  expect(desktopFit.bottom).toBeLessThanOrEqual(desktopFit.viewport)
  expect(Math.max(...desktopFit.widths) - Math.min(...desktopFit.widths)).toBeLessThanOrEqual(1)
  await expect(dialog.getByRole('button', { name: 'Record Split' })).toBeDisabled()
  await dialog.getByRole('button', { name: 'Close split bill' }).click()

  await page.setViewportSize({ width: 320, height: 568 })
  await page.locator('button.app-mobile-fab').click()
  const mobileQuickAdd = page.getByRole('group', { name: 'Quick add actions' })
  const mobileSplitButton = mobileQuickAdd.getByRole('button', { name: 'Split a Bill' })
  await expect(mobileSplitButton).toBeVisible()
  await mobileSplitButton.click()
  await expect(dialog).toBeVisible()
  const mobileFit = await dialog.evaluate(element => {
    const box = element.getBoundingClientRect()
    return { top: box.top, bottom: box.bottom, width: box.width, viewportWidth: window.innerWidth, viewportHeight: window.innerHeight }
  })
  expect(mobileFit.top).toBeGreaterThanOrEqual(0)
  expect(mobileFit.bottom).toBeLessThanOrEqual(mobileFit.viewportHeight)
  expect(mobileFit.width).toBeLessThanOrEqual(mobileFit.viewportWidth)
  const modeTabs = dialog.getByRole('group', { name: 'Split calculation mode' })
  for (const mode of ['Exact', 'Percent', 'Equal']) {
    await modeTabs.getByRole('button', { name: mode }).click()
    const formFit = await dialog.locator('form').evaluate(form => ({ scrollHeight: form.scrollHeight, clientHeight: form.clientHeight, bottom: form.getBoundingClientRect().bottom }))
    const horizontal = await dialog.locator('form').evaluate(form => ({ scroll: form.scrollWidth, width: form.clientWidth, overflow: getComputedStyle(form).overflowY }))
    expect(horizontal.scroll).toBeLessThanOrEqual(horizontal.width + 1)
    if (formFit.scrollHeight > formFit.clientHeight + 1) expect(horizontal.overflow).toBe('auto')
    expect(formFit.bottom).toBeLessThanOrEqual(mobileFit.viewportHeight)
    await dialog.getByRole('button', { name: 'Record Split' }).scrollIntoViewIfNeeded()
    await expect(dialog.getByRole('button', { name: 'Record Split' })).toBeInViewport()
  }
  expect(evidence.unexpectedOrigins).toEqual([])
  expect(evidence.tableMutations).toEqual([])
  expect(evidence.unexpectedRpcs).toEqual([])
})

for(const width of [1440,390,320]) test(`liquid search live: one letter, persistent rows and readable themed menus ${width}`,async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.setViewportSize({width,height:852})
  const evidence=await installSyntheticBackend(page,'light',false,true)
  let delayed=false
  await page.goto('/')
  await expect(page.getByRole('button',{name:'Open search',exact:true}).first()).toBeVisible()
  await page.keyboard.press('Control+k')
  const dialog=page.getByRole('dialog',{name:'Search RR Capital',exact:true})
  await expect(dialog).toHaveCount(1)
  await expect(dialog.locator('.liquid-search-bar')).toBeVisible()
  const input=dialog.getByRole('combobox')
  await input.fill('s')
  await expect(dialog.getByRole('group',{name:'Accounts',exact:true})).toBeVisible()
  const account=dialog.getByRole('option').filter({hasText:'Synthetic primary bank'}).first()
  await expect(account).toBeVisible()
  delayed=true
  const releases:Array<()=>void>=[]
  await page.unroute(`${backendOrigin}/rest/v1/accounts**`)
  await page.route(`${backendOrigin}/rest/v1/accounts**`,async route=>{
    if(delayed)await new Promise<void>(resolve=>releases.push(resolve))
    return route.fallback()
  })
  await input.fill('sy')
  await expect(dialog.locator('.liquid-suggestions')).toHaveAttribute('data-updating','true')
  await expect.poll(()=>releases.length).toBeGreaterThan(0)
  await expect(account).toBeVisible()
  await expect(dialog).not.toContainText('Searching your connected details')
  delayed=false;releases.forEach(resolve=>resolve())
  await expect(dialog.locator('.liquid-suggestions')).toHaveAttribute('data-updating','false')
  for(const bgColor of ['#151c19','#faf9f5']){
    await page.evaluate(bgColor=>{let bg=document.getElementById('qa-search-bg');if(!bg){bg=document.createElement('div');bg.id='qa-search-bg';document.body.append(bg)}bg.style.cssText=`position:fixed;inset:0;background:${bgColor};z-index:119;pointer-events:auto`},bgColor)
    await page.evaluate(()=>window.dispatchEvent(new Event('resize')))
    const geometry=await dialog.locator('.liquid-suggestions').evaluate(el=>{const r=el.getBoundingClientRect();const text=el.querySelector('strong')!;const probe=document.createElement('span');probe.style.cssText=`color:${text.closest('button[aria-selected="true"]')?'var(--on-brand,#fff)':'var(--ink)'};background-color:var(--surface-strong)`;el.append(probe);const expectedColor=getComputedStyle(probe).color,expectedBg=getComputedStyle(probe).backgroundColor;probe.remove();return{left:r.left,right:r.right,bottom:r.bottom,overflow:el.scrollWidth-el.clientWidth,color:getComputedStyle(text).color,bg:getComputedStyle(el).backgroundColor,expectedColor,expectedBg,scrollbar:getComputedStyle(el).scrollbarWidth}})
    expect(geometry.left).toBeGreaterThanOrEqual(0);expect(geometry.right).toBeLessThanOrEqual(width);expect(geometry.overflow).toBeLessThanOrEqual(1)
    expect(geometry.color).toBe(geometry.expectedColor);expect(geometry.bg).toBe(geometry.expectedBg);expect(geometry.scrollbar).toBe('none');expect(geometry.bottom).toBeLessThanOrEqual(width<768?756:832)
    await page.screenshot({path:`.qa-checkpoints/liquid-search-live-${width}.png`})
  }
  await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0)
  expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})

test('recent searches show three profile-specific queries across unified header and keyboard search', async ({ page }) => {
  await page.emulateMedia({reducedMotion:'reduce'})
  const evidence = await installSyntheticBackend(page, 'light')
  await page.addInitScript(() => {
    localStorage.setItem('rr:recent-searches:another-profile', JSON.stringify(['Other profile private query']))
  })
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.goto('/')
  const openSearch = page.getByRole('button', { name: 'Open search', exact: true })
  const dialog = page.getByRole('dialog', { name: 'Search RR Capital' })
  const input = page.getByRole('combobox', { name: 'Search your connected RR Capital data' })
  const recentLabels = dialog.locator('.liquid-suggestion-copy strong')

  for (const term of ['bank', 'groceries', 'income', 'salary', 'settings', 'appearance']) {
    await openSearch.click()
    await input.fill(term)
    await input.press('Escape')
    await expect(dialog).toHaveCount(0)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await openSearch.click()
  await expect(dialog.getByText('Recent searches', { exact: true })).toBeVisible()
  await expect(recentLabels).toHaveText(['appearance', 'settings', 'salary'])
  await expect(dialog).not.toContainText('Other profile private query')
  await dialog.locator('.liquid-suggestion-item').filter({ hasText: 'settings' }).click()
  await expect(input).toHaveValue('settings')
  await input.fill('SETTINGS')
  await dialog.getByRole('button', { name: 'Clear search', exact: true }).click()
  await expect(recentLabels).toHaveText(['SETTINGS', 'appearance', 'salary'])
  await input.press('Escape')

  await page.reload()
  await openSearch.click()
  await expect(recentLabels).toHaveText(['SETTINGS', 'appearance', 'salary'])
  await input.press('Escape')
  await page.keyboard.press('Control+k')
  const keyboardInput = dialog.getByRole('combobox', { name: 'Search your connected RR Capital data' })
  await expect(dialog.getByRole('option')).toHaveCount(3)
  await page.keyboard.press('ArrowDown')
  await expect(keyboardInput).toHaveAttribute('aria-activedescendant', 'rr-liquid-option-1')
  await page.keyboard.press('Enter')
  await expect(keyboardInput).toHaveValue('appearance')
  await page.keyboard.press('Escape')
  await openSearch.click()
  await expect(recentLabels.first()).toHaveText('appearance')
  await dialog.getByRole('button', { name: 'Clear history', exact: true }).click()
  await expect(dialog.getByText('Recent searches', { exact: true })).toHaveCount(0)
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('rr:recent-searches:another-profile') || '[]'))).toEqual(['Other profile private query'])
  expect(await page.evaluate(ownerId => JSON.parse(localStorage.getItem(`rr:recent-searches:${ownerId}`) || '[]'), syntheticUserId)).toEqual([])
  expect(evidence.tableMutations).toEqual([])
  expect(evidence.unexpectedOrigins).toEqual([])
})

test('global Spotlight searches records, keeps keyboard order aligned, and opens settings shortcuts', async ({ page }) => {
  await page.emulateMedia({reducedMotion:'reduce'})
  const evidence = await installSyntheticBackend(page, 'dark', false, true)
  // Model a connected registered person, rather than using the global directory.
  await page.route(`${backendOrigin}/rest/v1/transactions**`,async route=>{
    if(new URL(route.request().url()).searchParams.get('select')==='tagged_profile_id')return fulfillJson(route,[{tagged_profile_id:syntheticSearchProfileId}])
    return route.fallback()
  })
  await page.route(`${backendOrigin}/rest/v1/rpc/profile_labels`,async route=>fulfillJson(route,[{id:syntheticSearchProfileId,full_name:'Synthetic Customer',username:'synthetic-customer'}]))

  await page.setViewportSize({ width: 1366, height: 768 })
  await page.goto('/')
  const searchButton = page.getByRole('button', { name: 'Open search' })
  await expect(searchButton).toBeVisible()
  await searchButton.click()
  const dialog = page.getByRole('dialog', { name: 'Search RR Capital' })
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await page.keyboard.press('Control+k')

  await expect(dialog).toBeVisible()
  const input = dialog.getByRole('combobox', { name: 'Search your connected RR Capital data' })
  await expect(input).toBeFocused()
  await input.fill('synthetic')
  const options = dialog.getByRole('option')
  await expect(dialog.getByRole('group',{name:'People',exact:true})).toBeVisible()
  await expect(dialog.getByRole('group',{name:'Credit Cards',exact:true})).toBeVisible()
  await expect(dialog.getByRole('group',{name:'Accounts',exact:true})).toBeVisible()
  const card=dialog.getByRole('group',{name:'Credit Cards',exact:true}).getByRole('option').first()
  await expect(card).toContainText('Synthetic Visa card')
  await expect(card).toContainText('4321')
  await expect(input).toHaveAttribute('aria-activedescendant','rr-liquid-option-0')
  await page.keyboard.press('ArrowDown')
  await expect(input).toHaveAttribute('aria-activedescendant', 'rr-liquid-option-1')
  await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('ArrowUp')
  await expect(input).toHaveAttribute('aria-activedescendant', 'rr-liquid-option-0')
  await page.keyboard.press('End')
  await expect(input).toHaveAttribute('aria-activedescendant', `rr-liquid-option-${await options.count()-1}`)
  await page.keyboard.press('Home')
  const target=dialog.getByRole('option').filter({hasText:'Connected profile'}).first()
  await target.click()
  await expect(page).toHaveURL(new RegExp(`/customers/${syntheticSearchProfileId}\\?kind=profile$`))
  await expect(dialog).toHaveCount(0)

  await page.keyboard.press('Control+k')
  const settingsInput = dialog.getByRole('combobox', { name: 'Search your connected RR Capital data' })
  await settingsInput.fill('appearance')
  const appearanceShortcut = dialog.getByRole('option', { name: /Color theme/ })
  await expect(appearanceShortcut).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/settings\?section=appearance$/)
  await expect(page.locator('#settings-appearance')).toHaveClass(/settings-anchor-target-pulse/)
  await expect(page.locator('#settings-appearance')).toBeInViewport()

  await page.keyboard.press('Control+k')
  const closeButton = dialog.getByRole('button', { name: 'Close search' })
  const keyboardInput = dialog.getByRole('combobox')
  await expect(keyboardInput).toBeFocused()
  await keyboardInput.fill('focus-check')
  await page.keyboard.press('Shift+Tab')
  await expect(closeButton).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(dialog).toHaveCount(0)

  await page.keyboard.press('Control+k')
  const updatesInput = dialog.getByRole('combobox', { name: 'Search your connected RR Capital data' })
  await updatesInput.fill('updates')
  await expect(dialog.getByRole('option', { name: /App Version & Updates/ })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/settings\?(?:section|tab)=updates$/)
  await expect(page.locator('#app-updates')).toHaveClass(/settings-anchor-target-pulse/)

  await page.keyboard.press('Control+k')
  const navbarInput = dialog.getByRole('combobox', { name: 'Search your connected RR Capital data' })
  await navbarInput.fill('navbar')
  await expect(dialog.getByRole('option', { name: /Customize navigation shortcuts/ })).toBeVisible()
  await page.keyboard.press('Enter')
  const navbarDialog = page.getByRole('dialog', { name: 'Customize navigation shortcuts' })
  await expect(navbarDialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(navbarDialog).toHaveCount(0)

  expect(evidence.unexpectedOrigins).toEqual([])
  expect(evidence.unexpectedRpcs).toEqual([])
  expect(evidence.tableMutations).toEqual([])
})

test('creator profile remains usable on mobile', async ({ page }) => {
  await installSyntheticBackend(page)
  await page.goto('/')
  const openCreator = page.getByRole('button', { name: 'About RR Capital and its creator' })
  const creator = page.getByRole('dialog', { name: 'Ridhwan S.' })
  const assertPortraitFits = async () => {
    await expect(creator).toBeVisible()
    await expect(creator.getByRole('img', { name: 'Ridhwan S., creator of RR Capital' })).toBeVisible()
    const portraitGeometry = await creator.locator('.creator-profile-photo img').evaluate(image => {
    const bounds = image.getBoundingClientRect()
    const frame = image.parentElement!.getBoundingClientRect()
    const source = image as HTMLImageElement
    const coverScale = Math.max(frame.width / source.naturalWidth, frame.height / source.naturalHeight)
    const renderedWidth = source.naturalWidth * coverScale
    const renderedHeight = source.naturalHeight * coverScale
    const renderedLeft = frame.left + (frame.width - renderedWidth) / 2
    const renderedTop = frame.top + (frame.height - renderedHeight) * 0.28
    return {
      loaded: source.naturalWidth > 0,
      imageHeight: bounds.height,
      face: {
        left: renderedLeft + renderedWidth * 0.36,
        right: renderedLeft + renderedWidth * 0.66,
        top: renderedTop + renderedHeight * 0.31,
        bottom: renderedTop + renderedHeight * 0.52,
      },
      frame: { left: frame.left, right: frame.right, top: frame.top, bottom: frame.bottom },
    }
    })
    expect(portraitGeometry.loaded).toBeTruthy()
    expect(portraitGeometry.imageHeight).toBeGreaterThan(250)
    expect(portraitGeometry.face.left).toBeGreaterThan(portraitGeometry.frame.left)
    expect(portraitGeometry.face.right).toBeLessThan(portraitGeometry.frame.right)
    expect(portraitGeometry.face.top).toBeGreaterThan(portraitGeometry.frame.top)
    expect(portraitGeometry.face.bottom).toBeLessThan(portraitGeometry.frame.bottom)
  }

  for (const viewport of [{ width: 320, height: 568 }, { width: 360, height: 800 }, { width: 375, height: 667 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport)
    await openCreator.click()
    await assertPortraitFits()
    const dialogBounds = await creator.boundingBox()
    expect(dialogBounds).not.toBeNull()
    expect(dialogBounds!.x).toBeGreaterThanOrEqual(0)
    expect(dialogBounds!.y).toBeGreaterThanOrEqual(0)
    expect(dialogBounds!.x + dialogBounds!.width).toBeLessThanOrEqual(viewport.width)
    expect(dialogBounds!.y + dialogBounds!.height).toBeLessThanOrEqual(viewport.height)
    await expect(creator.getByRole('button', { name: 'Close creator profile' })).toBeInViewport()
  await creator.evaluate(element => { element.scrollTop = element.scrollHeight })
  const portraitStaysVisible = await creator.locator('.creator-profile-photo').evaluate(photo => {
    const bounds = photo.getBoundingClientRect()
    return bounds.top >= 0 && bounds.top < window.innerHeight && bounds.bottom <= window.innerHeight
  })
  expect(portraitStaysVisible).toBeTruthy()
    await creator.getByRole('button', { name: 'Close creator profile' }).click()
  }

  await page.setViewportSize({ width: 390, height: 844 })
  await openCreator.click()
  await assertPortraitFits()
  await page.screenshot({ path: 'test-results/creator-modal-mobile-face.png' })
  await page.waitForTimeout(80)
  await page.evaluate(() => {
    const dispatchOrientation = (beta: number, gamma: number) => {
      const event = new Event('deviceorientation')
      Object.defineProperties(event, { beta: { value: beta }, gamma: { value: gamma } })
      window.dispatchEvent(event)
    }
    dispatchOrientation(0, 0) // Calibrate to the phone's current hold angle.
    dispatchOrientation(8, -6)
  })
  await expect.poll(() => creator.evaluate(element => element.style.getPropertyValue('--tilt-x'))).not.toBe('0deg')
  await expect.poll(() => creator.evaluate(element => element.style.getPropertyValue('--glare-x'))).not.toBe('50%')
  await creator.locator('.creator-profile-photo').click()
  const photoViewer = page.getByRole('dialog', { name: 'Creator photo' })
  await expect(photoViewer).toBeVisible()
  await expect(photoViewer.getByRole('img', { name: 'Ridhwan S., creator of RR Capital' })).toBeVisible()
  await photoViewer.getByRole('button', { name: 'Close creator photo' }).click()
  await expect(photoViewer).toHaveCount(0)
  for (const label of ['GitHub', 'Instagram', 'LinkedIn', 'Portfolio']) {
    await expect(creator.getByRole('link', { name: new RegExp(label) })).toBeVisible()
  }
  await expect(creator.getByRole('button', { name: 'Close creator profile' })).toBeVisible()
  await expect(creator.getByRole('button', { name: 'Close profile' })).toHaveCount(0)
})

test('liquid preference switches preserve native switch semantics and keyboard control', async ({ page }) => {
  const evidence = await installSyntheticBackend(page)
  await page.goto('/settings?section=modules')
  const budgets = page.getByRole('switch', { name: 'Budgets' })
  await expect(budgets).toBeVisible()
  await expect(budgets).toHaveClass(/liquid-switch/)
  await expect(budgets).toHaveClass(/liquid-toggle/)
  await expect(budgets).toHaveAttribute('aria-checked', 'true')
  await expect(page.locator('#liquid-goo')).toHaveCount(1)
  await expect(page.locator('#liquid-remove-black')).toHaveCount(1)
  expect(await budgets.evaluate(element => element.getBoundingClientRect().width)).toBe(56)
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await budgets.evaluate(element => element.getBoundingClientRect().width)).toBe(52)
  await page.setViewportSize({ width: 320, height: 568 })
  expect(await budgets.evaluate(element => element.getBoundingClientRect().width)).toBe(48)
  await page.setViewportSize({ width: 1280, height: 900 })
  page.once('dialog', dialog => void dialog.accept())
  await budgets.click()
  await expect(budgets).toHaveAttribute('aria-checked', 'false')
  const guidedTips = page.getByRole('switch', { name: 'Guided page tips' })
  await expect(guidedTips).toHaveClass(/liquid-switch/)
  await guidedTips.focus()
  await guidedTips.press('Space')
  await expect(guidedTips).toHaveAttribute('aria-checked', 'false')
  await guidedTips.evaluate(element => (element as HTMLButtonElement).click())
  await expect(guidedTips).toHaveAttribute('aria-checked', 'true')
  expect(evidence.unexpectedOrigins).toEqual([])
  expect(evidence.tableMutations).toEqual([])
})

test('native range keeps keyboard support and glass styling', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => {
    const label = document.createElement('label')
    label.htmlFor = 'glass-range'
    label.textContent = 'Glass range'
    const input = document.createElement('input')
    input.id = 'glass-range'
    input.className = 'liquid-range'
    input.type = 'range'
    input.min = '0'
    input.max = '100'
    input.value = '40'
    input.style.setProperty('--range-progress', '40%')
    document.body.append(label, input)
  })
  const slider = page.getByRole('slider', { name: 'Glass range' })
  await expect(slider).toHaveValue('40')
  const initialStyle = await slider.evaluate(element => ({
    className: element.className,
    progress: getComputedStyle(element).getPropertyValue('--range-progress').trim(),
    minHeight: getComputedStyle(element).minHeight,
  }))
  expect(initialStyle.className).toContain('liquid-range')
  expect(initialStyle.progress).toBe('40%')
  expect(initialStyle.minHeight).toBe('28px')
  await slider.focus()
  await page.keyboard.press('ArrowRight')
  await expect(slider).toHaveValue('41')
})

test('desktop rail retains every saved shortcut on compact screens', async ({ page }) => {
  const evidence = await installSyntheticBackend(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/settings?section=appearance')
  await page.getByRole('button', { name: 'Customize navigation shortcuts' }).click()
  const dialog = page.getByRole('dialog', { name: 'Customize navigation shortcuts' })
  await dialog.getByRole('switch', { name: 'Show Debts & IOUs in desktop quick access' }).click()
  await expect(dialog.getByRole('switch', { name: 'Show Debts & IOUs in desktop quick access' })).toHaveAttribute('aria-checked', 'true')
  await dialog.getByRole('switch', { name: 'Show Accounts in desktop quick access' }).click()
  await expect(dialog.getByRole('switch', { name: 'Show Accounts in desktop quick access' })).toHaveAttribute('aria-checked', 'true')
  await dialog.getByRole('button', { name: 'Close navigation customization' }).click()
  const primary = page.getByRole('navigation', { name: 'Primary navigation' })
  for (const width of [1440, 900, 768, 1600]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(primary.getByRole('link', { name: 'Accounts', exact: true })).toBeVisible()
    await expect(primary.getByRole('link', { name: 'Debts & IOUs', exact: true })).toBeVisible()
  }
  expect(evidence.navbarLayoutUpdates.at(-1)?.desktopSelectedUrls).toEqual(['/ledger', '/calendar', '/chittis', '/debts', '/accounts'])
})

test('navbar additions, removals, and reorder persist locally and through profile hydration after reload', async ({ page }) => {
  const evidence = await installSyntheticBackend(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/settings?section=appearance')
  await page.getByRole('button', { name: 'Customize navigation shortcuts' }).click()

  const dialog = page.getByRole('dialog', { name: 'Customize navigation shortcuts' })
  const accounts = dialog.getByRole('switch', { name: 'Show Accounts in desktop quick access' })
  await accounts.click()
  await dialog.getByRole('button', { name: 'Move Accounts up' }).click()
  await dialog.getByRole('button', { name: 'Move Accounts up' }).click()
  await dialog.getByRole('button', { name: 'Move Accounts up' }).click()
  await dialog.getByRole('switch', { name: 'Show Calendar in desktop quick access' }).click()

  await expect(accounts).toHaveAttribute('aria-checked', 'true')
  await expect(dialog.getByRole('switch', { name: 'Show Calendar in desktop quick access' })).toHaveAttribute('aria-checked', 'false')
  const savedLayout = await page.evaluate(userId => JSON.parse(localStorage.getItem(`rr-capital.workspace-layout.v1.${userId}`) || '{}'), syntheticUserId)
  expect(savedLayout.navbarLayout.desktopSelectedUrls).toEqual(['/accounts', '/ledger', '/chittis'])
  await expect.poll(() => evidence.navbarLayoutUpdates.at(-1)?.desktopSelectedUrls).toEqual(['/accounts', '/ledger', '/chittis'])

  await dialog.getByRole('button', { name: 'Close navigation customization' }).click()
  const primary = page.getByRole('navigation', { name: 'Primary navigation' })
  await expect(primary.getByRole('link', { name: 'Accounts' })).toBeVisible()
  await page.reload()

  const rehydratedPrimary = page.getByRole('navigation', { name: 'Primary navigation' })
  await expect(rehydratedPrimary.getByRole('link', { name: 'Accounts' })).toBeVisible()
  await expect(rehydratedPrimary.locator('.workspace-nav-quick').getByRole('link', { name: 'Calendar', exact: true })).toHaveCount(0)
  await page.getByRole('button',{name:'Open all pages',exact:true}).click()
  await expect(page.getByRole('dialog',{name:'All pages',exact:true}).getByRole('link',{name:'Calendar',exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Close all pages',exact:true}).click()
  const rehydratedOrder = await rehydratedPrimary.locator('a[aria-current], a').evaluateAll(links => links.map(link => link.getAttribute('aria-label') || link.textContent?.trim()).filter(Boolean))
  expect(rehydratedOrder.indexOf('Accounts')).toBeLessThan(rehydratedOrder.indexOf('Ledger'))
})

test('navbar viewport selector fits the narrow-phone customization modal', async ({ page }) => {
  await installSyntheticBackend(page)
  await page.setViewportSize({ width: 320, height: 720 })
  await page.goto('/settings?section=appearance')
  await page.getByRole('button', { name: 'Customize navigation shortcuts' }).click()

  const dialog = page.getByRole('dialog', { name: 'Customize navigation shortcuts' })
  const tabs = dialog.getByRole('tablist', { name: 'Navigation shortcut layout' })
  await expect(tabs).toBeVisible()
  await expectModalSwitcherEven(tabs)
  const geometry = await tabs.evaluate(element => {
    const bounds = element.getBoundingClientRect()
    const dialogBounds = element.closest('[role="dialog"]')!.getBoundingClientRect()
    return { left: bounds.left, right: bounds.right, dialogLeft: dialogBounds.left, dialogRight: dialogBounds.right }
  })
  expect(geometry.left).toBeGreaterThan(geometry.dialogLeft)
  expect(geometry.right).toBeLessThan(geometry.dialogRight)

  await tabs.getByRole('tab', { name: /Desktop/ }).click()
  await expect(tabs.getByRole('tab', { name: /Desktop/ })).toHaveAttribute('aria-selected', 'true')
  await expect.poll(() => tabs.evaluate(element => Number.parseFloat(getComputedStyle(element).getPropertyValue('--cap-w')))).toBeGreaterThan(0)
})

test('recurring plan tabs and fixed actions fit the iPhone SE viewport with contained content scrolling', async ({ page }) => {
  await installSyntheticBackend(page)
  await page.setViewportSize({ width: 375, height: 667 })
  await page.goto('/calendar')
  await page.getByRole('button', { name: /Add Recurring/ }).click()

  const dialog = page.locator('.financial-modal--recurring')
  await expect(dialog).toBeVisible()
  const modalBackdrop = dialog.locator('xpath=..')
  await expect(dialog.getByRole('button', { name: 'Close recurring plan' })).toBeVisible()
  await expect(modalBackdrop).toHaveCSS('z-index', '200')
  expect(Number(await page.locator('.app-mobile-nav').evaluate(element => getComputedStyle(element).zIndex))).toBeLessThan(Number(await modalBackdrop.evaluate(element => getComputedStyle(element).zIndex)))
  await expectModalSwitcherEven(dialog.getByRole('group', { name: 'Recurring plan type' }))
  for (const tabSelector of ['[data-glass-key="personal"]', '[data-glass-key="lent"]', '[data-glass-key="borrowed"]']) {
    await dialog.locator(tabSelector).click()
    await expect(dialog.getByRole('button', { name: /Save Personal EMI|Send EMI Request/ })).toBeVisible()
    const layout = await dialog.evaluate(element => {
      const card = element.getBoundingClientRect()
      const body = element.querySelector<HTMLElement>('.app-recurring-plan-body')!
      const submit = element.querySelector<HTMLButtonElement>('button[type="submit"]')!.getBoundingClientRect()
      const action = element.querySelector<HTMLElement>('.app-recurring-plan-actions')!.getBoundingClientRect()
      const submitHit = document.elementFromPoint(submit.left + submit.width / 2, submit.top + submit.height / 2)
      const actionStyle = getComputedStyle(element.querySelector<HTMLElement>('.app-recurring-plan-actions')!)
      return { left: card.left, right: card.right, top: card.top, bottom: card.bottom, submitBottom: submit.bottom, actionBottom: action.bottom, actionWidth: action.width, submitWidth: submit.width, actionBackground: actionStyle.backgroundColor, actionBorderTopWidth: actionStyle.borderTopWidth, bodyClientHeight: body.clientHeight, bodyScrollHeight: body.scrollHeight, submitHit: submitHit ? `${submitHit.tagName}.${(submitHit as HTMLElement).className}` : 'none', submitClickable: submitHit === element.querySelector('button[type="submit"]') || element.querySelector('button[type="submit"]')!.contains(submitHit) }
    })
    expect(layout.left).toBeGreaterThanOrEqual(0)
    expect(layout.right).toBeLessThanOrEqual(375)
    expect(layout.top).toBeGreaterThanOrEqual(0)
    expect(layout.bottom).toBeLessThanOrEqual(667)
    expect(layout.submitBottom).toBeLessThanOrEqual(layout.bottom)
    expect(layout.actionBottom).toBeLessThanOrEqual(layout.bottom)
    expect(layout.submitClickable, `submit layout: ${JSON.stringify(layout)}`).toBeTruthy()
    expect(layout.submitWidth).toBeGreaterThan(layout.actionWidth - 40)
    expect(layout.actionBackground).toBe('rgba(0, 0, 0, 0)')
    expect(layout.actionBorderTopWidth).toBe('1px')
    await expect(dialog.locator('.fm-body')).toHaveCSS('overflow-y', 'auto')
  }
  page.once('dialog', alert => alert.accept())
  await dialog.getByRole('button', { name: 'Close recurring plan' }).click()
  await expect(dialog).toBeHidden()
})

test('mobile navigation keeps three custom slots and exposes Settings plus notifications in the header', async ({ page }) => {
  const backendEvidence = await installSyntheticBackend(page, 'light')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')

  const dashboardHeading = page.getByRole('heading', { name: 'Financial overview' })
  await expect(dashboardHeading).toBeVisible()
  // The dashboard selection bar sits first; the page header follows it without a wasted gap.
  const mobileHeaderGap = await page.locator('.app-page-header').evaluate(element => element.getBoundingClientRect().top - document.querySelector('.dashboard-selection-nav')!.getBoundingClientRect().bottom)
  expect(mobileHeaderGap).toBeGreaterThanOrEqual(0)
  expect(mobileHeaderGap).toBeLessThan(20)
  const mobileContextTop = await page.locator('.app-mobile-context').evaluate(element => element.getBoundingClientRect().top)
  const mobileContextHeight = await page.locator('.app-mobile-context').evaluate(element => element.getBoundingClientRect().height)
  const mobileMainOffset = await page.locator('main.app-main').evaluate(element => element.getBoundingClientRect().top + Number.parseFloat(getComputedStyle(element).paddingTop))
  expect(mobileContextTop).toBe(0)
  expect(mobileMainOffset).toBe(mobileContextHeight)
  expect(await page.locator('.liquid-toggle-filters').evaluate(element => element.getBoundingClientRect().height)).toBe(0)

  const mobile = page.getByRole('navigation', { name: 'Mobile navigation' })
  // The dock ink must suit the cards behind it as soon as they load, before any scroll.
  await expect.poll(async () => {
    const ink = await mobile.getByRole('link', { name: 'Ledger' }).evaluate(element => getComputedStyle(element).color)
    return contrastRatio(ink, await renderedColor(mobile, 0.385, 0.5))
  }).toBeGreaterThanOrEqual(4.5)
  await expect(page.locator('.app-mobile-context').getByRole('link', { name: 'Notifications and approvals' })).toBeVisible()
  await expect(page.locator('.app-mobile-context').getByRole('link', { name: 'Settings' })).toBeVisible()
  await expect(mobile.getByRole('link', { name: 'Settings' })).toHaveCount(0)
  const dockBounds = await mobile.boundingBox()
  expect(dockBounds).not.toBeNull()
  expect(dockBounds!.x + dockBounds!.width / 2).toBeCloseTo(195, 0)
  expect(844 - (dockBounds!.y + dockBounds!.height)).toBeCloseTo(16, 0)
  const dockPosition = await mobile.evaluate(element => getComputedStyle(element).position)
  expect(dockPosition).toBe('fixed')
  const mainPadding = await page.locator('main.app-main').evaluate(element => Number.parseFloat(getComputedStyle(element).paddingBottom))
  expect(mainPadding).toBeGreaterThanOrEqual(96)
  await expect(mobile.getByRole('link', { name: 'Dashboard' })).toBeVisible()
  await expect(mobile.getByRole('link', { name: 'Ledger' })).toBeVisible()
  await expect(mobile.getByRole('button', { name: 'Add transaction or debt' })).toBeVisible()
  await page.locator('.app-mobile-context').getByRole('link', { name: 'Notifications and approvals' }).click()
  await expect(page).toHaveURL(/\/notifications$/)
  await expect(page.getByRole('heading', { name: 'Notifications & approvals' })).toBeVisible()
  await expect(page.getByRole('tab', { name: /Approvals/ })).toBeVisible()
  await page.getByRole('tab', { name: /Alerts/ }).click()
  await expect(page.getByText('No actionable alerts')).toBeVisible()
  await page.goto('/')
  await page.setViewportSize({ width: 375, height: 667 })
  const assertModalFitsPhone = async (dialog: import('@playwright/test').Locator, submitName: RegExp) => {
    const geometry = await dialog.evaluate(element => {
      const card = element.getBoundingClientRect()
      const submit = element.querySelector<HTMLButtonElement>('button[type="submit"]')?.getBoundingClientRect()
      return { left: card.left, right: card.right, top: card.top, bottom: card.bottom, submitBottom: submit?.bottom ?? Number.POSITIVE_INFINITY }
    })
    expect(geometry.left).toBeGreaterThanOrEqual(0)
    expect(geometry.right).toBeLessThanOrEqual(375)
    expect(geometry.top).toBeGreaterThanOrEqual(0)
    expect(geometry.bottom).toBeLessThanOrEqual(667)
    expect(geometry.submitBottom).toBeLessThanOrEqual(geometry.bottom)
    await expect(dialog.getByRole('button', { name: submitName })).toBeVisible()
  }
  const assertModalCloseAboveTabs = async (dialog: import('@playwright/test').Locator, closeName: string, tabsName: string) => {
    const close = await dialog.getByRole('button', { name: closeName }).boundingBox()
    const tabs = await dialog.getByRole('group', { name: tabsName }).boundingBox()
    expect(close).not.toBeNull()
    expect(tabs).not.toBeNull()
    expect(close!.y + close!.height).toBeLessThanOrEqual(tabs!.y)
  }
  const addButton = mobile.locator('button.app-mobile-fab')
  await expect(addButton).toHaveClass(/rounded-full/)
  await expect(addButton).toHaveClass(/h-12/)
  await addButton.click()
  const quickAdd = page.getByRole('group', { name: 'Quick add actions' })
  await expect(quickAdd.getByRole('button', { name: 'Transaction' })).toBeVisible()
  await expect(quickAdd.getByRole('button', { name: 'Add Debt / IOU' })).toBeVisible()
  await expect(addButton).toHaveAttribute('aria-label', 'Close add menu')
  await addButton.click()
  await expect(quickAdd.getByRole('button', { name: 'Transaction' })).toBeHidden()
  await addButton.click()
  await expect(quickAdd.getByRole('button', { name: 'Transaction' })).toBeVisible()
  await quickAdd.getByRole('button', { name: 'Transaction' }).click()
  await expect(page.getByRole('heading', { name: 'New Transaction' })).toBeVisible()
  const transactionDialog = page.locator('.financial-modal--transaction')
  await expectModalSwitcherEven(transactionDialog.getByRole('group', { name: 'Transaction type' }))
  await assertModalCloseAboveTabs(transactionDialog, 'Close transaction', 'Transaction type')
  await assertModalFitsPhone(transactionDialog, /Log Transaction/)
  await transactionDialog.getByRole('button', { name: /transfer/i }).click()
  await assertModalFitsPhone(transactionDialog, /Log Transaction/)
  const transactionPlaceholderColors = await page.locator('.financial-modal input[placeholder]').evaluateAll(elements => elements.map(element => getComputedStyle(element, '::placeholder').color))
  expect(transactionPlaceholderColors.length).toBeGreaterThan(0)
  expect(transactionPlaceholderColors.every(color => color === 'rgb(89, 87, 79)')).toBe(true)
  await page.getByRole('button', { name: 'Close transaction' }).click()
  await expect(page.getByRole('heading', { name: 'New Transaction' })).toBeHidden()
  await addButton.click()
  await quickAdd.getByRole('button', { name: 'Add Debt / IOU' }).click()
  await expect(page.getByRole('heading', { name: 'Track P2P Debt' })).toBeVisible()
  const debtDialog = page.locator('.financial-modal--debt')
  await assertModalFitsPhone(debtDialog, /Log Handshake Transfer/)
  await expectModalSwitcherEven(debtDialog.getByRole('group', { name: 'Debt direction' }))
  await assertModalCloseAboveTabs(debtDialog, 'Close debt form', 'Debt direction')
  const debtPlaceholderColors = await page.locator('.financial-modal input[placeholder]').evaluateAll(elements => elements.map(element => getComputedStyle(element, '::placeholder').color))
  expect(debtPlaceholderColors.length).toBeGreaterThan(0)
  expect(debtPlaceholderColors.every(color => color === 'rgb(89, 87, 79)')).toBe(true)
  await page.getByRole('button', { name: 'Close debt form' }).click()
  await expect(page.getByRole('heading', { name: 'Track P2P Debt' })).toBeHidden()
  await addButton.click()
  await mobile.locator('button[aria-expanded="true"]').click()
  for (const viewport of [{ width: 320, height: 568 }, { width: 360, height: 640 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport)
    await addButton.click()
    const addActions = [page.getByRole('button', { name: 'Transaction' }), page.getByRole('button', { name: 'Add Debt / IOU' })]
    for (const action of addActions) {
      const bounds = await action.boundingBox()
      expect(bounds).not.toBeNull()
      expect(bounds!.x).toBeGreaterThanOrEqual(0)
      expect(bounds!.y).toBeGreaterThanOrEqual(0)
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width)
      expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(viewport.height)
    }
    const fabBounds = await addButton.boundingBox()
    expect(fabBounds).not.toBeNull()
    expect(fabBounds!.x + fabBounds!.width / 2).toBeCloseTo(viewport.width / 2, 0)
    const firstActionBounds = await addActions[0].boundingBox()
    const secondActionBounds = await addActions[1].boundingBox()
    expect(firstActionBounds).not.toBeNull()
    expect(secondActionBounds).not.toBeNull()
    expect(firstActionBounds!.y + firstActionBounds!.height).toBeLessThanOrEqual(secondActionBounds!.y)
    expect(secondActionBounds!.y + secondActionBounds!.height).toBeLessThanOrEqual(fabBounds!.y)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width)
    await mobile.locator('button[aria-expanded="true"]').click()
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await addButton.click()
  await expect(page.getByRole('button', { name: 'Transaction' })).toBeVisible()
  const lightContrast = await page.evaluate(() => {
    const actionGroup = document.querySelector<HTMLElement>('[role="group"][aria-label="Quick add actions"]')
    const transaction = actionGroup?.querySelector<HTMLButtonElement>('button:first-child')
    const debt = actionGroup?.querySelector<HTMLButtonElement>('button:last-child')
    const fab = document.querySelector<HTMLButtonElement>('button.app-mobile-fab')
    if (!transaction || !debt || !fab) throw new Error('The floating Add controls are not rendered')
    const readPair = (foreground: HTMLElement, background: HTMLElement) => ({
      foreground: getComputedStyle(foreground).color,
      background: getComputedStyle(background).backgroundColor,
    })
    return {
      labels: [readPair(transaction, transaction), readPair(debt, debt)],
      icons: [transaction.lastElementChild, debt.lastElementChild].map(icon => {
        if (!(icon instanceof HTMLElement)) throw new Error('An Add action icon is missing')
        return readPair(icon, icon)
      }),
      fab: readPair(fab, fab),
    }
  })
  for (const pair of lightContrast.labels) expect(contrastRatio(pair.foreground, pair.background), JSON.stringify(pair)).toBeGreaterThanOrEqual(4.5)
  // Average the glass on the four sides of the icon; its highlight makes one side brighter than the others.
  const besideIcon = await Promise.all([[0.5, 0.36], [0.64, 0.5], [0.5, 0.64], [0.36, 0.5]].map(([x, y]) => renderedColor(addButton, x, y)))
  const glass = [0, 1, 2].map(channel => Math.round(besideIcon.reduce((sum, color) => sum + Number(color.match(/\d+/g)![channel]), 0) / besideIcon.length))
  const fabContrast = { foreground: lightContrast.fab.foreground, background: `rgb(${glass.join(', ')})` }
  for (const pair of [...lightContrast.icons, fabContrast]) expect(contrastRatio(pair.foreground, pair.background), JSON.stringify(pair)).toBeGreaterThanOrEqual(3)
  await page.locator('.app-mobile-context').getByRole('link', { name: 'Settings' }).click()
  await expect(page).toHaveURL(/\/settings$/)
  await page.goto('/settings?section=appearance')
  await page.getByRole('button', { name: 'Customize navigation shortcuts' }).click()
  const mobileLayoutDialog = page.getByRole('dialog', { name: 'Customize navigation shortcuts' })
  await expect(mobileLayoutDialog.getByText(/Current viewport.*Mobile/)).toBeVisible()
  await expect(mobileLayoutDialog.getByRole('switch', { name: 'Show Accounts in mobile dock' })).toBeEnabled()
  await mobileLayoutDialog.getByRole('switch', { name: 'Show Accounts in mobile dock' }).click()
  await expect(mobileLayoutDialog.getByRole('switch', { name: 'Show Debts & IOUs in mobile dock' })).toBeDisabled()
  await mobileLayoutDialog.getByRole('button', { name: 'Move Chittis up' }).click()
  await mobileLayoutDialog.getByRole('button', { name: 'Close navigation customization' }).click()
  await expect.poll(() => page.evaluate(userId => {
    const layout = JSON.parse(localStorage.getItem(`rr-capital.workspace-layout.v1.${userId}`) || '{}')
    return layout.navbarLayout
  }, syntheticUserId)).toMatchObject({ mobileSelectedUrls: ['/chittis', '/ledger', '/accounts'], desktopSelectedUrls: ['/ledger', '/calendar', '/chittis'] })
  await expect.poll(() => backendEvidence.navbarLayoutUpdates.at(-1)?.mobileSelectedUrls).toEqual(['/chittis', '/ledger', '/accounts'])
  await page.reload()
  await expect(page.locator('nav[aria-label="Mobile navigation"]')).toBeVisible()
  await expect(page.locator('nav[aria-label="Mobile navigation"]').getByRole('link', { name: 'Accounts' })).toBeVisible()
  await expect(mobile.getByRole('link', { name: 'Dashboard' })).toBeVisible()
  await expect(mobile.getByRole('link', { name: 'Chittis' })).toBeVisible()
  await expect(mobile.getByRole('link', { name: 'Ledger' })).toBeVisible()
  await expect(mobile.getByRole('link', { name: 'Accounts' })).toBeVisible()
  await expect(page.locator('.app-mobile-context').getByRole('link', { name: 'Settings' })).toBeVisible()
  await expect(page.locator('.app-mobile-context').getByRole('link', { name: 'Settings' })).toHaveClass(/is-active/)
  await page.getByRole('button', { name: 'Open more pages' }).click()
  await page.getByRole('dialog', { name: 'More pages' }).getByRole('link', { name: 'Reports', exact: true }).click()
  await expect(page).toHaveURL(/\/reports$/)
  await page.goto('/')
  await expect(page.locator('.app-mobile-context')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('creator profile calibrates phone tilt and removes sensor state when closed', async ({ page }) => {
  await installSyntheticBackend(page)
  await page.setViewportSize({ width: 375, height: 667 })
  await page.addInitScript(() => {
    class TestDeviceOrientationEvent extends Event {
      readonly beta: number | null
      readonly gamma: number | null
      constructor(type: string, init: DeviceOrientationEventInit = {}) {
        super(type)
        this.beta = init.beta ?? null
        this.gamma = init.gamma ?? null
      }
    }
    Object.defineProperty(window, 'DeviceOrientationEvent', { configurable: true, value: TestDeviceOrientationEvent })
    const originalAdd = window.addEventListener.bind(window) as (type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => void
    const originalRemove = window.removeEventListener.bind(window) as (type: string, listener: EventListenerOrEventListenerObject, options?: boolean | EventListenerOptions) => void
    const orientationListeners = new Set<EventListenerOrEventListenerObject>()
    window.addEventListener = ((type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
      if (type === 'deviceorientation') orientationListeners.add(listener)
      return originalAdd(type, listener, options)
    }) as Window['addEventListener']
    window.removeEventListener = ((type: string, listener: EventListenerOrEventListenerObject, options?: boolean | EventListenerOptions) => {
      if (type === 'deviceorientation') orientationListeners.delete(listener)
      return originalRemove(type, listener, options)
    }) as Window['removeEventListener']
    Object.defineProperty(window, '__orientationListenerCount', { get: () => orientationListeners.size })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'About RR Capital and its creator' }).click()
  const dialog = page.getByRole('dialog', { name: 'Ridhwan S.' })
  await expect(dialog).toBeVisible()
  const dialogHandle = await dialog.elementHandle()
  // The logo click starts the permission promise; wait for its state update to attach the sensor listener.
  await expect.poll(() => page.evaluate(() => (window as unknown as { __orientationListenerCount: number }).__orientationListenerCount)).toBe(1)

  await page.evaluate(() => {
    window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { beta: 12, gamma: 18 }))
    window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { beta: 18, gamma: 26 }))
  })
  await expect.poll(() => dialog.evaluate(element => element.style.getPropertyValue('--tilt-x'))).toBe('-2.7deg')
  await expect.poll(() => dialog.evaluate(element => element.style.getPropertyValue('--tilt-y'))).toBe('3.6deg')

  const bounds = await dialog.boundingBox()
  expect(bounds).not.toBeNull()
  expect(bounds!.x).toBeGreaterThanOrEqual(0)
  expect(bounds!.y).toBeGreaterThanOrEqual(0)
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(375)
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(667)
  await dialog.getByRole('button', { name: 'Close creator profile' }).click()
  await expect(dialog).toBeHidden()
  expect(await dialogHandle!.evaluate(element => [element.style.getPropertyValue('--tilt-x'), element.style.getPropertyValue('--tilt-y')])).toEqual(['0deg', '0deg'])
  await expect.poll(() => page.evaluate(() => (window as unknown as { __orientationListenerCount: number }).__orientationListenerCount)).toBe(0)
  await page.evaluate(() => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { beta: 80, gamma: 80 })))
  expect(await dialogHandle!.evaluate(element => [element.style.getPropertyValue('--tilt-x'), element.style.getPropertyValue('--tilt-y')])).toEqual(['0deg', '0deg'])
})

test('disabled optional routes return to dashboard and unknown routes show a notice', async ({ page }) => {
  await installSyntheticBackend(page)
  await page.route('**/rest/v1/user_feature_flags**', route => fulfillJson(route, []))
  await page.goto('/calculators')
  await expect(page).toHaveURL(/\/$/)

  await page.goto('/not-a-real-page')
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('status').filter({ hasText: 'That page does not exist' })).toBeVisible()
})

test('settings presents release information and manual update check', async ({ page }) => {
  await installSyntheticBackend(page)
  await page.goto('/settings?section=updates')
  await expect(page.getByRole('heading', { name: 'App Version & Updates' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Check for Updates' })).toBeVisible()
  await expect(page.getByText(new RegExp(`Latest release .*${currentRelease.version.replaceAll('.', '\\.')}`))).toBeVisible()
  await expect(page.getByRole('button', { name: 'View detailed summary' })).toBeVisible()
})

test('route changes reset scroll and both settings update aliases focus the update card', async ({ page }) => {
  await installSyntheticBackend(page)

  for (const alias of ['section', 'tab']) {
    await page.goto(`/settings?${alias}=updates`)
    const updateCard = page.locator('#app-updates')
    await expect(updateCard).toHaveClass(/settings-updates-target-pulse/)
    await expect(updateCard).toBeInViewport()
    await expect.poll(() => updateCard.evaluate(element => element.getBoundingClientRect().top)).toBeGreaterThanOrEqual(64)
  }

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  await page.getByRole('link', { name: 'Dashboard' }).first().click()
  await expect(page).toHaveURL(/\/$/)
  await expect.poll(() => page.evaluate(() => Math.max(
    window.scrollY,
    document.body.scrollTop,
    document.documentElement.scrollTop,
  ))).toBe(0)
})

test('Telegram linking configures the synthetic webhook and confirms a consumed challenge', async ({ page }) => {
  const evidence = await installSyntheticBackend(page)
  const token = 'ab'.repeat(24)
  const configurationRequests: Array<{ body: unknown; authorization: string }> = []
  const challengeRequests: Array<{ body: unknown; authorization: string }> = []
  const profileSelections: string[] = []
  let telegramLinked = false

  await page.route(`${backendOrigin}/functions/v1/telegram-webhook`, async route => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return fulfillJson(route, {}, 204)
    configurationRequests.push({
      body: request.postDataJSON(),
      authorization: request.headers().authorization ?? '',
    })
    await fulfillJson(route, { configured: true, webhookReady: true, pendingUpdates: 0, hasDeliveryError: false })
  })

  await page.route(`${backendOrigin}/rest/v1/rpc/issue_telegram_link_token`, async route => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return fulfillJson(route, {}, 204)
    challengeRequests.push({
      body: request.postDataJSON(),
      authorization: request.headers().authorization ?? '',
    })
    await fulfillJson(route, token)
  })

  await page.route(`${backendOrigin}/rest/v1/rpc/get_telegram_link_status`, async route => {
    if (route.request().method() === 'OPTIONS') return fulfillJson(route, {}, 204)
    await fulfillJson(route, telegramLinked)
  })
  await page.route(`${backendOrigin}/rest/v1/profiles**`, async route => {
    profileSelections.push(new URL(route.request().url()).searchParams.get('select') ?? '')
    await route.fallback()
  })

  await page.goto('/settings?section=integrations')
  await page.getByRole('button', { name: 'Link Telegram' }).click()
  await expect(page.getByText('The bot webhook is verified.')).toBeVisible()
  await expect(page.locator('code')).toContainText(`/start ${token}`)
  const botLink = page.getByRole('link', { name: 'Open @ridhwans_fin_bot' })
  await expect(botLink).toHaveAttribute('href', `https://t.me/ridhwans_fin_bot?start=${token}`)
  await expect(botLink).toHaveAttribute('target', '_blank')
  expect(configurationRequests).toEqual([{
    body: { action: 'configure' },
    authorization: expect.stringMatching(/^Bearer e30\./),
  }])
  expect(challengeRequests).toEqual([{
    body: {},
    authorization: expect.stringMatching(/^Bearer e30\./),
  }])
  expect(profileSelections.length).toBeGreaterThan(0)
  expect(profileSelections.every(selection => !selection.includes('telegram_chat_id'))).toBe(true)

  // Model the webhook consuming the challenge, then let the settings page's
  // visibility check confirm the linked chat without sending an external message.
  telegramLinked = true
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.getByText('Telegram chat linked. Use the bot to verify or change it.')).toBeVisible()
  await expect(page.getByText('987654321')).toHaveCount(0)
  await expect(page.locator('code')).toHaveCount(0)
  expect(evidence.unexpectedOrigins).toEqual([])
  expect(evidence.tableMutations).toEqual([])
  expect(evidence.unexpectedRpcs).toEqual([])
})

test('Settings still loads profile preferences while the Telegram status migration is pending', async ({ page }) => {
  const evidence = await installSyntheticBackend(page)

  await page.route(`${backendOrigin}/rest/v1/rpc/get_telegram_link_status`, async route => {
    if (route.request().method() === 'OPTIONS') return fulfillJson(route, {}, 204)
    await fulfillJson(route, {
      code: 'PGRST202',
      message: 'Could not find the function public.get_telegram_link_status.',
    }, 404)
  })

  await page.goto('/settings?section=integrations')
  await expect(page.getByRole('heading', { name: /^AI assistants/ })).toBeVisible()
  await expect(page.getByText('Telegram link status is unavailable until the security update is applied.')).toBeVisible()
  await expect(page.getByText('Connect your private Telegram chat for alerts.')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Link Telegram' })).toBeVisible()
  expect(evidence.unexpectedRpcs).toEqual([])
  expect(evidence.unexpectedOrigins).toEqual([])
})

test('biometric lock requires a fallback PIN and keeps it until biometrics are saved off', async ({ page }) => {
  const evidence=await installSyntheticBackend(page)
  let enabled=false
  const updates:boolean[]=[]
  const messages:string[]=[]
  page.on('dialog',async dialog=>{messages.push(dialog.message());await dialog.accept()})
  await page.route(`${backendOrigin}/rest/v1/profiles**`,async route=>{
    if(route.request().method()==='PATCH'){
      const value=route.request().postDataJSON().is_biometric_enabled
      if(typeof value!=='boolean')return route.fallback()
      enabled=value
      updates.push(enabled)
      return fulfillJson(route,{...syntheticProfile,is_biometric_enabled:enabled})
    }
    if(route.request().method()==='GET')return fulfillJson(route,{...syntheticProfile,is_biometric_enabled:enabled})
    return route.fallback()
  })
  await page.goto('/settings?section=security')
  const biometricSwitch=page.getByRole('switch',{name:'Biometric / FaceID Lock'})
  const autoLock=page.getByRole('switch',{name:'Auto-Lock Interface'})
  const pin=page.getByLabel('4-Digit App PIN',{exact:true})
  await expect(autoLock).not.toBeChecked()
  await expect(pin).toBeVisible()
  await biometricSwitch.click()
  await expect(biometricSwitch).not.toBeChecked()
  await expect.poll(()=>messages.at(-1)).toContain('Set an app PIN before enabling biometrics')
  await expect(pin).toBeFocused()
  await expect(biometricSwitch).toHaveAttribute('aria-pressed','false')
  await expect.poll(()=>biometricSwitch.evaluate(el=>el.style.getPropertyValue('--complete'))).toBe('0')
  await pin.fill('2468')
  await expect(page.getByText('A PIN is set. Enter four digits to replace it.')).toBeVisible()
  await biometricSwitch.click()
  await expect(biometricSwitch).toBeChecked()
  await expect(page.getByText('Registered Devices',{exact:true})).toBeVisible()
  await expect(page.getByRole('button',{name:'Add Device'})).toBeVisible()
  await page.getByRole('button',{name:'Remove app PIN',exact:true}).click()
  await expect.poll(()=>messages.at(-1)).toContain('Turn off Biometric / FaceID Lock')
  const save=()=>page.getByRole('region',{name:'Unsaved changes'}).getByRole('button',{name:'Save All Changes'}).click()
  await save()
  await expect(page.getByRole('region',{name:'Unsaved changes'})).toHaveCount(0)
  await biometricSwitch.click()
  await expect(biometricSwitch).not.toBeChecked()
  await page.getByRole('button',{name:'Remove app PIN',exact:true}).click()
  await expect.poll(()=>messages.at(-1)).toContain('save that change')
  await expect(page.getByRole('button',{name:'Remove app PIN',exact:true})).toBeVisible()
  await save()
  await expect(page.getByRole('region',{name:'Unsaved changes'})).toHaveCount(0)
  await page.getByRole('button',{name:'Remove app PIN',exact:true}).click()
  await expect(page.getByRole('button',{name:'Remove app PIN',exact:true})).toHaveCount(0)
  expect(updates).toEqual([true,false])
  expect(evidence.tableMutations).toEqual([])
  expect(evidence.unexpectedRpcs).toEqual([])
})

test('Settings theme changes keep the floating unsaved dialog fixed without changing scroll position', async ({ page }) => {
  await installSyntheticBackend(page, 'dark')
  await page.goto('/settings?section=appearance')
  const appearance = page.getByRole('heading', { name: 'Appearance' })
  await expect(appearance).toBeVisible()
  await appearance.scrollIntoViewIfNeeded()
  await page.waitForTimeout(100)

  // Let the reveal finish before the next pointer action: automated hit-test
  // retries during a document snapshot can scroll an already visible control.
  const scrollBefore = await page.evaluate(() => window.scrollY)
  const light = page.getByRole('radio', { name: 'Light' })
  const dark = page.getByRole('radio', { name: 'Dark' })

  await light.click()
  await expect(page.locator('html')).not.toHaveClass(/rr-theme-revealing/)
  await expect(page.getByText('You have unsaved changes')).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrollBefore)
  const dirtyPill = page.getByRole('region', { name: 'Unsaved changes' })
  await expect(dirtyPill).toHaveCSS('position', 'fixed')
  await expect.poll(() => dirtyPill.locator('.liquid-unsaved-dialog__actions').evaluate((element) => {
    const actions = element as HTMLElement
    return actions.classList.contains('is-ready') && Number.parseFloat(actions.style.getPropertyValue('--cap-w')) > 0
  })).toBe(true)
  const initialCap = await dirtyPill.locator('.liquid-unsaved-dialog__actions').evaluate((element) => {
    const actions = element as HTMLElement
    const save = actions.querySelector<HTMLButtonElement>('.liquid-unsaved-dialog__btn--save')
    if (!save) throw new Error('Save action is missing from the unsaved dialog')
    return {
      capX: Number.parseFloat(actions.style.getPropertyValue('--cap-x')),
      capW: Number.parseFloat(actions.style.getPropertyValue('--cap-w')),
      expectedX: save.offsetLeft,
      expectedW: save.offsetWidth,
      textFits: save.scrollWidth <= save.clientWidth,
      ready: actions.classList.contains('is-ready'),
      positioned: actions.dataset.capPositioned === 'true',
    }
  })
  expect(initialCap.ready).toBe(true)
  expect(initialCap.positioned).toBe(true)
  expect(initialCap.textFits).toBe(true)
  expect(initialCap.capW).toBeGreaterThan(0)
  expect(Math.abs(initialCap.capX - initialCap.expectedX)).toBeLessThanOrEqual(1)
  expect(Math.abs(initialCap.capW - initialCap.expectedW)).toBeLessThanOrEqual(1)
  const initialCapX = String(initialCap.capX)
  await dirtyPill.getByRole('button', { name: 'Discard' }).hover()
  await expect.poll(() => dirtyPill.locator('.liquid-unsaved-dialog__actions').evaluate((el) => (el as HTMLElement).style.getPropertyValue('--cap-x'))).not.toBe(initialCapX)
  await dirtyPill.getByRole('button', { name: 'Save All Changes' }).hover()

  await dark.click()
  await expect(page.locator('html')).not.toHaveClass(/rr-theme-revealing/)
  await expect(page.getByText('You have unsaved changes')).toBeHidden()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrollBefore)

  await light.click()
  await expect(page.locator('html')).not.toHaveClass(/rr-theme-revealing/)
  await expect(page.getByText('You have unsaved changes')).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrollBefore)

  const lightBaselinePage = await page.context().newPage()
  await installSyntheticBackend(lightBaselinePage, 'light')
  await lightBaselinePage.goto('/settings?section=appearance')
  const lightBaselineAppearance = lightBaselinePage.getByRole('heading', { name: 'Appearance' })
  await expect(lightBaselineAppearance).toBeVisible()
  await lightBaselineAppearance.scrollIntoViewIfNeeded()
  const lightBaselineDark = lightBaselinePage.getByRole('radio', { name: 'Dark' })
  await lightBaselineDark.scrollIntoViewIfNeeded()
  // Let asynchronous settings sections finish laying out before capturing
  // the scroll baseline, so the assertion isolates the appearance change.
  await lightBaselinePage.waitForTimeout(350)
  const lightScrollBefore = await lightBaselinePage.evaluate(() => window.scrollY)
  await lightBaselineDark.click()
  await expect(lightBaselinePage.locator('html')).not.toHaveClass(/rr-theme-revealing/)
  await expect(lightBaselinePage.getByText('You have unsaved changes')).toBeVisible()
  await expect.poll(() => lightBaselinePage.evaluate(() => window.scrollY)).toBe(lightScrollBefore)
  await lightBaselinePage.getByRole('radio', { name: 'Light' }).click()
  await expect(lightBaselinePage.locator('html')).not.toHaveClass(/rr-theme-revealing/)
  await expect(lightBaselinePage.getByText('You have unsaved changes')).toBeHidden()
  await expect.poll(() => lightBaselinePage.evaluate(() => window.scrollY)).toBe(lightScrollBefore)
  await lightBaselinePage.close()
})

test('Telegram setup failure does not issue or display a link challenge', async ({ page }) => {
  const evidence = await installSyntheticBackend(page)
  const configurationRequests: Array<{ body: unknown; authorization: string }> = []
  let challengeRequestCount = 0

  await page.route(`${backendOrigin}/functions/v1/telegram-webhook`, async route => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return fulfillJson(route, {}, 204)
    configurationRequests.push({
      body: request.postDataJSON(),
      authorization: request.headers().authorization ?? '',
    })
    await fulfillJson(route, { configured: false, error: 'Bot setup is temporarily unavailable.' }, 503)
  })

  await page.route(`${backendOrigin}/rest/v1/rpc/issue_telegram_link_token`, async route => {
    if (route.request().method() === 'OPTIONS') return fulfillJson(route, {}, 204)
    challengeRequestCount += 1
    await fulfillJson(route, 'unexpected-challenge-token')
  })

  await page.goto('/settings?search=telegram')
  await page.getByRole('textbox', { name: 'Search settings', exact:true }).fill('telegram')
  await page.getByRole('region',{name:'Settings search results'}).getByRole('button',{name:/^Link Telegram/}).click()
  await page.getByRole('button', { name: 'Link Telegram' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Could not create a link code. Try again.' })).toBeVisible()
  await expect(page.getByText(/The bot webhook is verified/)).toHaveCount(0)
  expect(configurationRequests).toEqual([{
    body: { action: 'configure' },
    authorization: expect.stringMatching(/^Bearer e30\./),
  }])
  expect(challengeRequestCount).toBe(0)
  expect(evidence.unexpectedOrigins).toEqual([])
  expect(evidence.tableMutations).toEqual([])
  expect(evidence.unexpectedRpcs).toEqual([])
})

test('dated opening balance submission stays inside the synthetic backend', async ({ page }) => {
  const evidence = await installSyntheticBackend(page)
  await page.setViewportSize({ width: 320, height: 568 })
  const submittedAccounts: Array<Record<string, unknown>> = []
  const submittedAuthorization: string[] = []

  await page.route(`${backendOrigin}/rest/v1/accounts**`, async route => {
    const request = route.request()
    if (request.method().toUpperCase() !== 'POST') {
      await fulfillJson(route, [{ id: syntheticAccountId, owner_id: syntheticUserId, name: 'Synthetic primary bank', type: 'bank', credit_limit: null, opening_balance: 20_000, opening_date: '2026-01-01' }])
      return
    }

    submittedAccounts.push(request.postDataJSON() as Record<string, unknown>)
    submittedAuthorization.push(request.headers()['authorization'] ?? '')
    await route.fulfill({
      status: 201,
      headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': 'apikey,authorization,content-type,x-client-info,prefer,range,accept-profile,content-profile',
        'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS',
        'content-type': 'application/json',
      },
      body: JSON.stringify([{ id: '10000000-0000-4000-a000-000000000088' }]),
    })
  })

  await page.goto('/accounts')
  await page.getByRole('button', { name: /Add Account/ }).click()
  const accountDialog = page.getByRole('dialog', { name: 'Add New Account' })
  await expectModalSwitcherEven(accountDialog.getByRole('group', { name: 'Account family' }))
  const accountBounds = await accountDialog.boundingBox()
  expect(accountBounds).not.toBeNull()
  expect(accountBounds!.x).toBeGreaterThanOrEqual(0)
  expect(accountBounds!.y).toBeGreaterThanOrEqual(0)
  expect(accountBounds!.x + accountBounds!.width).toBeLessThanOrEqual(320)
  expect(accountBounds!.y + accountBounds!.height).toBeLessThanOrEqual(568)
  expect(accountBounds!.height).toBeLessThanOrEqual(568 * 0.85 + 1)
  const accountClose = await accountDialog.getByRole('button', { name: 'Close account form' }).boundingBox()
  const accountTabs = await accountDialog.getByRole('group', { name: 'Account family' }).boundingBox()
  expect(accountClose).not.toBeNull()
  expect(accountTabs).not.toBeNull()
  expect(accountClose!.y + accountClose!.height).toBeLessThanOrEqual(accountTabs!.y)
  await expect(accountDialog.getByRole('button', { name: 'Create Account' })).toBeVisible()
  await page.getByPlaceholder('e.g., SBI Savings').fill('Synthetic dated account')
  await page.getByLabel('Starting balance').fill('1250.50')
  await page.getByLabel('Start tracking from').fill('2026-09-01')
  const startTrackingBounds = await page.getByLabel('Start tracking from').boundingBox()
  expect(startTrackingBounds).not.toBeNull()
  expect(startTrackingBounds!.y).toBeGreaterThanOrEqual(0)
  expect(startTrackingBounds!.y + startTrackingBounds!.height).toBeLessThanOrEqual(568)
  expect(await accountDialog.locator('form').evaluate(form => form.scrollWidth <= form.clientWidth + 1)).toBe(true)
  await page.getByRole('button', { name: 'Create Account' }).click()

  await expect.poll(() => submittedAccounts.length).toBe(1)
  expect(submittedAccounts[0]).toMatchObject({
    name: 'Synthetic dated account',
    type: 'bank',
    owner_id: syntheticUserId,
    opening_balance: 1250.5,
    opening_date: '2026-09-01',
  })
  expect(submittedAuthorization).toEqual([expect.stringMatching(/^Bearer e30\./)])
  expect(new URL(backendOrigin).hostname).toBe('rr-capital-test.invalid')
  expect(evidence.unexpectedOrigins).toEqual([])
  expect(evidence.blockedBrowserExtensionOrigins.every(origin => /\.kis\.v2\.scr\.kaspersky-labs\.com$/i.test(new URL(origin).hostname))).toBe(true)
  expect(evidence.unexpectedRpcs).toEqual([])
})

test('account editor exposes full safe details and deduction action selects the intended account', async ({ page }) => {
  await installSyntheticBackend(page)
  const profileUpdates: Array<Record<string, unknown>> = []
  await page.route(`${backendOrigin}/rest/v1/rpc/update_account_profile_and_adjustment_with_secondary_owner`, async route => {
    profileUpdates.push(route.request().postDataJSON() as Record<string, unknown>)
    await route.fulfill({ status: 200, contentType: 'application/json', body: 'null' })
  })

  await page.goto('/accounts')
  await page.getByRole('button', { name: 'Edit Synthetic primary bank' }).click()
  const editor = page.getByRole('dialog', { name: 'Edit account' })
  await expect(editor.getByLabel('Account name')).toHaveValue('Synthetic primary bank')
  await expect(editor.getByLabel('Account type')).toBeDisabled()
  await editor.getByText('Optional details', { exact: true }).click()
  await expect(editor.getByLabel('Bank / issuer')).toBeVisible()
  await editor.getByLabel('Bank / issuer').fill('Synthetic Bank')
  await editor.getByLabel('Last 4 digits (optional)').fill('4271')
  await editor.getByLabel('Current balance adjustment').fill('-500')
  await editor.getByRole('button', { name: 'Save account' }).click()

  await expect.poll(() => profileUpdates.length).toBe(1)
  expect(profileUpdates[0]).toMatchObject({
    p_account_id: syntheticAccountId,
    p_institution: 'Synthetic Bank',
    p_last_four: '4271',
    p_adjustment: -500,
  })

  await page.getByRole('button', { name: 'Record deduction / fee' }).first().click()
  const transaction = page.locator('.financial-modal--transaction')
  await expect(transaction.getByRole('heading', { name: 'New Transaction' })).toBeVisible()
  await expect(transaction.getByRole('combobox').first()).toHaveValue(syntheticAccountId)
})

test('account editor sends full profile and opening balance changes through the adjustment RPC', async ({ page }) => {
  const evidence = await installSyntheticBackend(page)
  const profileUpdates: Array<Record<string, unknown>> = []
  await page.route(`${backendOrigin}/rest/v1/transactions**`, async route => {
    if (route.request().method() === 'GET') await fulfillJson(route, [])
    else await route.fallback()
  })
  await page.route(`${backendOrigin}/rest/v1/rpc/update_account_profile_and_adjustment_with_secondary_owner`, async route => {
    profileUpdates.push(route.request().postDataJSON() as Record<string, unknown>)
    await route.fulfill({ status: 200, contentType: 'application/json', body: 'null' })
  })

  await page.goto('/accounts')
  await page.getByRole('button', { name: 'Edit Synthetic primary bank' }).click()
  const editor = page.getByRole('dialog', { name: 'Edit account' })
  await expect(editor.getByLabel('Account type')).toBeEnabled()
  await editor.getByLabel('Account name').fill('Synthetic edited card')
  await editor.getByLabel('Account type').selectOption('credit_card')
  await editor.getByText('Optional details', { exact: true }).click()
  await editor.getByLabel('Bank / issuer').fill('Synthetic Card Bank')
  await editor.getByLabel('Card network').fill('Visa')
  await editor.getByLabel('Last 4 digits (optional)').fill('5512')
  await editor.getByLabel('Credit limit', { exact: true }).fill('40000')
  await editor.getByLabel('Statement day').fill('10')
  await editor.getByLabel('Payment due day').fill('25')
  await editor.getByLabel('Starting outstanding').fill('1000')
  await editor.getByLabel('Notes').fill('Edited before first ledger entry')
  await editor.getByRole('button', { name: 'Save account' }).click()

  await expect.poll(() => profileUpdates.length).toBe(1)
  expect(profileUpdates[0]).toMatchObject({
    p_account_id: syntheticAccountId,
    p_name: 'Synthetic edited card',
    p_type: 'credit_card',
    p_institution: 'Synthetic Card Bank',
    p_card_network: 'Visa',
    p_last_four: '5512',
    p_credit_limit: 40000,
    p_statement_day: 10,
    p_due_day: 25,
    p_notes: 'Edited before first ledger entry',
    p_opening_balance: -1000,
    p_adjustment: 0,
  })
  expect(evidence.unexpectedOrigins).toEqual([])
  expect(evidence.unexpectedRpcs).toEqual([])
})

test('light-theme account and recurring modals keep helper copy legible', async ({ page }) => {
  await installSyntheticBackend(page, 'light')
  await page.setViewportSize({ width: 1366, height: 768 })

  await page.goto('/accounts')
  await page.getByRole('button', { name: /Add Account/ }).click()
  const accountDialog = page.getByRole('dialog', { name: 'Add New Account' })
  const accountDescription = accountDialog.getByText('Account type', { exact: true })
  await expect(accountDescription).toBeVisible()
  await expect(accountDescription).toHaveCSS('color', 'rgb(108, 106, 100)')
  await accountDialog.getByRole('button', { name: /Liquid/ }).click()
  await expect(accountDescription).toHaveCSS('color', 'rgb(108, 106, 100)')
  await page.goto('/calendar')
  await page.getByRole('button', { name: /Add Recurring/ }).click()
  const recurringDialog = page.locator('.financial-modal--recurring')
  const fieldLabel = recurringDialog.getByText('Name / Item', { exact: true })
  await expect(fieldLabel).toBeVisible()
  await expect(fieldLabel).toHaveCSS('color', 'rgb(20, 20, 19)')
})

test('transaction before its account opening date is rejected before an outbox or network write', async ({ page }) => {
  const evidence = await installSyntheticBackend(page)

  await page.goto('/accounts')
  await page.getByRole('button', { name: 'Open add menu' }).click()
  await page.getByRole('button', { name: 'Transaction' }).click()

  const transactionDialog = page.getByRole('dialog', { name: 'New Transaction', exact: true })
  await expect(transactionDialog).toBeVisible()
  await transactionDialog.getByRole('combobox').selectOption(syntheticAccountId)
  await page.getByPlaceholder('0.00').fill('25')
  await page.getByLabel('Occurrence date').fill('2025-12-31')
  await page.getByPlaceholder('e.g., Rent Payment, Groceries').fill('Synthetic date boundary check')
  await page.getByRole('button', { name: 'Log Transaction' }).click()

  expect(evidence.unexpectedRpcs).toEqual([])
  expect(evidence.tableMutations).toEqual([])
  await expect(page.getByText('Choose an occurrence date on or after the account start date.')).toBeVisible()
  expect(evidence.unexpectedOrigins).toEqual([])
})

test('transaction occurrence date is sent unchanged as India-time noon to the ledger RPC', async ({ page }) => {
  await installSyntheticBackend(page)
  const ledgerCalls: Array<Record<string, unknown>> = []
  const ledgerAuthorization: string[] = []

  await page.route(`${backendOrigin}/rest/v1/rpc/post_ledger_transaction`, async route => {
    ledgerCalls.push(route.request().postDataJSON() as Record<string, unknown>)
    ledgerAuthorization.push(route.request().headers()['authorization'] ?? '')
    await fulfillJson(route, null)
  })

  await page.goto('/accounts')
  await page.getByRole('button', { name: 'Open add menu' }).click()
  await page.getByRole('button', { name: 'Transaction' }).click()
  const transactionDialog = page.getByRole('dialog', { name: 'New Transaction', exact: true })
  await expect(transactionDialog).toBeVisible()
  await transactionDialog.getByRole('combobox').selectOption(syntheticAccountId)
  await page.getByPlaceholder('0.00').fill('25.50')
  await page.getByLabel('Occurrence date').fill('2026-09-03')
  await page.getByPlaceholder('e.g., Rent Payment, Groceries').fill('Synthetic dated expense')
  await page.getByRole('button', { name: 'Log Transaction' }).click()

  await expect.poll(() => ledgerCalls.length).toBe(1)
  expect(ledgerCalls[0]).toMatchObject({
    p_from_account_id: syntheticAccountId,
    p_to_account_id: null,
    p_amount: 25.5,
    p_fee_amount: 0,
    p_description: 'Synthetic dated expense',
    p_created_at: '2026-09-03T06:30:00.000Z',
  })
  expect(ledgerAuthorization).toEqual([expect.stringMatching(/^Bearer e30\./)])
  await expect(transactionDialog).toHaveCount(0)
})

test('offline queue upgrades legacy v6 records and redacts stored diagnostics', async ({ page }) => {
  await installSyntheticBackend(page)
  await page.route('http://127.0.0.1:5191/__idb_seed', route => route.fulfill({
    status: 200,
    contentType: 'text/html',
    body: '<!doctype html><title>IndexedDB migration fixture</title>',
  }))
  await page.goto('/__idb_seed')
  await page.evaluate(() => {
    if (indexedDB.databases) return indexedDB.databases().then(databases => {
      const existing = databases.find(database => database.name === 'FinancialOS_OfflineDB')
      if (!existing) return
      return new Promise<void>((resolve, reject) => {
        const request = indexedDB.deleteDatabase('FinancialOS_OfflineDB')
        request.onsuccess = () => resolve()
        request.onerror = () => reject(request.error)
      })
    })
  })
  const legacyTransaction = {
    owner_id: syntheticUserId,
    from_account_id: syntheticAccountId,
    to_account_id: null,
    amount: 735,
    fee_amount: 0,
    description: 'Legacy queued expense',
    sync_status: 'failed',
    last_error: 'Postgres error: password=must-not-survive; private diagnostic',
    created_at: '2026-09-01T12:00:00.000Z',
  }
  await page.evaluate(async transaction => {
    await new Promise<void>((resolve, reject) => {
      // Dexie maps logical version 6 to native IndexedDB version 60.
      const request = indexedDB.open('FinancialOS_OfflineDB', 60)
      request.onupgradeneeded = () => {
        const database = request.result
        const outbox = database.createObjectStore('outbox', { keyPath: 'id', autoIncrement: true })
        outbox.createIndex('sync_status', 'sync_status')
        outbox.createIndex('created_at', 'created_at')
        database.createObjectStore('accountCache', { keyPath: 'owner_id' })
        database.createObjectStore('contactCache', { keyPath: 'owner_id' })
      }
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const database = request.result
        const write = database.transaction('outbox', 'readwrite')
        write.objectStore('outbox').add(transaction)
        write.oncomplete = () => {
          database.close()
          resolve()
        }
        write.onerror = () => reject(write.error)
      }
    })
  }, legacyTransaction)

  await page.goto('/offline')
  await expect(page.getByText('Legacy queued expense')).toBeVisible()
  await expect(page.getByRole('alert').filter({ hasText: 'The server rejected this entry.' })).toBeVisible()
  const migrated = await page.evaluate(async () => {
    const request = indexedDB.open('FinancialOS_OfflineDB')
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const transaction = database.transaction('outbox', 'readonly')
    const store = transaction.objectStore('outbox')
    const row = await new Promise<Record<string, unknown>>((resolve, reject) => {
      const query = store.get(1)
      query.onsuccess = () => resolve(query.result)
      query.onerror = () => reject(query.error)
    })
    const indexes = Array.from(store.indexNames)
    database.close()
    return { version: database.version, row, indexes }
  })
  expect(migrated.version).toBe(80) // Dexie's logical v8 uses native version 80.
  expect(migrated.indexes).toContain('[owner_id+sync_status]')
  expect(migrated.row).toMatchObject({
    id: 1,
    owner_id: syntheticUserId,
    from_account_id: syntheticAccountId,
    amount: 735,
    description: 'Legacy queued expense',
    sync_status: 'failed',
    last_error: 'The server rejected this entry. Review it and enter it again if needed.',
  })
  expect(JSON.stringify(migrated.row)).not.toContain('must-not-survive')
})

test.describe('with the PWA worker allowed, so a failed registration is reported', () => {
test.use({ serviceWorkers: 'allow' })
test('all application pages render from synthetic data on desktop and mobile without page-load writes', async ({ page }) => {
  test.setTimeout(120_000)
  const evidence = await installSyntheticBackend(page)
  const browserErrors: string[] = []
  page.on('pageerror', error => browserErrors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error' && !message.text().includes('net::ERR_BLOCKED_BY_CLIENT.Inspector')) {
      browserErrors.push(`${page.url()}: ${message.text()}`)
    }
  })
  page.on('requestfailed', request => {
    if (!/\.kis\.v2\.scr\.kaspersky-labs\.com$/i.test(new URL(request.url()).hostname)) {
      browserErrors.push(`Failed request: ${request.url()}`)
    }
  })

  const pages = [
    { path: '/', title: 'Financial overview' },
    { path: '/calendar', title: 'Calendar & EMIs' },
    { path: '/ledger', title: 'Transactions' },
    { path: '/reports', title: 'Reports' },
    { path: '/budgets', title: 'Budgets' },
    { path: '/calculators', title: 'Calculators' },
    { path: '/savings-goals', title: 'Savings' },
    { path: '/shopping-lists', title: 'Shopping lists' },
    { path: '/financial-health', title: 'Financial wellness' },
    { path: '/accounts', title: 'Accounts' },
    { path: '/debts', title: 'Debts & IOUs' },
    { path: '/contacts', title: 'Shadow Contacts' },
    { path: '/settings', title: 'Settings' },
    { path: '/notifications', title: 'Notifications & approvals' },
    { path: '/offline', title: 'Offline transactions' },
    { path: '/chittis', title: 'Chitti / ROSCA' },
  ]

  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport)
    for (const item of pages) {
      await page.goto(item.path, { waitUntil: 'domcontentloaded' })
      const expectedPath=item.path==='/savings-goals'?'/vaults':item.path
      await expect(page).toHaveURL(new RegExp(`${expectedPath.replaceAll('/', '\\/')}$`))
      await expect(page.locator('main').first()).toBeVisible()
      await expect(page.getByRole('heading', { name: item.title, exact: true }).first()).toBeVisible()
      if (item.path === '/') {
        await expect(page.locator('.dashboard-accounts-card .ed-account').first()).toBeVisible()
        const geometry = await page.evaluate(() => {
          const netWorth = document.querySelector('.ed-networth')!.getBoundingClientRect()
          const commitments = document.querySelector('.ed-commitments')!.getBoundingClientRect()
          const cashFlow = document.querySelector('.ed-chart')!.getBoundingClientRect()
          const accounts = document.querySelector('.dashboard-accounts-card')!.getBoundingClientRect()
          const list = document.querySelector('.dashboard-accounts-card .dashboard-card-scroll') as HTMLElement
          const row = list.querySelector('.ed-account')
          if (row) {
            for (let index = 0; index < 16; index += 1) list.append(row.cloneNode(true))
          }
          const populated = {
            cashFlowHeight: document.querySelector('.ed-chart')!.getBoundingClientRect().height,
            accountsHeight: document.querySelector('.dashboard-accounts-card')!.getBoundingClientRect().height,
            scrollHeight: list.scrollHeight,
            clientHeight: list.clientHeight,
          }
          list.querySelectorAll('.ed-account').forEach((account, index) => { if (index > 0) account.remove() })
          return {
            heroHeightDifference: Math.abs(netWorth.height - commitments.height),
            cashFlowHeight: cashFlow.height,
            accountsHeight: accounts.height,
            populated,
          }
        })
        if (viewport.width >= 768) {
          expect(geometry.heroHeightDifference).toBeLessThanOrEqual(1)
          expect(Math.abs(geometry.cashFlowHeight - geometry.accountsHeight)).toBeLessThanOrEqual(1)
          expect(Math.abs(geometry.populated.cashFlowHeight - geometry.populated.accountsHeight)).toBeLessThanOrEqual(1)
          expect(geometry.populated.scrollHeight).toBeGreaterThan(geometry.populated.clientHeight)
        } else {
          expect(geometry.accountsHeight).toBeLessThanOrEqual(342)
        }
      }
      if (item.path === '/accounts') await expect(page.getByText('Synthetic primary bank')).toBeVisible()
      if (item.path === '/ledger' || item.path === '/reports') await expect(page.getByText('Synthetic groceries')).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width)
    }
  }

  expect(evidence.unexpectedOrigins).toEqual([])
  expect(evidence.tableMutations).toEqual([])
  expect(evidence.unexpectedRpcs).toEqual([])
  expect(browserErrors).toEqual([])
})
})

test('financial workspaces render safely for the reset owner with no finance rows', async ({ page }) => {
  const evidence = await installSyntheticBackend(page, 'dark', true)
  const browserErrors: string[] = []
  page.on('pageerror', error => browserErrors.push(error.message))
  const pages = [
    { path: '/', title: 'Financial overview' },
    { path: '/calendar', title: 'Calendar & EMIs' },
    { path: '/ledger', title: 'Transactions' },
    { path: '/reports', title: 'Reports' },
    { path: '/accounts', title: 'Accounts' },
    { path: '/debts', title: 'Debts & IOUs' },
    { path: '/contacts', title: 'Shadow Contacts' },
    { path: '/notifications', title: 'Notifications & approvals' },
    { path: '/chittis', title: 'Chitti / ROSCA' },
  ]

  for (const viewport of [{ width: 1366, height: 768 }, { width: 375, height: 667 }]) {
    await page.setViewportSize(viewport)
    for (const item of pages) {
      await page.goto(item.path, { waitUntil: 'domcontentloaded' })
      await expect(page).toHaveURL(new RegExp(`${item.path.replaceAll('/', '\\/')}$`))
      await expect(page.getByRole('heading', { name: item.title, exact: true }).first()).toBeVisible()
    }
  }

  expect(browserErrors).toEqual([])
  expect(evidence.tableMutations).toEqual([])
  expect(evidence.unexpectedRpcs).toEqual([])
})


test('motion: theme reveal preserves palette, latest choice and saved preference', async ({ page }) => {
  const evidence = await installSyntheticBackend(page, 'light')
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/settings?section=appearance')
  const dark = page.getByRole('radio', { name: 'Dark', exact: true })
  const light = page.getByRole('radio', { name: 'Light', exact: true })
  await expect(page.locator('#settings-full-name')).toHaveValue('Synthetic Owner')
  await dark.click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('html')).not.toHaveClass(/rr-theme-revealing/)
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--brand-primary').trim())).toBe('#cc785c')
  await light.click()
  await dark.click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('html')).not.toHaveClass(/rr-theme-revealing/)
  await page.locator('.liquid-unsaved-dialog__btn--save').click()
  await expect(page.locator('.liquid-unsaved-dialog.is-visible')).toHaveCount(0)
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  expect(await page.evaluate(() => localStorage.getItem('rr_theme_mode'))).toBe('dark')
  expect(errors).toEqual([])
  expect(evidence.unexpectedOrigins).toEqual([])
})

test('motion: counters finish exactly and do not reset on financial refresh', async ({ page }) => {
  const evidence = await installSyntheticBackend(page, 'light')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/accounts')
  const first = page.locator('[data-rr-motion-number]').first()
  await expect(first.locator('.rr-motion-sr-only')).toHaveText('₹68,750.00')
  await expect(first.locator('.rr-motion-number__shown')).toHaveText('₹68,750.00')
  await page.evaluate(() => {
    const state = window as unknown as { rrCounterReset: boolean; rrObserver: MutationObserver }
    state.rrCounterReset = false
    state.rrObserver = new MutationObserver(() => {
      const shown = document.querySelector('[data-rr-motion-number] .rr-motion-number__shown')
      if (shown && shown.textContent !== '₹68,750.00') state.rrCounterReset = true
    })
    state.rrObserver.observe(document.querySelector('main')!, { subtree: true, childList: true, characterData: true })
    window.dispatchEvent(new Event('rr:financial-data-changed'))
  })
  await expect(first.locator('.rr-motion-number__shown')).toHaveText('₹68,750.00')
  await page.waitForTimeout(1500)
  expect(await page.evaluate(() => {
    const state = window as unknown as { rrCounterReset: boolean; rrObserver: MutationObserver }
    state.rrObserver.disconnect()
    return state.rrCounterReset
  })).toBe(false)
  expect(evidence.tableMutations).toEqual([])
  expect(evidence.unexpectedOrigins).toEqual([])
})

test('motion: reduced motion and unsupported reveal keep narrow mobile values exact', async ({ page }) => {
  await installSyntheticBackend(page, 'light')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(() => Object.defineProperty(document, 'startViewTransition', { value: undefined, configurable: true }))
  await page.goto('/accounts')
  const first = page.locator('[data-rr-motion-number]').first()
  await expect(first.locator('.rr-motion-number__shown')).toHaveText('₹68,750.00')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
  await page.goto('/settings?section=appearance')
  await page.getByRole('radio', { name: 'Dark', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('html')).not.toHaveClass(/rr-theme-revealing/)
  expect(await page.evaluate(() => document.getAnimations().filter(animation => (animation.effect as KeyframeEffect | null)?.pseudoElement === '::view-transition-new(root)').length)).toBe(0)
})

test('motion: all visual charts enter on visibility and survive unrelated refresh', async ({ page }) => {
  const evidence = await installSyntheticBackend(page, 'light')
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  await page.getByRole('tab', { name: 'Visuals', exact: true }).click()
  const canvases = page.locator('.visual-chart canvas')
  const cards = page.locator('article.visual-intelligence-card')
  await expect(cards).toHaveCount(8)
  expect(await canvases.count()).toBeLessThanOrEqual(3)
  for (let i = 0; i < 8; i += 1) {
    await cards.nth(i).scrollIntoViewIfNeeded()
    await expect(cards.nth(i).locator('.rr-visual-placeholder')).toHaveCount(0)
    if (await cards.nth(i).locator('canvas').count()) await expect(cards.nth(i).locator('canvas')).toHaveAttribute('data-rr-chart-motion', 'entered')
    expect(await cards.nth(i).locator('[data-rr-chart-owned] [data-rr-motion]').count()).toBe(0)
  }
  await expect(canvases).toHaveCount(3)
  await page.evaluate(() => {
    document.querySelector<HTMLCanvasElement>('.visual-chart canvas')!.dataset.rrTestIdentity = 'preserved'
    window.dispatchEvent(new Event('rr:financial-data-changed'))
  })
  await page.waitForTimeout(1100)
  await expect(page.locator('canvas[data-rr-test-identity="preserved"]')).toHaveCount(1)
  expect(errors).toEqual([])
  expect(evidence.tableMutations).toEqual([])
  expect(evidence.unexpectedOrigins).toEqual([])
})

test('motion: returning from Visuals replays Data entrances and counters on desktop and mobile', async ({ page }) => {
  const evidence = await installSyntheticBackend(page, 'light')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    const total = page.locator('.ed-networth .ed-total')
    await expect(total).toBeVisible()
    await page.waitForTimeout(2100)
    const exact = await total.innerText()
    expect(exact).not.toMatch(/^[-]?₹0\.00$/)
    for (let cycle = 0; cycle < 2; cycle++) {
      await page.getByRole('tab', { name: 'Visuals', exact: true }).click()
      await expect(page.locator('.dashboard-visual-suite')).toBeVisible()
      await page.getByRole('tab', { name: 'Data', exact: true }).click()
      await expect.poll(() => page.evaluate(() => document.getAnimations().some(animation => {
        const target = (animation.effect as KeyframeEffect | null)?.target
        return target instanceof Element && target.matches('.ed-networth')
      }))).toBe(true)
      await expect.poll(async () => (await total.innerText()) !== exact).toBe(true)
      await expect(total).toHaveText(exact)
      await page.waitForTimeout(600)
      const entry = await page.locator('[data-rr-motion-entry]').getAttribute('data-rr-motion-entry')
      await page.getByRole('tab', { name: 'Data', exact: true }).click()
      await expect(page.locator('[data-rr-motion-entry]')).toHaveAttribute('data-rr-motion-entry', entry!)
      await expect(total).toHaveText(exact)
    }
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.getByRole('tab', { name: 'Visuals', exact: true }).click()
    await page.getByRole('tab', { name: 'Data', exact: true }).click()
    await expect(total).toHaveText(exact)
    await page.emulateMedia({ reducedMotion: 'no-preference' })
  }
  expect(evidence.tableMutations).toEqual([])
  expect(evidence.unexpectedOrigins).toEqual([])
})

test('performance: count-ups and scrolling avoid repeated chart and color work', async ({ page }) => {
  await installSyntheticBackend(page, 'light')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.addInitScript(() => {
    const state = window as unknown as { rrChartComparisons: number; rrColorReads: number }
    state.rrChartComparisons = 0; state.rrColorReads = 0
    const stringify = JSON.stringify
    JSON.stringify = ((value: any, ...args: any[]) => {
      if (value?.data?.datasets && value?.options) state.rrChartComparisons++
      return (stringify as any)(value, ...args)
    }) as typeof JSON.stringify
    const read = CanvasRenderingContext2D.prototype.getImageData
    CanvasRenderingContext2D.prototype.getImageData = function (...args: Parameters<typeof read>) {
      if (this.canvas.width === 1 && this.canvas.height === 1) state.rrColorReads++
      return read.apply(this, args)
    }
  })
  await page.goto('/')
  await expect(page.locator('.ed-networth')).toBeVisible()
  await page.waitForTimeout(2100)
  await page.getByRole('tab', { name: 'Visuals', exact: true }).click()
  await page.evaluate(() => { (window as any).rrChartComparisons = 0 })
  await page.waitForTimeout(1100)
  const comparisons = await page.evaluate(() => (window as any).rrChartComparisons as number)
  await page.evaluate(() => { (window as any).rrColorReads = 0 })
  for (let i = 0; i < 8; i++) { await page.mouse.wheel(0, i < 4 ? 180 : -180); await page.waitForTimeout(40) }
  const colorReads = await page.evaluate(() => (window as any).rrColorReads as number)
  console.log(JSON.stringify({ performanceEvidence: { chartComparisonsDuringCountUp: comparisons, colorCanvasReadsDuringScroll: colorReads } }))
  expect(comparisons).toBeLessThanOrEqual(64)
  expect(colorReads).toBeLessThanOrEqual(48)
})

test('performance: cached contrast still follows dark and light backgrounds', async ({ page }) => {
  await installSyntheticBackend(page, 'light')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.locator('.dashboard-selection-nav')).toBeVisible()
  for (const [background, ink] of [['rgb(10, 10, 10)', 'light-ink'], ['rgb(250, 250, 250)', 'dark-ink'], ['rgb(10, 10, 10)', 'light-ink']]) {
    await page.evaluate(color => {
      let backdrop = document.getElementById('qa-contrast-backdrop')
      if (!backdrop) { backdrop = document.createElement('div'); backdrop.id = 'qa-contrast-backdrop'; document.querySelector('.dashboard-editorial')!.appendChild(backdrop) }
      Object.assign(backdrop.style, { position: 'fixed', inset: '0', zIndex: '40', background: color, transition: 'none' })
      window.dispatchEvent(new Event('scroll'))
    }, background)
    await expect(page.locator('.dashboard-selection-nav')).toHaveAttribute('data-contrast', ink)
  }
  await page.evaluate(() => document.getElementById('qa-contrast-backdrop')?.remove())
})

for (const theme of ['light', 'dark'] as const) {
  test(`compact layout: readable container grids and scroll regions in ${theme}`, async ({ page }) => {
    const evidence = await installSyntheticBackend(page, theme)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    for (const width of [1440, 1024, 768, 390]) {
      await page.setViewportSize({ width, height: 900 })
      await page.goto('/')
      await expect(page.locator('.dashboard-data-grid')).toBeVisible({ timeout: 15000 })
      const geometry = await page.evaluate(() => {
        const rect = (selector: string) => {
          const r = document.querySelector(selector)!.getBoundingClientRect()
          return { x: r.x, y: r.y, width: r.width, height: r.height }
        }
        return { root: rect('.dashboard-editorial'), hero: rect('.ed-networth'), commitment: rect('.ed-commitments'), cash: rect('.dashboard-cash-flow-card'), accounts: rect('.dashboard-accounts-slot'), overflow: document.documentElement.scrollWidth > innerWidth + 1 }
      })
      expect(geometry.overflow).toBe(false)
      const usable = await page.locator('.dashboard-editorial').evaluate(el => el.clientWidth - parseFloat(getComputedStyle(el).paddingLeft) - parseFloat(getComputedStyle(el).paddingRight))
      if (usable >= 1120) {
        expect(Math.abs(geometry.hero.y - geometry.commitment.y)).toBeLessThan(2)
        expect(Math.abs(geometry.cash.y - geometry.accounts.y)).toBeLessThan(2)
        expect(geometry.cash.width / geometry.accounts.width).toBeGreaterThan(1.3)
        expect(geometry.cash.width / geometry.accounts.width).toBeLessThan(1.5)
        const packing = await page.evaluate(() => {
          const account = document.querySelector('.dashboard-accounts-card')!.getBoundingClientRect()
          const list = document.querySelector('.dashboard-accounts-card .dashboard-card-scroll')!.getBoundingClientRect()
          const exposure = document.querySelector('.dashboard-ledger-side')!.getBoundingClientRect()
          const recent = document.querySelector('.dashboard-ledger-primary > :last-child')!.getBoundingClientRect()
          return { bottomSpace: account.bottom - list.bottom, gap: exposure.top - account.bottom, recentY: recent.y, exposureY: exposure.y }
        })
        expect(packing.bottomSpace).toBeLessThan(26)
        expect(packing.gap).toBeGreaterThan(10)
        expect(packing.gap).toBeLessThan(21)
        expect(Math.abs(packing.recentY - packing.exposureY)).toBeLessThan(2)
        expect(Math.abs(geometry.cash.height - 650)).toBeLessThan(2)
        expect(Math.abs(geometry.accounts.height - geometry.cash.height)).toBeLessThan(2)
      } else {
        expect(geometry.accounts.y).toBeGreaterThan(geometry.cash.y)
      }
      for (const scroll of await page.locator('.dashboard-card-scroll').all()) {
        await expect(scroll).toHaveCSS('overscroll-behavior-y', 'auto')
      }
      if (width === 1440 || width === 390) {
        await page.locator('.dashboard-cash-flow-card').scrollIntoViewIfNeeded()
        await page.screenshot({ path: '.qa-checkpoints/data-layout-' + theme + '-' + width + '.png' })
      }
      await page.getByRole('tab', { name: 'Visuals', exact: true }).click()
      const cards = page.locator('article.visual-intelligence-card')
      await expect(cards).toHaveCount(8)
      const layout = await cards.evaluateAll(elements => elements.map(el => {
        const r = el.getBoundingClientRect()
        return { x: r.x, y: r.y, width: r.width }
      }))
      const visualWidth = await page.locator('.dashboard-visual-suite').evaluate(el => el.clientWidth - parseFloat(getComputedStyle(el).paddingLeft) - parseFloat(getComputedStyle(el).paddingRight))
      if (visualWidth >= 1120) {
        expect(Math.abs(layout[0].y - layout[1].y)).toBeLessThan(2)
        expect(layout[0].width / layout[1].width).toBeGreaterThan(1.9)
        expect(Math.abs(layout[2].y - layout[4].y)).toBeLessThan(2)
        expect(Math.abs(layout[5].y - layout[7].y)).toBeLessThan(2)
      } else if (visualWidth >= 720) {
        for (let i = 0; i < 8; i += 2) expect(Math.abs(layout[i].y - layout[i + 1].y)).toBeLessThan(2)
      } else {
        for (let i = 1; i < 8; i++) expect(layout[i].y).toBeGreaterThan(layout[i - 1].y)
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
      await page.getByRole('tab', { name: 'My 360', exact: true }).click()
      await page.getByRole('tab', { name: 'Data', exact: true }).click()
      await expect(page.locator('.ed-networth')).toContainText('My 360')
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
    }
    expect(evidence.tableMutations).toEqual([])
    expect(evidence.unexpectedOrigins).toEqual([])
  })
}

test('compact layout: full negative crore values remain readable and privacy still masks them', async ({ page }) => {
  await installSyntheticBackend(page, 'light')
  await page.route('https://rr-capital-test.invalid/rest/v1/account_balances**', route => fulfillJson(route, [{ id: syntheticAccountId, balance: -98_765_432.10 }]))
  await page.route('https://rr-capital-test.invalid/rest/v1/accounts?**', route => fulfillJson(route, [{ id: syntheticAccountId, owner_id: syntheticUserId, name: 'Long named test credit account with complete debt amount', type: 'credit_card', credit_limit: 100_000_000, opening_balance: 0, opening_date: '2026-01-01' }]))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(page.locator('.ed-networth .ed-total')).toContainText('-₹9,87,65,432.10')
  const clipped = await page.locator('.ed-networth .ed-total, .dashboard-currency-value').evaluateAll(elements => elements.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className))
  expect(clipped).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
  await page.getByRole('button', { name: 'Hide balances', exact: true }).click()
  await expect(page.locator('.dashboard-editorial')).toHaveAttribute('data-privacy-mode', 'true')
  await expect(page.locator('.ed-networth .ed-total')).toHaveCSS('filter', 'blur(8px)')
})
test('hybrid navigation: drawer retains route access, page state, focus and history across desktop and mobile', async ({ page }) => {
  const evidence = await installSyntheticBackend(page, 'light')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  for (const width of [1440, 390, 360]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    await page.getByRole('tab', { name: 'Visuals', exact: true }).click()
    await expect(page.locator('article.visual-intelligence-card')).toHaveCount(8)
    const before = await page.locator('.dashboard-visual-suite').boundingBox()
    const baselinePreferences = await page.evaluate(userId => JSON.parse(localStorage.getItem(`rr-capital.workspace-layout.v1.${userId}`) || '{}').navbarLayout, syntheticUserId)
    const opener = page.getByRole('button', { name: /Open (all|more) pages/, exact: true }).filter({ visible: true })
    await opener.click()
    const drawer = page.getByRole('dialog', { name: /^(All|More) pages$/, exact: true })
    await expect(drawer).toBeVisible()
    await expect(page.locator('#root')).toHaveJSProperty('inert', true)
    await expect(page.locator('.app-desktop-add')).toHaveJSProperty('inert', true)
    await expect(drawer.getByRole('button', { name: /Close (all|more) pages/ })).toBeFocused()
    const routes = await drawer.getByRole('navigation', { name: /^(All|More) pages$/ }).getByRole('link').evaluateAll(links => links.map(link => link.getAttribute('href')))
    expect(new Set(routes).size).toBe(routes.length)
    for (const path of (width >= 768 ? ['/', '/ledger', '/calendar', '/accounts', '/vaults', '/contacts', '/chittis', '/debts', '/reports', '/offline', '/settings'] : ['/calendar', '/accounts', '/vaults', '/contacts', '/debts', '/reports', '/offline'])) expect(routes).toContain(path)
    expect(routes).not.toContain('/notifications')
    if (width < 768) for (const path of ['/', '/ledger', '/chittis', '/settings']) expect(routes).not.toContain(path)
    const after = await page.locator('.dashboard-visual-suite').boundingBox()
    expect(Math.abs(before!.width - after!.width)).toBeLessThan(2)
    await drawer.getByRole('link', { name: 'Customize shortcuts' }).focus()
    await page.keyboard.press('Tab')
    await expect(drawer.getByRole('button', { name: /Close (all|more) pages/ })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(drawer).toHaveCount(0)
    await expect(page.locator('#root')).toHaveJSProperty('inert', false)
    await expect(opener).toBeFocused()
    await expect(page.locator('.dashboard-visual-suite')).toBeVisible()
    await opener.click()
    await expect(drawer).toBeVisible()
    await page.goBack()
    await expect(drawer).toHaveCount(0)
    await expect(page).toHaveURL(/\/$/)
    await opener.click()
    await drawer.getByRole('link', { name: 'Contacts', exact: true }).click()
    await expect(page).toHaveURL(/\/contacts$/)
    await expect(drawer).toHaveCount(0)
    await page.goBack()
    await expect(page).toHaveURL(/\/$/)
    await expect(drawer).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
    await opener.click()
    await page.keyboard.press('Control+k')
    await expect(drawer).toHaveCount(0)
    const search = page.getByRole('dialog', { name: 'Search RR Capital' })
    await expect(search).toBeVisible()
    await expect(search.getByRole('combobox')).toBeFocused()
    await page.keyboard.press('Escape')
    const preferencesAfter = await page.evaluate(userId => JSON.parse(localStorage.getItem(`rr-capital.workspace-layout.v1.${userId}`) || '{}').navbarLayout, syntheticUserId)
    expect(preferencesAfter).toEqual(baselinePreferences)
  }
  expect(errors).toEqual([])
  expect(evidence.tableMutations).toEqual([])
  expect(evidence.unexpectedOrigins).toEqual([])
})

test('hybrid navigation: adaptive sidebar preserves wide chart layout and supports collapse', async ({ page }) => {
  await installSyntheticBackend(page, 'dark')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const width of [1440, 1600, 1920, 768]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    await expect(page.locator('.workspace-sidebar')).toBeVisible()
    const sidebarWidth = await page.locator('.workspace-sidebar').evaluate(el => el.getBoundingClientRect().width)
    expect(sidebarWidth).toBe(width >= 1600 ? 240 : 72)
    await page.getByRole('tab', { name: 'Visuals', exact: true }).click()
    await expect(page.locator('.dashboard-visual-suite')).toBeVisible()
    await expect(page.locator('.dashboard-visual-range-nav')).toHaveCSS('position', 'static')
    if (width >= 1440) {
      const cards = page.locator('article.visual-intelligence-card')
      await expect(cards).toHaveCount(8)
      const rows = await cards.evaluateAll(elements => elements.map(el => el.getBoundingClientRect().y))
      expect(Math.abs(rows[2] - rows[4])).toBeLessThan(2)
      expect(Math.abs(rows[5] - rows[7])).toBeLessThan(2)
    }
    if (width >= 1600) {
      await page.getByRole('button', { name: 'Collapse sidebar', exact: true }).click()
      await expect(page.locator('.workspace-sidebar')).toHaveCSS('width', '72px')
      await page.locator('.workspace-rail-expand').click()
      await expect(page.locator('.workspace-sidebar')).toHaveCSS('width', '240px')
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
  }
})


test('navigation cleanup: fixed utilities, no duplicate shortcuts and vertical liquid cap', async ({ page }) => {
  await installSyntheticBackend(page, 'light')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.workspace-header-context')).toHaveCount(0)
  await expect(page.locator('.workspace-utility-header').getByRole('button', { name: /Open.*pages/ })).toHaveCount(0)
  await expect(page.locator('.workspace-rail-expand')).toBeHidden()
  await expect(page.getByText('RR CAPITAL · YOUR MONEY', { exact: true })).toHaveCount(0)
  await expect(page.getByText('Balances, commitments, and cash flow.', { exact: true })).toHaveCount(0)
  const nav = page.getByRole('navigation', { name: 'Primary navigation' })
  await expect(nav).toHaveAttribute('data-cap-ready', 'true')
  const capFits = async () => {
    await expect.poll(() => nav.evaluate(root => {
      const cap = root.querySelector('.workspace-liquid-cap')!.getBoundingClientRect()
      const active = root.querySelector('[aria-current="page"]')!.getBoundingClientRect()
      return Math.max(Math.abs(cap.x-active.x), Math.abs(cap.y-active.y), Math.abs(cap.width-active.width), Math.abs(cap.height-active.height))
    })).toBeLessThan(2)
  }
  await capFits()
  await nav.getByRole('link', { name: 'Ledger', exact: true }).click()
  await expect(page).toHaveURL(/\/ledger$/)
  await capFits()
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  expect(await page.locator('.workspace-utility-header').evaluate(el => el.getBoundingClientRect().top)).toBe(0)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Open more pages' }).click()
  const drawer=page.getByRole('dialog', { name: 'More pages', exact: true })
  await expect(drawer).toBeVisible()
  for(const name of ['Dashboard','Ledger','Chittis','Notifications','Settings']) await expect(drawer.getByRole('link',{name,exact:true})).toHaveCount(0)
  await expect(drawer.getByRole('link',{name:'Accounts',exact:true})).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.workspace-mobile-header').getByRole('link',{name:'Settings',exact:true})).toBeVisible()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true)
})

test('dashboard selector: fixed scope and presentation controls remain reachable while scrolling', async ({ page }) => {
  await installSyntheticBackend(page, 'light')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const width of [320, 390, 768, 1440, 1800]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    const selector = page.getByRole('navigation', { name: 'Dashboard view selection' })
    await expect(selector).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    const initial = await selector.boundingBox()
    if (width >= 768) {
      await expect(page.locator('#workspace-page-controls').getByRole('navigation', { name: 'Dashboard view selection' })).toBeVisible()
      const utilities = await page.locator('.workspace-utility-header > .ml-auto').boundingBox()
      expect(initial!.x + initial!.width).toBeLessThanOrEqual(utilities!.x)
      expect(initial!.y + initial!.height).toBeLessThanOrEqual(64)
    }
    expect(initial!.x).toBeGreaterThanOrEqual(0)
    expect(initial!.x + initial!.width).toBeLessThanOrEqual(width)
    const heading = await page.getByRole('heading', { name: 'Financial overview', exact: true }).boundingBox()
    expect(heading!.y).toBeGreaterThanOrEqual(initial!.y + initial!.height)
    await page.evaluate(() => window.scrollTo(0, 900))
    await expect.poll(async () => (await selector.boundingBox())!.y).toBe(initial!.y)
    await selector.getByRole('tab', { name: 'My 360', exact: true }).click()
    await expect(selector.getByRole('tab', { name: 'My 360', exact: true })).toHaveAttribute('aria-selected', 'true')
    await selector.getByRole('tab', { name: 'Visuals', exact: true }).click()
    await expect(page.locator('.dashboard-visual-suite')).toBeVisible()
    await page.evaluate(() => window.scrollTo(0, 1200))
    await expect.poll(async () => (await selector.boundingBox())!.y).toBe(initial!.y)
    await selector.getByRole('tab', { name: 'Data', exact: true }).click()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
  }
})

test('page toolbar: readable dashboard controls and page-specific actions without duplicates', async ({ page }) => {
  await installSyntheticBackend(page, 'light')
  await page.setViewportSize({width: 1024, height: 900})
  await page.goto('/')
  const header=page.getByRole('banner',{name:'Workspace utilities'})
  const bank=header.getByRole('tab',{name:'Bank 360',exact:true})
  await expect(bank).toBeVisible()
  for(const theme of ['light','dark']) {
    await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme)
    // Compare live: both colours fade when the theme changes.
    await expect.poll(async()=>await bank.evaluate(el=>getComputedStyle(el).color)===await header.evaluate(el=>getComputedStyle(el).color)).toBe(true)
  }
  await page.goto('/accounts')
  await expect(header.getByRole('button',{name:'Add Account',exact:true})).toBeVisible()
  await expect(page.getByRole('button',{name:'Add Account',exact:true})).toHaveCount(1)
  await header.getByRole('button',{name:'Add Account',exact:true}).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.goto('/notifications')
  await expect(header.getByRole('tab',{name:/History/})).toBeVisible()
  await header.getByRole('tab',{name:/History/}).click()
  await expect(header.getByRole('tab',{name:/History/})).toHaveAttribute('aria-selected','true')
  await page.goto('/settings')
  await expect(header.getByPlaceholder('Search settings...')).toBeVisible()
  await expect(header.getByRole('tab',{name:'Bank 360',exact:true})).toHaveCount(0)
  await page.setViewportSize({width:390,height:844})
  await expect(page.getByPlaceholder('Search settings...')).toBeVisible()
  await expect(header.getByPlaceholder('Search settings...')).toHaveCount(0)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true)
})

for (const theme of ['light','dark'] as const) test(`forma dashboard: all families, expansion, geometry and privacy in ${theme}`, async ({page}) => {
  const evidence=await installSyntheticBackend(page,theme)
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message))
  await page.emulateMedia({reducedMotion:'reduce'})
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:900})
    await page.goto('/')
    await expect(page.locator('.rr-compact-coverage')).toBeVisible({timeout:15000})
    await expect(page.locator('.cash-flow-table-scroll')).toBeVisible({timeout:15000})
    await page.screenshot({path:`.qa-checkpoints/forma-data-${theme}-${width}.png`,fullPage:true})
    await expect(page.locator('.rr-analysis-grid')).toHaveCount(0)
    await page.getByRole('tab',{name:'Visuals',exact:true}).click()
    await expect(page.locator('.visual-intelligence-grid')).toHaveAttribute('data-range-loading','false')
    const cards=page.locator('article.visual-intelligence-card')
    await expect(cards).toHaveCount(8)
    for(let i=0;i<8;i++){
      await cards.nth(i).scrollIntoViewIfNeeded()
      await expect(cards.nth(i).locator('.rr-visual-placeholder')).toHaveCount(0)
    }
    expect(await page.locator('.rr-composition').count()).toBe(3)
    const compositionKey=page.locator('.rr-composition-key button').first()
    await compositionKey.click()
    await expect(compositionKey).toHaveAttribute('aria-pressed','true')
    expect(await page.locator('.rr-gauge-segment').count()).toBe(24)
    await cards.nth(1).screenshot({path:`.qa-checkpoints/forma-gauge-${theme}-${width}.png`})
    expect(await page.locator('[data-rr-chart-owned] [data-rr-motion]').count()).toBe(0)
    const geometry=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth+1,badPaths:[...document.querySelectorAll('.rr-composition path')].filter(p=>/NaN|undefined/.test(p.getAttribute('d')||'')).length,spill:[...document.querySelectorAll('.rr-composition-figure')].some(el=>{const r=el.getBoundingClientRect(),p=el.closest('article')!.getBoundingClientRect();return r.left<p.left-1||r.right>p.right+1})}))
    expect(geometry).toEqual({overflow:false,badPaths:0,spill:false})
    await page.screenshot({path:`.qa-checkpoints/forma-${theme}-${width}.png`,fullPage:true})
    await page.getByRole('button',{name:/Explore your cash flow/}).click()
    await expect(page.locator('.rr-analysis-grid')).toBeVisible()
    await page.locator('.rr-waterfall').scrollIntoViewIfNeeded()
    await expect(page.locator('.rr-waterfall')).toBeVisible()
    await page.locator('.rr-analysis-grid article').nth(1).scrollIntoViewIfNeeded()
    await expect(page.locator('.rr-activity-grid button').first()).toBeVisible()
    await page.locator('.rr-activity-grid button').first().click()
    await expect(page.locator('.rr-activity-reading')).toContainText('recorded')
    await page.screenshot({path:`.qa-checkpoints/forma-analysis-${theme}-${width}.png`,fullPage:true})
    await page.keyboard.press('p')
    await expect(page.locator('.visual-intelligence-grid')).toHaveAttribute('data-privacy-mode','true')
    expect(await page.locator('.rr-visual-body svg,.rr-visual-body canvas,.rr-visual-body .rr-composition-key,.rr-visual-body .rr-exact-values').count()).toBe(0)
    await page.getByRole('button',{name:/Explore your cash flow/}).click()
    await expect(page.locator('.rr-analysis-grid')).toHaveCount(0)
    await page.keyboard.press('p')
  }
  expect(errors).toEqual([])
  expect(evidence.tableMutations).toEqual([])
})

test('forma dashboard: empty accounts have no sample finances',async({page})=>{
  await installSyntheticBackend(page,'light',true)
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.goto('/')
  await page.getByRole('tab',{name:'Visuals',exact:true}).click()
  const cards=page.locator('article.visual-intelligence-card')
  for(let i=0;i<8;i++){await cards.nth(i).scrollIntoViewIfNeeded();await expect(cards.nth(i).locator('.rr-visual-placeholder')).toHaveCount(0)}
  expect(await page.locator('.rr-composition-arc').count()).toBe(0)
  expect(await page.locator('.visual-chart canvas').count()).toBe(0)
  await expect(page.getByText('No income recorded in this range.')).toBeVisible()
  await expect(page.locator('.visual-preview-notice')).toHaveCount(0)
})

test('forma production benchmark: scroll, view and theme work',async({page})=>{
  test.setTimeout(180000)
  const evidence=await installSyntheticBackend(page,'light')
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.addInitScript(()=>{
    ;(window as any).rrLongTasks=[]
    new PerformanceObserver(list=>{(window as any).rrLongTasks.push(...list.getEntries().map(e=>({start:e.startTime,duration:e.duration})))}).observe({entryTypes:['longtask']})
  })
  const metrics=[]
  for(const width of [1440,390,1440,390,1440,390]){
    await page.setViewportSize({width,height:900})
    await page.goto('/')
    await expect(page.locator('.ed-networth')).toBeVisible({timeout:15000})
    await page.waitForTimeout(2100)
    const start=await page.evaluate(()=>performance.now())
    await page.getByRole('tab',{name:'Visuals',exact:true}).click()
    await expect(page.locator('.visual-intelligence-grid')).toBeVisible()
    const visualMs=await page.evaluate(t=>performance.now()-t,start)
    const sampling=page.evaluate(()=>new Promise<number[]>(resolve=>{const gaps:number[]=[];let last=performance.now(),start=last;const tick=(now:number)=>{gaps.push(now-last);last=now;if(now-start<1200)requestAnimationFrame(tick);else resolve(gaps)};requestAnimationFrame(tick)}))
    for(let i=0;i<8;i++){await page.mouse.wheel(0,i<5?280:-280);await page.waitForTimeout(90)}
    const gaps=(await sampling).sort((a,b)=>a-b)
    const dataStart=await page.evaluate(()=>performance.now())
    await page.getByRole('tab',{name:'Data',exact:true}).click()
    await expect(page.locator('.ed-networth')).toBeVisible()
    const dataMs=await page.evaluate(t=>performance.now()-t,dataStart)
    const longTasks=await page.evaluate(t=>(window as any).rrLongTasks.filter((e:any)=>e.start>=t),start)
    await page.goto('/settings?section=appearance')
    await page.getByRole('radio',{name:'Dark',exact:true}).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme','dark')
    await page.waitForTimeout(750)
    await page.getByRole('radio',{name:'Light',exact:true}).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme','light')
    await page.waitForTimeout(750)
    metrics.push({width,visualMs:Math.round(visualMs),dataMs:Math.round(dataMs),frameP50:gaps[Math.floor(gaps.length*.5)],frameP95:gaps[Math.floor(gaps.length*.95)],longTasks:longTasks.length,longTaskMs:Math.round(longTasks.reduce((s:number,e:any)=>s+e.duration,0))})
  }
  const fs=await import('node:fs/promises')
  await fs.writeFile(`.qa-checkpoints/forma-production-benchmark-${process.env.RR_VISUAL_BENCHMARK||'current'}.json`,JSON.stringify(metrics,null,2))
  console.log(JSON.stringify({productionBenchmark:metrics}))
  expect(evidence.tableMutations).toEqual([])
})

test('forma dashboard: three-year history, negative flow and latest range wins',async({page})=>{
  const evidence=await installSyntheticBackend(page,'light')
  await page.emulateMedia({reducedMotion:'reduce'})
  const end=new Date().toISOString().slice(0,10),last=Date.parse(`${end}T12:00:00Z`),first=last-1094*86400000
  const rows=Array.from({length:10000},(_,i)=>({...syntheticTransactions[1],id:`50000000-0000-4000-a000-${String(i).padStart(12,'0')}`,created_at:new Date(first+(i%1095)*86400000).toISOString(),description:`Recorded counterparty ${i%17} with a deliberately long description`,amount:(i%37+1)*987.5,fee_amount:i%11===0?10:0,from_account_id:i%5===0?null:syntheticAccountId,to_account_id:i%5===0?syntheticAccountId:i%7===0?syntheticCardAccountId:null}))
  let slowEarlier=false
  await page.route('**/rest/v1/transactions?*',async route=>{
    if(route.request().method()!=='GET'){await route.fallback();return}
    const url=new URL(route.request().url()),filters=url.searchParams.getAll('created_at')
    if(slowEarlier&&filters.some(f=>f.startsWith('gte.2024')))await new Promise(r=>setTimeout(r,350))
    let selected=rows.filter(tx=>filters.every(f=>f.startsWith('gte.')?Date.parse(tx.created_at)>=Date.parse(f.slice(4)):f.startsWith('lt.')?Date.parse(tx.created_at)<Date.parse(f.slice(3)):true))
    selected=selected.sort((a,b)=>url.searchParams.get('order')?.includes('desc')?b.created_at.localeCompare(a.created_at):a.created_at.localeCompare(b.created_at))
    const range=route.request().headers()['range']?.split('-').map(Number),offset=Number(url.searchParams.get('offset')||range?.[0]||0),limit=Number(url.searchParams.get('limit')||(range?range[1]-range[0]+1:selected.length))
    await fulfillJson(route,selected.slice(offset,offset+limit))
  })
  await page.goto('/')
  await page.getByRole('tab',{name:'Visuals',exact:true}).click()
  const from=page.getByLabel('From date',{exact:true})
  const start=new Date(first).toISOString().slice(0,10)
  await from.fill(start)
  const expected=rows.filter(tx=>!tx.from_account_id).reduce((sum,tx)=>sum+tx.amount,0)
  const money=(v:number)=>formatINR(v,0)
  const total=page.locator('.visual-intelligence-grid .cash-flow-summary-income .rr-motion-sr-only')
  await expect(total).toHaveText(money(expected),{timeout:30000})
  await expect(page.locator('.visual-intelligence-grid')).toHaveAttribute('data-range-loading','false')
  await page.getByRole('button',{name:/Explore your cash flow/}).click()
  await expect(page.locator('.rr-activity-grid button')).toHaveCount(366)
  const gauge=page.locator('article.visual-intelligence-card').filter({has:page.getByRole('heading',{name:'Savings rate',exact:true})})
  await gauge.scrollIntoViewIfNeeded()
  await expect(gauge).toContainText('Expenses exceeded income.')
  await expect(gauge.locator('.rr-gauge-reading strong')).toContainText('-')
  expect(await page.locator('.rr-activity-grid').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true)
  slowEarlier=true
  await from.fill('2024-10-01')
  await page.locator('.dashboard-visual-range-nav').getByRole('button',{name:'7 days',exact:true}).click()
  const currentStart=await from.inputValue()
  const sevenIncome=rows.filter(tx=>tx.created_at.slice(0,10)>=currentStart&&!tx.from_account_id).reduce((s,tx)=>s+tx.amount,0)
  await expect(total).toHaveText(money(sevenIncome),{timeout:30000})
  await page.waitForTimeout(700)
  await expect(total).toHaveText(money(sevenIncome))
  expect(evidence.tableMutations).toEqual([])
})

test('forma dashboard: protected vaults do not leak through chart proportions or exact values',async({page})=>{
  await installSyntheticBackend(page,'light')
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.route('**/rest/v1/savings_vaults?*',async route=>fulfillJson(route,[{id:'vault-private',user_id:syntheticUserId,name:'Private reserve',target_amount:99000000,current_balance:87654321,exclude_from_liquidity:true,color:'#cc785c',icon:'lock',created_at:new Date().toISOString(),updated_at:new Date().toISOString()}]))
  await page.goto('/')
  await page.getByRole('tab',{name:'Visuals',exact:true}).click()
  const allocation=page.locator('article.visual-intelligence-card').filter({has:page.getByRole('heading',{name:'Liquid capital allocation',exact:true})})
  await allocation.scrollIntoViewIfNeeded()
  await expect(allocation.locator('.rr-visual-placeholder')).toHaveCount(0)
  await allocation.locator('summary').click()
  await expect(allocation.getByRole('link',{name:/View protected savings/})).toBeVisible()
  expect(await allocation.locator('.rr-composition-arc').count()).toBe(1)
  await expect(allocation).not.toContainText('8,76,54,321')
  await expect(allocation).not.toContainText('Private reserve')
  await page.keyboard.press('p')
  expect(await allocation.locator('svg,canvas,title').count()).toBe(0)
})

test('forma dashboard: failed ranges are unavailable, never stale or fake zero, and retry restores data',async({page})=>{
  await installSyntheticBackend(page,'light')
  await page.emulateMedia({reducedMotion:'reduce'})
  let fail=false,replacement=false
  await page.route('**/rest/v1/transactions?*',async route=>{
    if(fail){await fulfillJson(route,{message:'isolated failure'},500);return}
    if(replacement){await fulfillJson(route,[{...syntheticTransactions[0],amount:99000,fee_amount:0,from_account_id:null,to_account_id:syntheticAccountId}]);return}
    await route.fallback()
  })
  await page.goto('/')
  await page.getByRole('tab',{name:'Visuals',exact:true}).click()
  const grid=page.locator('.visual-intelligence-grid')
  await expect(grid).toHaveAttribute('data-range-loading','false')
  await expect(grid.locator('.cash-flow-summary-income')).toContainText(formatINR(50000,0))
  fail=true
  await page.getByLabel('From date',{exact:true}).fill('2023-10-20')
  await expect(grid.getByRole('alert')).toContainText('Could not load this date range')
  await expect(grid.locator('.cash-flow-summary-income')).toContainText('Unavailable')
  expect(await grid.locator('.rr-visual-body svg,.rr-visual-body canvas').count()).toBe(0)
  expect(await grid.getByRole('link',{name:/Open source report/}).count()).toBe(0)
  await page.getByRole('button',{name:/Explore your cash flow/}).click()
  await expect(page.locator('.rr-analysis-grid')).toHaveCount(0)
  await page.getByRole('tab',{name:'Data',exact:true}).click()
  const cash=page.locator('.dashboard-cash-flow-card')
  await expect(cash.locator('.cash-flow-summary-income')).toContainText('Unavailable')
  expect(await cash.locator('table').count()).toBe(0)
  fail=false;replacement=true
  await cash.getByRole('button',{name:'Retry range',exact:true}).click()
  await expect(cash.locator('.cash-flow-summary-income')).toContainText(formatINR(99000,0))
  await expect(cash.locator('table')).toBeVisible()
})

test('forma dashboard: native entrances wait for the chart body to become visible',async({page})=>{
  await installSyntheticBackend(page,'light')
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.goto('/')
  await page.getByRole('tab',{name:'Visuals',exact:true}).click()
  const allocation=page.locator('article.visual-intelligence-card').filter({has:page.getByRole('heading',{name:'Liquid capital allocation',exact:true})})
  const body=allocation.locator('.rr-visual-body')
  await body.evaluate(el=>{document.documentElement.style.scrollBehavior='auto';window.scrollBy(0,el.getBoundingClientRect().top-innerHeight-100)})
  await page.waitForTimeout(1700)
  await expect(body.locator('.rr-visual-placeholder')).toHaveCount(1)
  expect(await body.locator('.rr-composition-arc').count()).toBe(0)
  await body.scrollIntoViewIfNeeded()
  await expect(body.locator('.rr-composition-arc')).toHaveCount(1)
  await expect.poll(()=>body.evaluate(el=>el.getAnimations({subtree:true}).some(a=>a.playState==='running'&&a.currentTime!==null&&Number(a.currentTime)<950))).toBe(true)
  expect(await body.locator('[data-rr-motion]').count()).toBe(0)
})


test('smooth ranges: cached presets react on touch without refetching financial summaries', async ({ page }) => {
  const evidence = await installSyntheticBackend(page, 'light')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await page.getByRole('tab', { name: 'Visuals', exact: true }).click()
  const grid = page.locator('.visual-intelligence-grid')
  await page.locator('.dashboard-visual-range-nav').getByRole('button', { name: 'This year', exact: true }).click()
  await expect(grid).toHaveAttribute('data-range-loading', 'false', { timeout: 20000 })
  let rangeRequests = 0, summaryRequests = 0
  page.on('request', request => { if (/\/rest\/v1\/(accounts|account_balances|recurring_emis|chittis|account_members)\?/.test(request.url())) summaryRequests++ })
  await page.route('**/rest/v1/transactions?*', async route => {
    const url = new URL(route.request().url())
    if (url.searchParams.has('created_at')) { rangeRequests++; await fulfillJson(route, { message: 'Cache must serve this preset' }, 500) }
    else await route.fallback()
  })
  for (const view of ['Visuals', 'Data']) {
    await page.getByRole('tab', { name: view, exact: true }).click()
    const nav = view === 'Visuals' ? page.locator('.dashboard-visual-range-nav') : page.locator('.dashboard-cash-flow-card [aria-label="Quick date ranges"]')
    for (const name of ['7 days', '30 days', 'This month', 'This year']) {
      const button = nav.getByRole('button', { name, exact: true })
      await button.dispatchEvent('pointerdown', { pointerType: 'touch', isPrimary: true, button: 0 })
      await expect(button).toHaveAttribute('aria-pressed', 'true')
      if (view === 'Visuals') await expect(grid).toHaveAttribute('data-range-loading', 'false')
      await expect(page.getByRole('alert').filter({ hasText: 'Could not load this date range' })).toHaveCount(0)
    }
  }
  expect(rangeRequests).toBe(0)
  expect(summaryRequests).toBe(0)
  expect(evidence.tableMutations).toEqual([])
})

test('smooth visuals: direct slice interaction and trend hover reveal animated details', async ({ page }) => {
  await installSyntheticBackend(page, 'light')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  const trend = page.locator('.rr-flow-plot svg')
  await expect(trend).toBeVisible({ timeout: 15000 })
  await trend.hover({ position: { x: 80, y: 50 } })
  await expect(page.locator('.rr-flow-tooltip')).toHaveClass(/is-visible/)
  await expect(page.locator('.rr-flow-tooltip')).toContainText('Income')
  await page.getByRole('tab', { name: 'Visuals', exact: true }).click()
  const allocation = page.locator('article.visual-intelligence-card').filter({ has: page.getByRole('heading', { name: 'Liquid capital allocation', exact: true }) })
  await allocation.scrollIntoViewIfNeeded()
  const arc = allocation.locator('.rr-composition-arc').first()
  await expect(arc).toBeVisible()
  await arc.focus()
  await expect(allocation.locator('.rr-chart-tooltip')).toHaveClass(/is-visible/)
  await expect(allocation.locator('.rr-chart-tooltip')).toContainText('Checking / bank')
  await arc.press('Enter')
  await expect(arc).toHaveAttribute('aria-pressed', 'true')
  expect(await arc.evaluate(el => getComputedStyle(el).transitionDuration)).not.toBe('0s')
})


test('smooth layout: schedules spans the ledger width in Flow and Saving Pace', async ({ page }) => {
  await installSyntheticBackend(page, 'light')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.route('**/rest/v1/accounts?*', route => fulfillJson(route, Array.from({ length: 12 }, (_, i) => ({ id: syntheticAccountId.slice(0, -2) + String(i).padStart(2, '0'), owner_id: syntheticUserId, name: 'Synthetic account ' + i, type: 'bank', credit_limit: 0 }))))
  await page.route('**/rest/v1/savings_vaults?*', route => fulfillJson(route, [{ current_balance: 0, user_id: syntheticUserId, id: 'fixture-goal', name: 'Synthetic home reserve', target_amount: 120000, target_date: '2027-12-01', created_at: '2026-01-01' }]))
  await page.route('**/rest/v1/chittis?*', route => fulfillJson(route, Array.from({ length: 12 }, (_, i) => ({ id: 'fixture-chitti-' + i, owner_id: syntheticUserId, name: 'Synthetic Chitti ' + i, monthly_installment: 5000 + i * 1000, start_date: '2025-01-01', duration_months: 48, months_paid: 12, payout_received: 0, received_month_number: null, status: 'ACTIVE' }))))
  await page.goto('/')
  const pace = page.getByRole('button', { name: 'Saving Pace', exact: true })
  await expect(pace).toBeVisible({ timeout: 15000 })
  const geometry = () => page.evaluate(() => {
    const rect = (s: string) => { const r = document.querySelector(s)!.getBoundingClientRect(); return { x: r.x, top: r.top + scrollY, bottom: r.bottom + scrollY, width: r.width, height: r.height } }
    return { hero: rect('.ed-networth'), cash: rect('.dashboard-cash-flow-card'), accounts: rect('.dashboard-accounts-card'), ledger: rect('.dashboard-ledger-layout'), recent: rect('.dashboard-ledger-primary > :last-child'), exposure: rect('.dashboard-ledger-side'), schedules: rect('.dashboard-schedules-card') }
  })
  await expect.poll(async () => { const r = await geometry(); return Math.abs(r.schedules.top - Math.max(r.recent.bottom, r.exposure.bottom) - 16) }).toBeLessThan(3)
  const flow = await geometry()
  expect(Math.abs(flow.schedules.x - flow.ledger.x)).toBeLessThan(2)
  expect(Math.abs(flow.schedules.width - flow.ledger.width)).toBeLessThan(2)
  const entries = page.locator('.dashboard-schedule-entry')
  await expect(entries).toHaveCount(8)
  const columns = await entries.evaluateAll(elements => elements.slice(0, 2).map(el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y } }))
  expect(Math.abs(columns[0].y - columns[1].y)).toBeLessThan(2)
  expect(columns[1].x).toBeGreaterThan(columns[0].x + 100)
  expect(flow.cash.height).toBe(650)
  expect(flow.accounts.height).toBe(650)
  expect(flow.recent.height).toBe(420)
  expect(flow.exposure.height).toBe(420)
  await page.screenshot({ path: '.qa-checkpoints/fixed-middle-rows-flow.png', fullPage: true })
  await pace.click()
  await expect.poll(async () => { const r = await geometry(); return Math.abs(r.schedules.top - Math.max(r.recent.bottom, r.exposure.bottom) - 16) }).toBeLessThan(3)
  const r = await geometry()
  expect(Math.abs(r.schedules.x - r.ledger.x)).toBeLessThan(2)
  expect(Math.abs(r.schedules.width - r.ledger.width)).toBeLessThan(2)
  expect(r.cash.height).toBe(flow.cash.height)
  expect(r.recent.top).toBe(flow.recent.top)
  expect(r.schedules.top).toBe(flow.schedules.top)
  expect(r.schedules.height).toBe(flow.schedules.height)
  expect(r.hero.height).toBe(flow.hero.height)
  await page.locator('[aria-label="Account filters"]').getByRole('tab', { name: 'Credit & loans', exact: true }).click()
  await page.locator('[aria-label="Transaction filters"]').getByRole('tab', { name: 'Transfers', exact: true }).click()
  const empty = await geometry()
  expect(empty.accounts.height).toBe(flow.accounts.height)
  expect(empty.recent.height).toBe(flow.recent.height)
  expect(empty.schedules.top).toBe(flow.schedules.top)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: '.qa-checkpoints/fixed-middle-rows-saving-empty.png', fullPage: true })
  for (const scroll of await page.locator('.dashboard-card-scroll').all()) {
    await expect(scroll).toHaveCSS('overscroll-behavior-y', 'auto')
    expect(await scroll.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  }
  const regions = await page.locator('.dashboard-ledger-layout > .dashboard-ledger-stack').evaluateAll(stacks => stacks.flatMap(stack => Array.from(stack.querySelectorAll('.dashboard-card-scroll')).map(el => {
    const card = el.closest('section')!, r = el.getBoundingClientRect(), c = card.getBoundingClientRect()
    return { bottom: r.bottom, cardBottom: c.bottom }
  })))
  for (const region of regions) expect(region.bottom).toBeLessThanOrEqual(region.cardBottom - 10)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(async () => (await geometry()).cash.height).not.toBe(650)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
})

test('smooth motion: Data trend interpolates through intermediate shapes on cached range changes', async ({ page }) => {
  await installSyntheticBackend(page, 'light')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.route('**/rest/v1/transactions?*', route => fulfillJson(route, [...syntheticTransactions, { ...syntheticTransactions[0], id: 'older-expense', amount: 20000, created_at: new Date(Date.now() - 20 * 86400000).toISOString() }]))
  await page.goto('/')
  const card = page.locator('.dashboard-cash-flow-card')
  await card.getByRole('button', { name: 'This year', exact: true }).click()
  await expect(card.locator('tbody tr')).toHaveCount(new Date().getMonth() + 1)
  await card.locator('.rr-flow-plot').scrollIntoViewIfNeeded()
  await page.waitForTimeout(850)
  await card.getByRole('button', { name: '7 days', exact: true }).click()
  await expect(card.locator('tbody tr')).toHaveCount(7)
  const samples = await page.evaluate(async () => {
    const paths: string[] = [], start = performance.now()
    while (performance.now() - start < 950) {
      paths.push(document.querySelector('.rr-flow-income .rr-flow-line')?.getAttribute('d') || '')
      await new Promise(requestAnimationFrame)
    }
    return paths
  })
  expect(new Set(samples).size).toBeGreaterThan(2)
  expect(samples.at(-1)).not.toBe(samples[0])
  await page.getByRole('tab', { name: 'Visuals', exact: true }).click()
  const gaugeCard = page.locator('article.visual-intelligence-card').filter({ has: page.getByRole('heading', { name: 'Savings rate', exact: true }) })
  await gaugeCard.scrollIntoViewIfNeeded()
  const gauge = gaugeCard.locator('.rr-segmented-gauge')
  await expect(gauge).toBeVisible({ timeout: 15000 })
  await gauge.evaluate(el => el.scrollIntoView({ block: 'center' }))
  await page.waitForTimeout(850)
  console.log('gaugeBefore', await gauge.evaluate(el => ({ top: el.getBoundingClientRect().top, bottom: el.getBoundingClientRect().bottom, hidden: document.hidden, reading: el.querySelector('.rr-gauge-reading')?.textContent })))
  await page.locator('.dashboard-visual-range-nav').getByRole('button', { name: 'This year', exact: true }).evaluate(el => (el as HTMLElement).click())
  const gaugeSamples = await page.evaluate(async () => {
    const readings: string[] = [], start = performance.now()
    while (performance.now() - start < 950) {
      readings.push(Array.from(document.querySelectorAll('.rr-gauge-segment')).map(el => (el as SVGElement).style.opacity).join(','))
      await new Promise(requestAnimationFrame)
    }
    return readings
  })
  console.log('gaugeAfter', await gauge.evaluate(el => ({ top: el.getBoundingClientRect().top, bottom: el.getBoundingClientRect().bottom, reading: el.querySelector('.rr-gauge-reading')?.textContent })), {distinct: new Set(gaugeSamples).size})
  expect(new Set(gaugeSamples).size).toBeGreaterThan(2)
  expect(gaugeSamples.at(-1)).not.toBe(gaugeSamples[0])

})


for (const theme of ['light', 'dark'] as const) test('daily counts: hidden scrollbar and waterfall-matched height in ' + theme, async ({ page }) => {
  const evidence = await installSyntheticBackend(page, theme)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1440, height: 1000 })
  const days = Array.from({ length: 365 }, (_, i) => ({ ...syntheticTransactions[0], id: 'daily-fit-' + i, amount: 100 + i, created_at: new Date(Date.now() - i * 86400000).toISOString(), category_id: 'daily-category-' + (i < 30 ? 0 : i % 6) }))
  await page.route('**/rest/v1/transactions?*', route => fulfillJson(route, days))
  await page.route('**/rest/v1/transaction_categories?*', route => fulfillJson(route, Array.from({ length: 6 }, (_, i) => ({ id: 'daily-category-' + i, name: 'Daily count category ' + i }))))
  await page.goto('/')
  await page.getByRole('tab', { name: 'Visuals', exact: true }).click()
  const indiaDate = (daysAgo: number) => new Date(Date.now() - daysAgo * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  const start = indiaDate(364)
  await page.getByLabel('From date', { exact: true }).fill(start)
  await expect(page.locator('.visual-intelligence-grid')).toHaveAttribute('data-range-loading', 'false')
  await page.getByRole('button', { name: /Explore your cash flow/ }).click()
  const waterfall = page.locator('.rr-analysis-waterfall-card'), activity = page.locator('.rr-analysis-activity-card')
  await waterfall.scrollIntoViewIfNeeded()
  await expect(waterfall.locator('.rr-visual-placeholder')).toHaveCount(0)
  await activity.scrollIntoViewIfNeeded()
  await expect(activity.locator('.rr-activity-grid button')).toHaveCount(365)
  const peerHeight = await waterfall.evaluate(el => el.getBoundingClientRect().height)
  await activity.getByText('Daily counts', { exact: true }).click()
  const region = activity.getByRole('region', { name: 'Daily transaction counts' })
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 })
    await activity.scrollIntoViewIfNeeded()
    await expect.poll(() => page.evaluate(() => {
      const peer = document.querySelector('.rr-analysis-waterfall-card')!.getBoundingClientRect(), card = document.querySelector('.rr-analysis-activity-card')!.getBoundingClientRect()
      return Math.abs(peer.height - card.height)
    })).toBeLessThan(2)
    await expect.poll(() => region.evaluate(el => {
      const card = el.closest('article')!, style = getComputedStyle(card)
      return Math.abs(card.getBoundingClientRect().bottom - parseFloat(style.paddingBottom) - parseFloat(style.borderBottomWidth) - el.getBoundingClientRect().bottom)
    })).toBeLessThan(3)
    await expect(region).toHaveCSS('scrollbar-width', 'none')
    await expect(region).toHaveCSS('overflow-y', 'auto')
    await expect(region).toHaveCSS('overscroll-behavior-y', 'auto')
    expect(await region.evaluate(el => getComputedStyle(el, '::-webkit-scrollbar').display)).toBe('none')
    expect(await region.evaluate(el => el.scrollHeight > el.clientHeight && el.clientHeight > 50)).toBe(true)
    await region.evaluate(el => { el.scrollTop = 0 })
    await region.focus()
    await page.keyboard.press('PageDown')
    await expect.poll(() => region.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
    await activity.screenshot({ path: '.qa-checkpoints/daily-counts-' + theme + '-' + width + '.png' })
  }
  await page.setViewportSize({ width: 1440, height: 1000 })
  const shorter = indiaDate(6)
  await page.getByLabel('From date', { exact: true }).fill(shorter)
  await activity.scrollIntoViewIfNeeded()
  await expect(activity.locator('.rr-activity-grid button')).toHaveCount(7)
  await expect.poll(() => waterfall.evaluate(el => el.getBoundingClientRect().height)).toBeLessThan(peerHeight)
  await expect.poll(() => page.evaluate(() => Math.abs(document.querySelector('.rr-analysis-waterfall-card')!.getBoundingClientRect().height - document.querySelector('.rr-analysis-activity-card')!.getBoundingClientRect().height))).toBeLessThan(2)
  expect(evidence.tableMutations).toEqual([])
})

for (const theme of ['light', 'dark'] as const) {
  test(`simplified account entry: responsive essentials and optional details in ${theme}`, async ({ page }) => {
    const evidence = await installSyntheticBackend(page, theme)
    await page.goto('/accounts')
    await page.getByRole('button', { name: /Add Account/ }).click()
    const modal = page.getByRole('dialog', { name: 'Add New Account' })
    for (const size of [{width:1440,height:900},{width:1024,height:768},{width:390,height:852},{width:320,height:568}]) {
      await page.setViewportSize(size)
      await modal.getByRole('button', {name:'Liquid',exact:true}).click()
      await expect(modal.getByLabel('Bank / issuer')).not.toBeVisible()
      await expect(modal.getByLabel('Last 4 digits')).not.toBeVisible()
      await expect(modal.getByLabel('Notes',{exact:true})).not.toBeVisible()
      for (const credit of [false,true]) {
        if (credit) await modal.getByRole('button', {name:'Credit line',exact:true}).click()
        await expectModalSwitcherEven(modal.getByRole('group',{name:'Account family'}))
        await expect.poll(()=>modal.evaluate(el=>el.getAnimations({subtree:true}).filter(a=>a.playState==='running').length),{timeout:2500}).toBe(0)
        await expect.poll(async()=>modal.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true)
        const geometry=await modal.evaluate(el=>{
          const box=el.getBoundingClientRect(), body=el.querySelector('form')!, action=el.querySelector('footer')!.getBoundingClientRect()
          return {top:box.top,bottom:box.bottom,width:box.width,scroll:body.scrollHeight-body.clientHeight,actionBottom:action.bottom}
        })
        expect(geometry.top).toBeGreaterThanOrEqual(0)
        expect(geometry.bottom).toBeLessThanOrEqual(size.height-(size.width<768?88:0))
        expect(geometry.actionBottom).toBeLessThanOrEqual(geometry.bottom+1)
        if(size.width>=390) expect(geometry.scroll).toBeLessThanOrEqual(1)
        if(size.width>=768) expect(geometry.width).toBeGreaterThan(700)
        await page.screenshot({path:`.qa-checkpoints/account-simple-${theme}-${size.width}-${credit?'credit':'bank'}.png`})
      }
      await modal.locator('summary').click()
      await expect(modal.getByLabel('Bank / issuer')).toBeVisible()
      await modal.getByLabel('Last 4 digits').fill('12ab')
      await expect(modal.getByLabel('Last 4 digits')).toHaveValue('12')
      // A pasted number keeps its digits even when it is longer than the box.
      await modal.getByLabel('Last 4 digits').fill('XXXX 1234')
      await expect(modal.getByLabel('Last 4 digits')).toHaveValue('1234')
      await expect.poll(()=>modal.evaluate(el=>{const form=el.querySelector('form')!;return form.scrollWidth-form.clientWidth}),{timeout:1500}).toBeLessThanOrEqual(1)
      await expect.poll(()=>modal.evaluate(el=>el.getAnimations({subtree:true}).filter(a=>a.playState==='running').length),{timeout:2500}).toBe(0)
      const expanded=await modal.evaluate(el=>{const form=el.querySelector('form')!;return {scroll:form.scrollHeight-form.clientHeight,horizontal:form.scrollWidth-form.clientWidth}})
      expect(expanded.horizontal).toBeLessThanOrEqual(1)
      if(size.width===1440) expect(expanded.scroll).toBeLessThanOrEqual(1)
      if(size.width<640) expect(expanded.scroll).toBeGreaterThan(0)
      await expect(modal.getByRole('button',{name:'Create Account',exact:true})).toBeInViewport()
      await page.screenshot({path:`.qa-checkpoints/account-optional-${theme}-${size.width}.png`})
      await modal.locator('summary').click()
    }
    expect(evidence.tableMutations).toEqual([])
    expect(evidence.unexpectedRpcs).toEqual([])
    expect(evidence.unexpectedOrigins).toEqual([])
  })
}

test('simplified account entry: one sharing dropdown preserves individual, existing pool and linked-card writes', async ({ page }) => {
  await installSyntheticBackend(page)
  await page.setViewportSize({width:1440,height:900})
  const poolId='10000000-0000-4000-a000-000000000071'
  const newPoolId='10000000-0000-4000-a000-000000000072'
  const writes:Array<{table:string;method:string;body:Record<string,unknown>}>=[]
  await page.route(`${backendOrigin}/rest/v1/shared_credit_limit_groups**`,async route=>{
    if(route.request().method()==='GET') return fulfillJson(route,[{id:poolId,name:'Family pool',credit_limit:150000,owner_id:syntheticUserId}])
    writes.push({table:'groups',method:route.request().method(),body:route.request().postDataJSON()})
    await fulfillJson(route,{id:newPoolId},201)
  })
  await page.route(`${backendOrigin}/rest/v1/accounts**`,async route=>{
    if(route.request().method()==='GET') return fulfillJson(route,[
      {id:syntheticCardAccountId,name:'Existing solo card',type:'credit_card',credit_limit:50000,credit_limit_group_id:null,owner_id:syntheticUserId},
      {id:syntheticAccountId,name:'Synthetic bank',type:'bank',owner_id:syntheticUserId},
    ])
    writes.push({table:'accounts',method:route.request().method(),body:route.request().postDataJSON()})
    await fulfillJson(route,[],201)
  })
  await page.goto('/accounts')
  for (const choice of ['individual','pool','card','liquid'] as const) {
    await page.getByRole('button',{name:/Add Account/}).click()
    const modal=page.getByRole('dialog',{name:'Add New Account'})
    await modal.getByRole('button',{name:'Credit line',exact:true}).click()
    await expect(modal.getByLabel('Credit limit sharing')).toContainText('Existing solo card')
    await expect(modal.getByLabel('Credit limit sharing')).toContainText('Family pool')
    await expect(modal.locator('select:visible')).toHaveCount(2)
    await modal.getByLabel('Account name',{exact:true}).fill(`Synthetic ${choice}`)
    await modal.getByLabel('Credit limit',{exact:true}).fill('75000')
    if(choice==='pool'||choice==='liquid') {
      await modal.getByLabel('Credit limit sharing').selectOption(`group:${poolId}`)
      await expect(modal.getByLabel('Shared limit',{exact:true})).toHaveValue('150000')
      await expect(modal.getByLabel('Shared limit',{exact:true})).toHaveAttribute('readonly','')
    }
    if(choice==='card') await modal.getByLabel('Credit limit sharing').selectOption(`card:${syntheticCardAccountId}`)
    if(choice==='liquid') await modal.getByRole('button',{name:'Liquid',exact:true}).click()
    await modal.getByRole('button',{name:'Create Account',exact:true}).click()
    await expect(modal).not.toBeVisible()
  }
  const inserts=writes.filter(write=>write.table==='accounts'&&write.method==='POST')
  expect(inserts).toHaveLength(4)
  expect(inserts[0].body).toMatchObject({type:'credit_card',credit_limit:75000,credit_limit_group_id:null,institution:null,last_four:null,notes:null})
  expect(inserts[1].body).toMatchObject({type:'credit_card',credit_limit:150000,credit_limit_group_id:poolId})
  expect(inserts[2].body).toMatchObject({type:'credit_card',credit_limit:75000,credit_limit_group_id:newPoolId})
  expect(inserts[3].body).toMatchObject({type:'bank',credit_limit:0,credit_limit_group_id:null})
  expect(writes.filter(write=>write.table==='groups')).toEqual([{table:'groups',method:'POST',body:{owner_id:syntheticUserId,name:'Synthetic card',credit_limit:75000}}])
  expect(writes.filter(write=>write.method==='PATCH')).toEqual([{table:'accounts',method:'PATCH',body:{credit_limit_group_id:newPoolId,credit_limit:75000}}])
})

for (const theme of ['light','dark'] as const) test(`compact account editor: shared style and responsive disclosure in ${theme}`, async ({page})=>{
  const evidence=await installSyntheticBackend(page,theme,false,true)
  await page.goto('/accounts')
  for(const size of [{width:1440,height:900},{width:1024,height:768},{width:390,height:852},{width:320,height:568}]) {
    await page.setViewportSize(size)
    for(const card of [false,true]) {
      await page.getByRole('button',{name:card?'Edit Synthetic Visa card':'Edit Synthetic primary bank',exact:true}).click()
      const modal=page.getByRole('dialog',{name:'Edit account'})
      await expect(modal.getByLabel('Account type',{exact:true})).toBeDisabled()
      await expect(modal.getByRole('button',{name:'Save account',exact:true})).toBeEnabled()
      await expect(modal.getByLabel('Bank / issuer')).not.toBeVisible()
      await expect(modal.getByLabel('Notes',{exact:true})).not.toBeVisible()
      await expect(modal.getByLabel('Joint Account',{exact:true})).not.toBeVisible()
      if(card) await expect(modal.locator('select:visible')).toHaveCount(2)
      await expect.poll(()=>modal.evaluate(el=>el.getAnimations({subtree:true}).filter(a=>a.playState==='running').length),{timeout:2500}).toBe(0)
      const geometry=await modal.evaluate(el=>{
        const box=el.getBoundingClientRect(),form=el.querySelector('form')!,footer=el.querySelector('footer')!.getBoundingClientRect()
        return {top:box.top,bottom:box.bottom,width:box.width,bodyScroll:form.scrollHeight-form.clientHeight,horizontal:el.scrollWidth-el.clientWidth,footerBottom:footer.bottom,locked:document.body.style.overflow}
      })
      expect(geometry.top).toBeGreaterThanOrEqual(0)
      expect(geometry.bottom).toBeLessThanOrEqual(size.height-(size.width<768?88:0))
      expect(geometry.footerBottom).toBeLessThanOrEqual(geometry.bottom+1)
      expect(geometry.horizontal).toBeLessThanOrEqual(1)
      expect(geometry.locked).toBe('hidden')
      if(size.width>=768) expect(geometry.width).toBeGreaterThan(700)
      if(size.width>=390) expect(geometry.bodyScroll).toBeLessThanOrEqual(1)
      await page.screenshot({path:`.qa-checkpoints/edit-account-${theme}-${size.width}-${card?'credit':'bank'}.png`})
      await modal.getByText('Optional details',{exact:true}).click()
      await expect(modal.getByLabel('Bank / issuer')).toBeVisible()
      await expect(modal.getByLabel('Last 4 digits (optional)')).toBeVisible()
      await expect(modal.getByLabel('Statement day')).toBeVisible()
      await expect(modal.getByRole('button',{name:'Save account',exact:true})).toBeInViewport()
      expect(await modal.locator('form').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1)
      await page.screenshot({path:`.qa-checkpoints/edit-account-expanded-${theme}-${size.width}-${card?'credit':'bank'}.png`})
      await modal.getByRole('button',{name:'Close',exact:true}).click()
      await expect(modal).not.toBeVisible()
    }
  }
  expect(evidence.tableMutations).toEqual([])
  expect(evidence.unexpectedRpcs).toEqual([])
  expect(evidence.unexpectedOrigins).toEqual([])
})

test('compact account editor: credit sharing, ownership selection and history safeguards retain RPC semantics',async({page})=>{
  await installSyntheticBackend(page,'light',false,true)
  const groupId='10000000-0000-4000-a000-000000000061',newGroupId='10000000-0000-4000-a000-000000000062',otherId='10000000-0000-4000-a000-000000000063'
  const writes:Array<{table:string;method:string;body:Record<string,unknown>|null}>=[]
  const updates:Array<Record<string,unknown>>=[]
  let rejectUpdate=false
  await page.route(`${backendOrigin}/rest/v1/shared_credit_limit_groups**`,async route=>{
    if(route.request().method()==='GET') return fulfillJson(route,[{id:groupId,name:'Family pool',credit_limit:150000,owner_id:syntheticUserId}])
    writes.push({table:'groups',method:route.request().method(),body:route.request().postData() ? route.request().postDataJSON() : null})
    await fulfillJson(route,route.request().method()==='POST'?{id:newGroupId}:[],201)
  })
  await page.route(`${backendOrigin}/rest/v1/accounts**`,async route=>{
    const rows=[{id:syntheticCardAccountId,owner_id:syntheticUserId,name:'Synthetic Visa card',type:'credit_card',credit_limit:50000,opening_balance:0,opening_date:'2026-01-01'},
      {id:otherId,owner_id:syntheticUserId,name:'Other solo card',type:'credit_card',credit_limit:75000,credit_limit_group_id:null}]
    const excluded=new URL(route.request().url()).searchParams.get('id')?.replace('neq.','')
    await fulfillJson(route,rows.filter(row=>row.id!==excluded))
  })
  await page.route(`${backendOrigin}/rest/v1/rpc/update_account_profile_and_adjustment_with_secondary_owner`,async route=>{
    updates.push(route.request().postDataJSON())
    await fulfillJson(route,rejectUpdate?{message:'Synthetic update rejected'}:null,rejectUpdate?400:200)
  })
  await page.goto('/accounts')
  for(const choice of ['pool','card','failed-card'] as const){
    await page.getByRole('button',{name:'Edit Synthetic Visa card',exact:true}).click()
    const modal=page.getByRole('dialog',{name:'Edit account'})
    await expect(modal.getByRole('button',{name:'Save account',exact:true})).toBeEnabled()
    await modal.getByRole('button',{name:'Delete account',exact:true}).click()
    await expect(modal.locator('.account-edit-confirm-delete')).toBeDisabled()
    await modal.getByLabel('Type the account name to confirm').fill('Synthetic Visa')
    await expect(modal.locator('.account-edit-confirm-delete')).toBeDisabled()
    await modal.getByRole('button',{name:'Cancel',exact:true}).click()
    await expect(modal.getByLabel('Account type',{exact:true})).toBeDisabled()
    await expect(modal.getByLabel('Credit limit sharing')).toContainText('Other solo card')
    await modal.getByLabel('Credit limit sharing').selectOption(choice==='pool'?`group:${groupId}`:`card:${otherId}`)
    if(choice==='pool') await expect(modal.getByLabel('Credit limit',{exact:true})).toHaveValue('150000')
    await modal.getByLabel('Credit limit',{exact:true}).fill('160000')
    if(choice==='card'){
      await modal.getByText('Ownership & access',{exact:false}).click()
      await modal.getByLabel('Joint Account',{exact:true}).check()
      await modal.getByLabel('Search registered co-owner').fill('synthetic')
      await modal.getByRole('button',{name:/Synthetic Customer/}).click()
    }
    rejectUpdate=choice==='failed-card'
    if(rejectUpdate) page.once('dialog',dialog=>dialog.accept())
    await modal.getByRole('button',{name:'Save account',exact:true}).click()
    if(rejectUpdate){
      await expect.poll(()=>writes.filter(write=>write.method==='DELETE').length).toBe(1)
      await expect(modal).toBeVisible()
      page.once('dialog',dialog=>dialog.accept())
      await modal.getByRole('button',{name:'Close',exact:true}).click()
    } else await expect(modal).not.toBeVisible()
  }
  expect(updates[0]).toMatchObject({p_credit_limit_group_id:groupId,p_credit_limit:160000,p_link_credit_account_id:null,p_opening_balance:0,p_opening_date:'2026-01-01'})
  expect(updates[1]).toMatchObject({p_credit_limit_group_id:newGroupId,p_credit_limit:160000,p_link_credit_account_id:otherId,p_secondary_owner_id:syntheticSearchProfileId})
  expect(writes.filter(write=>write.method==='POST')).toHaveLength(2)
  expect(writes.filter(write=>write.method==='DELETE')).toHaveLength(1)
})

for(const width of [1366,390]) test(`unified savings: legacy navigation, deadlines and private lazy planning history ${width}`,async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});await page.setViewportSize({width,height:width===390?844:768})
  const {evidence,rows,calls}=await installVaultDetailFixtures(page,'light',0)
  Object.assign(rows[0],{legacy_goal_id:'30000000-0000-4000-a000-000000000095',target_date:'2027-12-31',current_balance:0})
  let historyReads=0
  await page.route(`${backendOrigin}/rest/v1/rpc/list_savings_planning_history**`,async route=>{
    historyReads++;expect(route.request().postDataJSON()).toEqual({p_vault_id:rows[0].id})
    await fulfillJson(route,[{id:'planning-1',amount:321.45,contributed_on:'2026-01-15',note:'Original planning note'}])
  })
  await page.goto('/savings-goals');await expect(page).toHaveURL('/vaults')
  await expect(page.getByRole('heading',{name:'Savings',exact:true})).toBeVisible()
  await expect(page.locator('article').first()).toContainText('31 Dec 2027')
  await expect(page.locator('article').first().getByRole('button',{name:'Delete empty vault',exact:true})).toHaveCount(0)
  await page.getByRole('link',{name:'Open Emergency reserve',exact:true}).click()
  await expect(page.locator('.vault-detail-page')).toBeVisible()
  expect(historyReads).toBe(0)
  await expect(page.getByRole('button',{name:'Delete empty vault',exact:true})).toHaveCount(0)
  await page.getByRole('button',{name:/Earlier planning history/}).click()
  await expect(page.getByText('Original planning note',{exact:true})).toBeVisible()
  expect(historyReads).toBe(1)
  await expect(page.getByLabel('Vault value hidden')).not.toHaveCount(0)
  expect(await page.locator('.vault-detail-page').innerText()).not.toContain('321.45')
  await page.getByRole('button',{name:'Reveal vault balance',exact:true}).click()
  await expect(page.getByText(/321.45/)).toBeVisible()
  await expect(page.getByLabel('Vault balance revealed')).toContainText('0.00')
  await page.getByRole('button',{name:'Edit vault details',exact:true}).click()
  const editor=page.getByRole('dialog',{name:'Edit savings vault',exact:true})
  await expect(editor.getByLabel('Target date (optional)',{exact:true})).toHaveValue('2027-12-31')
  await editor.getByRole('button',{name:'Cancel edit',exact:true}).click()
  expect(calls).toEqual([]);expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})
test('global inputs: calendar includes exact min/max days and enforces bounds',async({page})=>{
  const {rows,evidence}=await installVaultDetailFixtures(page)
  await page.goto(`/vaults/${rows[0].id}`)
  const from=page.getByLabel('From',{exact:true}),to=page.getByLabel('To',{exact:true})
  await from.fill('2026-10-01');await to.fill('2026-10-15')
  await from.locator('..').getByRole('button',{name:'Open calendar',exact:true}).click()
  const calendar=page.getByRole('dialog',{name:'Choose date',exact:true})
  await expect(calendar.locator('.rdp-day_button').filter({hasText:/^15$/}).first()).toBeEnabled()
  await expect(calendar.locator('.rdp-day_button').filter({hasText:/^16$/}).first()).toBeDisabled()
  await calendar.getByRole('button',{name:'Cancel',exact:true}).click()
  await to.locator('..').getByRole('button',{name:'Open calendar',exact:true}).click()
  await expect(calendar.locator('.rdp-day_button').filter({hasText:/^1$/}).first()).toBeEnabled()
  await calendar.locator('.rdp-day_button').filter({hasText:/^1$/}).first().click()
  await expect(to).toHaveValue('2026-10-01')
  expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([])
})

for(const width of [1366,390]) test(`global inputs: dashboard date icons and whole-column double-click work in both views ${width}`,async({page})=>{
 const evidence=await installSyntheticBackend(page,'light')
 await page.emulateMedia({reducedMotion:'reduce'});await page.setViewportSize({width,height:width===390?844:768})
 await page.goto('/')
 for(const view of ['Data','Visuals']){
  await page.getByRole('tab',{name:view,exact:true}).click()
  const column=page.getByLabel('From date',{exact:true}).locator('..').locator('..')
  await column.getByRole('button',{name:'Open calendar',exact:true}).click()
  const picker=page.getByRole('dialog',{name:'Choose date',exact:true})
  await expect(picker.locator('.rdp-day_button').first()).toBeVisible()
  await picker.getByRole('button',{name:'Cancel',exact:true}).click()
  await column.dblclick({position:{x:10,y:10}})
  await expect(picker).toBeVisible()
  await page.keyboard.press('Escape');await expect(picker).toHaveCount(0)
 }
 expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})

test('global inputs: touch double-tap opens the themed calendar from the date column',async({browser})=>{
 const context=await browser.newContext({hasTouch:true,isMobile:true,viewport:{width:390,height:844}})
 const page=await context.newPage()
 try{
  const evidence=await installSyntheticBackend(page,'light',false,true)
  await page.goto('http://127.0.0.1:5191/accounts')
  await page.locator('.app-mobile-fab').tap();await page.getByRole('button',{name:'Transaction',exact:true}).tap()
  const modal=page.getByRole('dialog',{name:'New Transaction',exact:true})
  await expect(modal).toBeVisible()
  const box=await modal.locator('.fm-date').boundingBox()
  await page.touchscreen.tap(box!.x+10,box!.y+10);await page.touchscreen.tap(box!.x+10,box!.y+10)
  const calendar=page.getByRole('dialog',{name:'Choose date',exact:true})
  await expect(calendar).toBeVisible()
  await calendar.getByRole('combobox',{name:'Choose the Month',exact:true}).tap()
  await calendar.getByRole('listbox',{name:'Months',exact:true}).getByRole('option',{name:'February',exact:true}).tap()
  await calendar.locator('.rdp-day_button').filter({hasText:/^15$/}).first().tap()
  await expect(modal.getByLabel('Occurrence date',{exact:true})).toHaveValue(/-02-15$/)
  expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([])
 }finally{await context.close()}
})

for(const theme of ['light','dark'] as const) for(const width of [1366,390,320]) test(`calendar year menu: hidden scrollbar, scrolling and keyboard selection ${theme} ${width}`,async({page})=>{
 await page.emulateMedia({reducedMotion:'reduce'});await page.setViewportSize({width,height:width===320?568:844})
 const evidence=await installSyntheticBackend(page,theme,false,true)
 await page.goto('/accounts');await page.locator(width>=768?'.app-desktop-fab':'.app-mobile-fab').click();await page.getByRole('button',{name:'Transaction',exact:true}).click()
 const transaction=page.getByRole('dialog',{name:'New Transaction',exact:true})
 await transaction.getByLabel('Occurrence date',{exact:true}).fill('2026-10-15')
 await transaction.getByRole('button',{name:'Open calendar',exact:true}).click()
 const calendar=page.getByRole('dialog',{name:'Choose date',exact:true}),year=calendar.getByRole('combobox',{name:'Choose the Year',exact:true})
 await year.click();const list=calendar.getByRole('listbox',{name:'Years',exact:true})
 await expect(list).toBeVisible()
 const metrics=await list.evaluate(el=>({scrollbar:getComputedStyle(el).scrollbarWidth,webkit:getComputedStyle(el,'::-webkit-scrollbar').display,height:el.clientHeight,content:el.scrollHeight,top:el.scrollTop,rect:el.getBoundingClientRect().toJSON()}))
 expect(metrics.scrollbar).toBe('none');expect(metrics.webkit).toBe('none');expect(metrics.content).toBeGreaterThan(metrics.height)
 expect(metrics.rect.left).toBeGreaterThanOrEqual(0);expect(metrics.rect.right).toBeLessThanOrEqual(width)
 await list.hover();await page.mouse.wheel(0,-180)
 await expect.poll(()=>list.evaluate(el=>el.scrollTop)).toBeLessThan(metrics.top)
 await list.getByRole('option',{name:'2024',exact:true}).click();await expect(list).toHaveCount(0);await expect(year).toContainText('2024')
 await year.focus();await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');await expect(year).toContainText('2025')
 await year.click();await page.keyboard.press('Escape');await expect(list).toHaveCount(0);await expect(calendar).toBeVisible();await expect(transaction).toBeVisible()
 await year.click();await calendar.getByRole('heading',{name:'Choose date',exact:true}).click();await expect(list).toHaveCount(0)
 await year.click();await calendar.screenshot({path:`.qa-checkpoints/calendar-year-no-scrollbar-${theme}-${width}.png`})
 await page.keyboard.press('Escape');await calendar.locator('.rdp-day_button').filter({hasText:/^15$/}).first().click()
 await expect(transaction.getByLabel('Occurrence date',{exact:true})).toHaveValue('2025-10-15')
 expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})

for(const theme of ['light','dark'] as const) for(const width of [1366,390,320]) test(`calendar month menu: matches year style, no scrollbar and working selection ${theme} ${width}`,async({page})=>{
 await page.emulateMedia({reducedMotion:'reduce'});await page.setViewportSize({width,height:width===320?568:844})
 const evidence=await installSyntheticBackend(page,theme,false,true)
 await page.goto('/accounts');await page.locator(width>=768?'.app-desktop-fab':'.app-mobile-fab').click();await page.getByRole('button',{name:'Transaction',exact:true}).click()
 const transaction=page.getByRole('dialog',{name:'New Transaction',exact:true})
 await transaction.getByLabel('Occurrence date',{exact:true}).fill('2026-10-15')
 await transaction.getByRole('button',{name:'Open calendar',exact:true}).click()
 const calendar=page.getByRole('dialog',{name:'Choose date',exact:true}),month=calendar.getByRole('combobox',{name:'Choose the Month',exact:true}),year=calendar.getByRole('combobox',{name:'Choose the Year',exact:true})
 await month.click();const list=calendar.getByRole('listbox',{name:'Months',exact:true})
 await expect(list.getByRole('option')).toHaveCount(12)
 const metrics=await list.evaluate(el=>({scrollbar:getComputedStyle(el).scrollbarWidth,webkit:getComputedStyle(el,'::-webkit-scrollbar').display,height:el.clientHeight,content:el.scrollHeight,top:el.scrollTop,rect:el.getBoundingClientRect().toJSON()}))
 expect(metrics.scrollbar).toBe('none');expect(metrics.webkit).toBe('none');expect(metrics.content).toBeGreaterThan(metrics.height)
 expect(metrics.rect.left).toBeGreaterThanOrEqual(0);expect(metrics.rect.right).toBeLessThanOrEqual(width)
 await list.hover();await page.mouse.wheel(0,-120);await expect.poll(()=>list.evaluate(el=>el.scrollTop)).toBeLessThan(metrics.top)
 await list.getByRole('option',{name:'March',exact:true}).click();await expect(month).toContainText('March')
 await month.focus();await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');await expect(month).toContainText('April')
 await month.focus();await page.keyboard.press('o');await page.keyboard.press('Enter');await expect(month).toContainText('October')
 await month.click();await year.click();await expect(list).toHaveCount(0);await expect(calendar.getByRole('listbox',{name:'Years',exact:true})).toBeVisible()
 await month.click();await expect(calendar.getByRole('listbox',{name:'Years',exact:true})).toHaveCount(0);await expect(list).toBeVisible()
 const style=await month.evaluate(el=>({radius:getComputedStyle(el).borderRadius,background:getComputedStyle(el).backgroundColor}))
 const yearStyle=await year.evaluate(el=>({radius:getComputedStyle(el).borderRadius,background:getComputedStyle(el).backgroundColor}))
 expect(style.radius).toEqual(yearStyle.radius)
 await calendar.screenshot({path:`.qa-checkpoints/calendar-month-matching-${theme}-${width}.png`})
 await page.keyboard.press('Escape');await expect(list).toHaveCount(0);await expect(calendar).toBeVisible()
 await calendar.locator('.rdp-day_button').filter({hasText:/^15$/}).first().click()
 await expect(transaction.getByLabel('Occurrence date',{exact:true})).toHaveValue('2026-10-15')
 expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})

for(const theme of ['light','dark'] as const) for(const width of [1366,390,320]) test(`debt account picker: universal dropdown treatment ${theme} ${width}`,async({page})=>{
 await page.setViewportSize({width,height:width===320?568:844});await page.emulateMedia({reducedMotion:'reduce'})
 const {evidence}=await installVaultTransferFixtures(page,theme)
 await page.goto('/accounts');await page.locator(width>=768?'.app-desktop-fab':'.app-mobile-fab').click()
 await page.getByRole('button',{name:width>=768?'Debt / IOU':'Add Debt / IOU',exact:true}).click()
 const modal=page.getByRole('dialog',{name:'Track P2P Debt',exact:true}),account=modal.getByLabel('Debt account',{exact:true})
 const first=account.locator('optgroup option').first();await expect(first).toBeAttached()
 const value=await first.getAttribute('value'),label=await first.innerText()
 const field=account.locator('..'),display=field.locator('.rr-select-display')
 await expect(field).toHaveClass(/rr-select/);await expect(field.locator('.debt-account-icon')).toHaveCount(0)
 await expect(display).toContainText('Choose an account')
 if(width>=768){const description=await modal.locator('#debt-description').boundingBox(),accountBox=await field.boundingBox();expect(Math.abs(description!.y-accountBox!.y)).toBeLessThanOrEqual(2);expect(accountBox!.width).toBeLessThan(width*.5)}
 const geometry=await display.evaluate(el=>({padding:getComputedStyle(el).paddingLeft,radius:getComputedStyle(el).borderRadius}))
 expect(geometry.radius).toBe('12px');expect(parseFloat(geometry.padding)).toBeGreaterThanOrEqual(12);expect(parseFloat(geometry.padding)).toBeLessThanOrEqual(20)
 await field.screenshot({path:`.qa-checkpoints/debt-account-universal-field-${theme}-${width}.png`})
 await account.click();const menu=page.locator('.rr-dropdown-panel:popover-open');await expect(menu).toBeVisible();await expect(menu.getByText('Accounts',{exact:true})).toBeVisible()
 const row=menu.getByRole('option',{name:label,exact:true});await expect(row).toHaveClass('rr-dropdown-option');await expect(row.locator('strong,small,svg')).toHaveCount(0)
 await row.click();await expect(account).toHaveValue(value!);await expect(menu).toHaveCount(0);await expect(display.locator('.fm-change-text-visible')).toHaveText(label)
 await account.click();await expect(menu.getByRole('option',{name:label,exact:true})).toHaveAttribute('aria-selected','true')
 const fit=await menu.evaluate(el=>({left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right,top:el.getBoundingClientRect().top,bottom:el.getBoundingClientRect().bottom,horizontal:el.scrollWidth-el.clientWidth,scrollbar:getComputedStyle(el).scrollbarWidth}))
 expect(fit.left).toBeGreaterThanOrEqual(0);expect(fit.right).toBeLessThanOrEqual(width);expect(fit.top).toBeGreaterThanOrEqual(0);expect(fit.bottom).toBeLessThanOrEqual(width===320?568:844);expect(fit.horizontal).toBeLessThanOrEqual(1);expect(fit.scrollbar).toBe('none')
 await menu.screenshot({path:`.qa-checkpoints/debt-account-universal-menu-${theme}-${width}.png`})
 await page.keyboard.press('Escape');await expect(menu).toHaveCount(0);await expect(modal).toBeVisible()
 await account.focus();await page.keyboard.press('End');await page.keyboard.press('ArrowUp');await page.keyboard.press('Enter');await expect(menu).toHaveCount(0)
 await modal.getByRole('button',{name:'I borrowed',exact:true}).click();await expect(modal.locator('label[for="debt-account"] .fm-change-text-visible')).toHaveText('Deposited to');await account.click();await expect(menu).toBeVisible();await page.keyboard.press('Escape')
 const person=modal.getByLabel('Person',{exact:true});await person.fill('Universal person')
 const peopleMenu=page.getByRole('listbox',{name:'People or contacts',exact:true});await expect(peopleMenu).toBeVisible();await expect(peopleMenu).toHaveClass(/rr-dropdown-panel/)
 await expect(peopleMenu).toHaveCSS('scrollbar-width','none')
 const peopleFit=await peopleMenu.evaluate(el=>({left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right,bottom:el.getBoundingClientRect().bottom,horizontal:el.scrollWidth-el.clientWidth}));expect(peopleFit.left).toBeGreaterThanOrEqual(0);expect(peopleFit.right).toBeLessThanOrEqual(width);expect(peopleFit.bottom).toBeLessThanOrEqual(width===320?568:844);expect(peopleFit.horizontal).toBeLessThanOrEqual(1)
 await peopleMenu.screenshot({path:`.qa-checkpoints/debt-person-universal-${theme}-${width}.png`})
 await peopleMenu.getByRole('option',{name:/Create contact: Universal person/}).click();await expect(person).toHaveValue('Universal person');await expect(peopleMenu).toHaveCount(0)
 await modal.getByRole('button',{name:'Clear person',exact:true}).click();await expect(person).toHaveValue('');await expect(peopleMenu).toBeVisible();await page.keyboard.press('Escape');await expect(peopleMenu).toHaveCount(0);await expect(modal).toBeVisible()
 expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})

for(const theme of ['light','dark'] as const) for(const width of [1366,390,320]) test(`platform dropdowns: transaction accounts, groups, templates and people ${theme} ${width}`,async({page})=>{
 await page.emulateMedia({reducedMotion:'reduce'});await page.setViewportSize({width,height:width===320?568:844})
 const {rows,evidence,calls}=await installVaultTransferFixtures(page,theme)
 const template={id:'10000000-0000-4000-a000-000000000098',name:'Dropdown rent template',transaction_type:'expense',amount:345.67,fee_amount:0,description:'Template draft only',from_account_id:syntheticAccountId,to_account_id:null}
 await page.route(`${backendOrigin}/rest/v1/transaction_templates**`,route=>fulfillJson(route,[template]))
 await page.route(`${backendOrigin}/rest/v1/contacts**`,route=>fulfillJson(route,[{id:'10000000-0000-4000-a000-000000000097',name:'Dropdown Alice'}]))
 await page.goto('/accounts');await page.locator(width>=768?'.app-desktop-fab':'.app-mobile-fab').click();await page.getByRole('button',{name:'Transaction',exact:true}).click()
 const modal=page.getByRole('dialog',{name:'New Transaction',exact:true})
 await modal.locator('[data-glass-key="income"]').click()
 const account=modal.getByLabel('To Account',{exact:true})
 await expect(account).toHaveAttribute('class',/rr-select-native/)
 expect(await account.evaluate(el=>getComputedStyle(el.parentElement!.querySelector('.rr-select-display')!).fontSize)).toBe(await account.evaluate(el=>getComputedStyle(el).fontSize))
 const cardLabel=await account.locator(`option[value="${syntheticCardAccountId}"]`).innerText()
 await account.click();let list=page.locator('.rr-dropdown-panel:popover-open')
 await expect(list).toBeVisible();await expect(list.getByText('Accounts',{exact:true})).toBeVisible()
 const fit=await list.evaluate(el=>({x:el.getBoundingClientRect().x,right:el.getBoundingClientRect().right,top:el.getBoundingClientRect().top,bottom:el.getBoundingClientRect().bottom,scrollbar:getComputedStyle(el).scrollbarWidth,horizontal:el.scrollWidth-el.clientWidth}))
 expect(fit.x).toBeGreaterThanOrEqual(0);expect(fit.right).toBeLessThanOrEqual(width);expect(fit.top).toBeGreaterThanOrEqual(0);expect(fit.bottom).toBeLessThanOrEqual(width===320?568:844);expect(fit.scrollbar).toBe('none');expect(fit.horizontal).toBeLessThanOrEqual(1)
 await list.getByRole('option',{name:cardLabel,exact:true}).click();await expect(account).toHaveValue(syntheticCardAccountId);await expect(list).toHaveCount(0)
 await expect(account.locator('..').locator('.rr-select-display')).toContainText(cardLabel)
 await account.focus();await page.keyboard.press('Home');await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');await expect(account).toHaveValue(syntheticAccountId)
 await account.click();await page.keyboard.press('Escape');await expect(list).toHaveCount(0);await expect(modal).toBeVisible()
 await account.selectOption('');expect(await account.evaluate(el=>(el as HTMLSelectElement).checkValidity())).toBe(false)
 await account.selectOption(syntheticAccountId)
 await modal.locator('[data-glass-key="transfer"]').click()
 await modal.getByLabel('To Account',{exact:true}).click();await expect(list.getByText('Savings Vaults',{exact:true})).toBeVisible()
 await list.getByRole('option',{name:rows[0].name,exact:true}).click();await expect(modal.getByLabel('To Account',{exact:true})).toHaveValue(`vault:${rows[0].id}`)
 await expect(modal.getByLabel('Description',{exact:true})).toHaveAttribute('readonly','')
 await modal.locator('[data-glass-key="expense"]').click();await modal.getByText('Advanced options',{exact:true}).click()
 const templates=modal.getByLabel('Use saved transaction template',{exact:true})
 await templates.click();await list.getByRole('option',{name:'Dropdown rent template',exact:true}).click()
 await expect(modal.getByLabel('Description',{exact:true})).toHaveValue('Template draft only');await expect(modal.getByLabel('Amount',{exact:true})).toHaveValue('345.67')
 const people=modal.locator('#transaction-reference-search');await people.fill('Dropdown Alice')
 const choice=modal.getByRole('button',{name:'Dropdown Alice Contact',exact:true});await expect(choice).toBeVisible()
 await expect(modal.locator('.fm-reference-options')).toHaveCSS('scrollbar-width','none')
 await choice.click();await expect(modal.getByRole('list',{name:'Selected reference tags'})).toContainText('Dropdown Alice')
 await templates.click();await list.screenshot({path:`.qa-checkpoints/platform-dropdown-template-${theme}-${width}.png`});await page.keyboard.press('Escape')
 await modal.getByLabel('From Account',{exact:true}).click();await list.getByRole('option',{name:'+ Create New Account',exact:true}).click()
 const inline=page.getByRole('dialog',{name:'Create New Account',exact:true});await expect(inline).toBeVisible();await inline.getByRole('button',{name:'Back',exact:true}).click()
 await expect(modal.getByLabel('Description',{exact:true})).toHaveValue('Template draft only');await modal.getByText('Advanced options',{exact:true}).click();await expect(modal.getByRole('list',{name:'Selected reference tags'})).toContainText('Dropdown Alice')
 expect(calls).toEqual([]);expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})
test('platform dropdowns: mobile touch uses the shared menu and preserves native form selection',async({browser})=>{
 const context=await browser.newContext({hasTouch:true,isMobile:true,viewport:{width:390,height:844}}),page=await context.newPage()
 try{
  const evidence=await installSyntheticBackend(page,'light',false,true)
  await page.goto('http://127.0.0.1:5191/accounts');await page.locator('.app-mobile-fab').tap();await page.getByRole('button',{name:'Transaction',exact:true}).tap()
  const modal=page.getByRole('dialog',{name:'New Transaction',exact:true}),account=modal.getByLabel('From Account',{exact:true})
  const label=await account.locator(`option[value="${syntheticCardAccountId}"]`).innerText()
  await account.tap();const menu=page.locator('.rr-dropdown-panel:popover-open');await expect(menu).toBeVisible()
  await menu.getByRole('option',{name:label,exact:true}).tap();await expect(account).toHaveValue(syntheticCardAccountId);await expect(menu).toHaveCount(0)
  expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([])
 }finally{await context.close()}
})

for(const theme of ['light','dark'] as const) for(const width of [1366,390]) test(`platform dropdowns: page filters and preferences remain contained ${theme} ${width}`,async({page})=>{
 await page.emulateMedia({reducedMotion:'reduce'});await page.setViewportSize({width,height:844})
 const {evidence,rows}=await installVaultDetailFixtures(page,theme,0)
 await page.addInitScript(()=>localStorage.setItem('financial_os_autolock','true'))
 for(const path of ['/accounts','/debts','/reports','/budgets','/settings?section=security',`/vaults/${rows[0].id}`]){
  await page.goto(path)
  const controls=page.locator('select.rr-select-native:visible')
  await expect.poll(()=>controls.count(),{message:`${path} exposes its shared selectors`}).toBeGreaterThan(0)
  const count=await controls.count()
  for(let index=0;index<count;index++){
   const control=controls.nth(index)
   if(await control.isDisabled())continue
   const original=await control.inputValue()
   await control.scrollIntoViewIfNeeded();await control.click()
   const menu=page.locator('.rr-dropdown-panel:popover-open')
   await expect(menu).toBeVisible()
   const fit=await menu.evaluate(el=>({left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right,top:el.getBoundingClientRect().top,bottom:el.getBoundingClientRect().bottom,horizontal:el.scrollWidth-el.clientWidth,scrollbar:getComputedStyle(el).scrollbarWidth}))
   expect(fit.left).toBeGreaterThanOrEqual(0);expect(fit.right).toBeLessThanOrEqual(width);expect(fit.top).toBeGreaterThanOrEqual(0);expect(fit.bottom).toBeLessThanOrEqual(844);expect(fit.horizontal).toBeLessThanOrEqual(1);expect(fit.scrollbar).toBe('none')
   const dockTop=await page.locator('.app-mobile-nav').evaluate(el=>{const r=el.getBoundingClientRect();return r.height>0?r.top:844})
   expect(fit.bottom).toBeLessThanOrEqual(dockTop)
   await page.keyboard.press('Escape');await expect(menu).toHaveCount(0);await expect(control).toHaveValue(original)
  }
 }
 expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})

for(const width of [1366,390]) test(`platform dropdowns: long account lists scroll without bars and change exactly once ${width}`,async({page})=>{
 await page.emulateMedia({reducedMotion:'reduce'});await page.setViewportSize({width,height:844})
 const evidence=await installSyntheticBackend(page,'light',false,true)
 const accounts=Array.from({length:48},(_,index)=>({id:`10000000-0000-4000-a000-${String(index+501).padStart(12,'0')}`,owner_id:syntheticUserId,name:`Long dropdown account ${String(index).padStart(2,'0')}`,type:'bank',opening_balance:0,opening_date:'2020-01-01'}))
 await page.route(`${backendOrigin}/rest/v1/accounts**`,route=>fulfillJson(route,accounts))
 await page.goto('/accounts');await page.locator(width>=768?'.app-desktop-fab':'.app-mobile-fab').click();await page.getByRole('button',{name:'Transaction',exact:true}).click()
 const modal=page.getByRole('dialog',{name:'New Transaction',exact:true}),control=modal.getByLabel('From Account',{exact:true})
 await control.evaluate(el=>{(window as any).__dropdownEvents={input:0,change:0};el.addEventListener('input',()=>{(window as any).__dropdownEvents.input++});el.addEventListener('change',()=>{(window as any).__dropdownEvents.change++})})
 await control.click();const menu=page.locator('.rr-dropdown-panel:popover-open')
 await expect(menu).toBeVisible();expect(await menu.evaluate(el=>el.scrollHeight>el.clientHeight)).toBe(true)
 await expect(menu).toHaveCSS('scrollbar-width','none');expect(await menu.evaluate(el=>el.clientHeight)).toBeLessThanOrEqual(192)
 await menu.hover();await page.mouse.wheel(0,360);await expect.poll(()=>menu.evaluate(el=>el.scrollTop)).toBeGreaterThan(0)
 await menu.getByRole('option',{name:/Long dropdown account 47/}).click()
 await expect(control).toHaveValue(accounts[47].id);await expect(menu).toHaveCount(0)
 expect(await page.evaluate(()=>(window as any).__dropdownEvents)).toEqual({input:1,change:1})
 expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.unexpectedOrigins).toEqual([])
})


for(const theme of ['light','dark'] as const) for(const width of [1366,390]) test(`shared modal motion: P2P draft and focus ${theme} ${width}`,async({page})=>{
 await page.setViewportSize({width,height:844});await page.emulateMedia({reducedMotion:'no-preference'})
 const {evidence}=await installVaultTransferFixtures(page,theme)
 await page.goto('/accounts');await page.locator(width>=768?'.app-desktop-fab':'.app-mobile-fab').click();await page.getByRole('button',{name:width>=768?'Debt / IOU':'Add Debt / IOU',exact:true}).click()
 const modal=page.getByRole('dialog',{name:'Track P2P Debt',exact:true}),amount=modal.getByLabel('Amount',{exact:true}),description=modal.locator('#debt-description'),account=modal.getByLabel('Debt account',{exact:true})
 await expect(account.locator('optgroup option').first()).toBeAttached();await amount.fill('25000');await description.fill('Preserved direction draft');await account.selectOption({index:1});const chosen=await account.inputValue(),date=await modal.locator('#debt-occurrence-date').inputValue()
 await expect(account.locator('..').locator('.fm-change-text-visible')).toHaveText(await account.locator('option:checked').innerText()) // the chosen name starts its own reveal late
 await amount.evaluate(el=>(el as any).__sameDraftNode=true);await expect.poll(()=>account.locator('..').evaluate(el=>el.getAnimations({subtree:true}).filter(a=>a.playState==='running').length)).toBe(0);await description.focus()
 const original=await description.boundingBox()
 const motion=await modal.locator('[data-glass-key="borrowed"]').evaluate(async el=>{(el as HTMLElement).click();await new Promise(requestAnimationFrame);const panel=el.closest('[role="dialog"]')!;return {fields:panel.querySelector('[data-fm-motion="debt-person"]')!.getAnimations().length,amount:panel.querySelector('#debt-amount')!.getAnimations().length,outText:panel.querySelector('label[for=\"debt-person\"] .fm-change-text-visible')!.textContent,outDuration:panel.querySelector('label[for=\"debt-person\"] .fm-change-text-visible')!.getAnimations()[0]?.effect?.getTiming().duration}})
 expect(motion.fields).toBe(0);expect(motion.amount).toBe(0);expect(motion.outText).toBe('Who borrowed it?');expect(motion.outDuration).toBe(200);await expect(description).toBeFocused()
 const leaf=modal.locator('label[for="debt-person"] .fm-change-text-visible')
 await expect(leaf).toHaveText('Who lent it to you?')
 const reveal=await leaf.evaluate(el=>{const a=el.getAnimations()[0];return {duration:a?.effect?.getTiming().duration,frames:(a?.effect as KeyframeEffect)?.getKeyframes()}})
 expect(reveal.duration).toBe(600);expect(reveal.frames?.[0].clipPath).toBe('inset(0px 100% 0px 0px)')
 expect(await modal.locator('#debt-person').evaluate(el=>el.getAnimations().length)).toBe(0)
 expect(await account.locator('..').evaluate(el=>el.getAnimations({subtree:true}).length)).toBe(0)

 for(const mode of ['lent','borrowed','lent','borrowed']){await modal.locator(`[data-glass-key="${mode}"]`).click();await expect(modal.locator(`[data-glass-key="${mode}"]`)).toHaveClass(/is-active/);await expect(amount).toHaveValue('25000');await expect(description).toHaveValue('Preserved direction draft');await expect(account).toHaveValue(chosen);await expect(modal.locator('#debt-occurrence-date')).toHaveValue(date);expect(await amount.evaluate(el=>(el as any).__sameDraftNode)).toBe(true)}
 await expect(modal.locator('label[for="debt-account"] .fm-change-text-visible')).toHaveText('Deposited to')
 await expect.poll(()=>modal.locator('[data-fm-motion="debt-person"]').evaluate(el=>el.getAnimations({subtree:true}).filter(a=>a.playState==='running').length)).toBe(0)
 const current=await description.boundingBox();expect(Math.abs(current!.y-original!.y)).toBeLessThanOrEqual(1)
 await page.emulateMedia({reducedMotion:'reduce'});await modal.locator('[data-glass-key="lent"]').click();expect(await modal.locator('[data-fm-motion="debt-person"]').evaluate(el=>el.getAnimations().length)).toBe(0)
 expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([])
})

for(const theme of ['light','dark'] as const) for(const width of [1366,390]) test(`shared modal motion: Transaction sections and exit validation ${theme} ${width}`,async({page})=>{
 await page.setViewportSize({width,height:844});await page.emulateMedia({reducedMotion:'no-preference'})
 const {evidence}=await installVaultTransferFixtures(page,theme)
 await page.goto('/accounts');await page.locator(width>=768?'.app-desktop-fab':'.app-mobile-fab').click();await page.getByRole('button',{name:'Transaction',exact:true}).click()
 const modal=page.getByRole('dialog',{name:'New Transaction',exact:true}),amount=modal.getByLabel('Amount',{exact:true}),description=modal.getByLabel('Description',{exact:true})
 await amount.fill('25000');await description.fill('Unposted motion draft');await modal.getByLabel('From Account',{exact:true}).selectOption(syntheticAccountId)
 await amount.evaluate(el=>(el as any).__sameDraftNode=true)
 await modal.locator('[data-glass-key="transfer"]').click();expect(await modal.locator('label[for="transaction-account"] .fm-change-text-visible').evaluate(el=>el.getAnimations().length)).toBe(0);const target=modal.locator('#transaction-target-account');await expect(target).toBeEnabled()
 await expect.poll(()=>modal.locator('.fm-transfer-accounts').evaluate(el=>el.getAnimations().length)).toBe(0)
 const positions=await modal.locator('.fm-transfer-accounts').evaluate(el=>{const source=el.children[0].getBoundingClientRect(),target=el.children[1].getBoundingClientRect();return {source:source.width,target:target.width,gap:target.left-source.right}});expect(Math.abs(positions.source-positions.target)).toBeLessThanOrEqual(2);expect(positions.gap).toBeCloseTo(12,0)
 await target.selectOption('');expect(await target.evaluate(el=>(el as HTMLSelectElement).checkValidity())).toBe(false)
 await target.focus();await modal.locator('[data-glass-key="expense"]').evaluate(async el=>{(el as HTMLElement).click();await new Promise(requestAnimationFrame)})
 await expect(target).toBeDisabled();await expect(target.locator('xpath=ancestor::*[@inert]')).toHaveCount(1)
 await expect(modal.locator('[data-glass-key="expense"]')).toBeFocused()
 expect(await modal.locator('form').evaluate(el=>(el as HTMLFormElement).checkValidity())).toBe(true)
 await expect(target).toHaveCount(0)
 for(const mode of ['transfer','expense','transfer','income'])await modal.locator(`[data-glass-key="${mode}"]`).click()
 await expect(amount).toHaveValue('25000');await expect(description).toHaveValue('Unposted motion draft');expect(await amount.evaluate(el=>(el as any).__sameDraftNode)).toBe(true)
 expect(await modal.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1)
 await modal.locator('[data-glass-key="transfer"]').click();await page.emulateMedia({reducedMotion:'reduce'});await expect(modal.locator('[data-fm-presence="moving"]')).toHaveCount(0);await expect(target).toBeEnabled();await modal.locator('[data-glass-key="expense"]').click();await expect(target).toHaveCount(0)
 expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([])
})

for(const theme of ['light','dark'] as const) for(const width of [1366,390]) test(`shared modal motion: Split allocation flow ${theme} ${width}`,async({page})=>{
 await page.setViewportSize({width,height:844});await page.emulateMedia({reducedMotion:'no-preference'})
 const {evidence}=await installVaultTransferFixtures(page,theme)
 await page.goto('/accounts');await page.locator(width>=768?'.app-desktop-fab':'.app-mobile-fab').click();await page.getByRole('button',{name:'Split a Bill',exact:true}).click()
 const modal=page.getByRole('dialog',{name:'Split a Bill',exact:true}),total=modal.getByLabel('Total bill amount'),description=modal.getByLabel('Bill description')
 await total.fill('1000');await description.fill('Split motion draft');await total.evaluate(el=>(el as any).__sameDraftNode=true)
 await modal.getByLabel('Search participants').fill('Synthetic');await modal.getByRole('button',{name:/Synthetic Customer.*RR Capital user/}).click()
 await modal.getByRole('button',{name:'Exact',exact:true}).click();await modal.getByLabel('Your share amount',{exact:true}).fill('400');await modal.getByLabel('Synthetic Customer share amount',{exact:true}).fill('600')
 await modal.getByRole('button',{name:'Percent',exact:true}).click();await modal.getByLabel('Your share percentage',{exact:true}).fill('40');await modal.getByLabel('Synthetic Customer share percentage',{exact:true}).fill('60')
 await modal.getByRole('button',{name:'Exact',exact:true}).click();await expect(modal.getByLabel('Your share amount',{exact:true})).toHaveValue('400');await expect(modal.getByLabel('Synthetic Customer share amount',{exact:true})).toHaveValue('600')
 await expect.poll(()=>modal.evaluate(el=>el.getAnimations({subtree:true}).filter(a=>a.playState==='running').length)).toBe(0)
 await modal.screenshot({path:`.qa-checkpoints/split-layout-${theme}-${width}.png`})
 await modal.getByLabel('Your share amount',{exact:true}).focus()
 const exit=await modal.getByRole('button',{name:'Equal',exact:true}).evaluate(async el=>{const panel=el.closest('[role="dialog"]')!;(el as HTMLElement).click();await new Promise(requestAnimationFrame);const disabled=!!panel.querySelector('.fm-self-share-presence[inert] input:disabled'),samples:number[]=[];let removedAt=-1;for(let i=0;i<50;i++){await new Promise(requestAnimationFrame);samples.push(panel.querySelector('[data-fm-motion="split-summary"]')!.getBoundingClientRect().top);if(!panel.querySelector('.fm-self-share-presence')){if(removedAt<0)removedAt=i;else if(i>removedAt+2)break}}return {disabled,removedAt,step:removedAt>0?Math.abs(samples[removedAt]-samples[removedAt-1]):0}})
 expect(exit.disabled).toBe(true);expect(exit.removedAt).toBeGreaterThanOrEqual(0);expect(exit.step).toBeLessThanOrEqual(2);await expect(modal.getByRole('button',{name:'Equal',exact:true})).toBeFocused();await expect(modal.locator('.fm-self-share-presence')).toHaveCount(0)
 for(const name of ['Exact','Equal','Percent','Exact'])await modal.getByRole('button',{name,exact:true}).click()
 await expect(total).toHaveValue('1000');await expect(description).toHaveValue('Split motion draft');expect(await total.evaluate(el=>(el as any).__sameDraftNode)).toBe(true)
 await expect(modal.getByLabel('Your share amount',{exact:true})).toHaveValue('400')
 await expect.poll(()=>modal.evaluate(el=>el.getAnimations({subtree:true}).filter(a=>a instanceof Animation && a.playState==='running').length)).toBe(0)
 const bounds=await modal.boundingBox();expect(bounds!.y).toBeGreaterThanOrEqual(0);expect(bounds!.y+bounds!.height).toBeLessThanOrEqual(844);expect(await modal.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1)
 await page.emulateMedia({reducedMotion:'reduce'});await modal.getByRole('button',{name:'Equal',exact:true}).click();await expect(modal.locator('.fm-self-share-presence')).toHaveCount(0)
 expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([])
})

for(const width of [1366,390]) test(`selective modal reveal: initial text and delayed control focus ${width}`,async({page})=>{
 await page.setViewportSize({width,height:844});await page.emulateMedia({reducedMotion:'no-preference'})
 const {evidence}=await installVaultTransferFixtures(page,'light')
 await page.goto('/accounts');await page.locator(width>=768?'.app-desktop-fab':'.app-mobile-fab').click();await page.getByRole('button',{name:'Transaction',exact:true}).click()
 const tx=page.getByRole('dialog',{name:'New Transaction',exact:true}),source=tx.getByLabel('From Account',{exact:true}),shown=source.locator('..').locator('.rr-select-display .fm-change-text-visible')
 await expect(source.locator('option').nth(1)).toBeAttached();await expect(shown).not.toHaveText('\u00a0');expect(await shown.evaluate(el=>el.getAnimations().length)).toBe(0)
 await tx.getByRole('button',{name:'Close transaction',exact:true}).click();await page.locator(width>=768?'.app-desktop-fab':'.app-mobile-fab').click();await page.getByRole('button',{name:'Split a Bill',exact:true}).click()
 const split=page.getByRole('dialog',{name:'Split a Bill',exact:true});await split.getByLabel('Search participants').fill('Synthetic');await split.getByRole('button',{name:/Synthetic Customer.*RR Capital user/}).click()
 const entering=await split.getByRole('button',{name:'Exact',exact:true}).evaluate(async el=>{(el as HTMLElement).click();await new Promise(requestAnimationFrame);const panel=el.closest('[role="dialog"]')!,input=panel.querySelector('input[aria-label="Synthetic Customer share amount"]')!;return {disabled:input.matches(':disabled'),inert:!!input.closest('[inert]'),nameAnimations:panel.querySelector('.fm-participants [data-fm-motion] > span')!.getAnimations().length,billAnimations:panel.querySelector('[data-fm-motion="split-summary"] > span:last-child')!.getAnimations().length}})
 expect(entering.disabled).toBe(true);expect(entering.inert).toBe(true);expect(entering.nameAnimations).toBe(0);expect(entering.billAnimations).toBe(0)
 await split.getByLabel('Synthetic Customer share amount',{exact:true}).fill('25');await split.getByRole('button',{name:'Percent',exact:true}).click();await split.getByRole('button',{name:'Exact',exact:true}).click();await expect(split.getByLabel('Synthetic Customer share amount',{exact:true})).toHaveValue('25')
 await page.emulateMedia({reducedMotion:'reduce'});await expect(split.locator('[data-fm-presence="moving"]')).toHaveCount(0)
 expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([])
})

for(const theme of ['light','dark'] as const) for(const width of [1366,390,320]) test(`Transfer entry has no modal size overshoot ${theme} ${width}`,async({page})=>{
 await page.setViewportSize({width,height:844});await page.emulateMedia({reducedMotion:'no-preference'})
 const {evidence}=await installVaultTransferFixtures(page,theme)
 await page.goto('/accounts');await page.locator(width>=768?'.app-desktop-fab':'.app-mobile-fab').click();await page.getByRole('button',{name:'Transaction',exact:true}).click()
 const modal=page.getByRole('dialog',{name:'New Transaction',exact:true})
 await expect(modal.getByLabel('From Account',{exact:true}).locator('option').nth(1)).toBeAttached()
 await expect.poll(()=>modal.evaluate(el=>el.getAnimations({subtree:true}).filter(a=>a.playState==='running').length)).toBe(0)
 for(const source of ['expense','income']){
  await modal.locator(`[data-glass-key="${source}"]`).click();await expect.poll(()=>modal.evaluate(el=>el.getAnimations({subtree:true}).filter(a=>a.playState==='running').length)).toBe(0)
  const trace=await modal.locator('[data-glass-key="transfer"]').evaluate(async el=>{const panel=el.closest('[role="dialog"]')!,before=panel.getBoundingClientRect();(el as HTMLElement).click();const samples:{height:number;top:number;label:number}[]=[];const began=performance.now();while(performance.now()-began<950){await new Promise(requestAnimationFrame);const r=panel.getBoundingClientRect(),label=panel.querySelector('label[for="transaction-target-account"]')?.getBoundingClientRect().height || 0;samples.push({height:r.height,top:r.top,label})}const after=panel.getBoundingClientRect();return {before:{height:before.height,top:before.top},after:{height:after.height,top:after.top},maxHeight:Math.max(...samples.map(s=>s.height)),minTop:Math.min(...samples.map(s=>s.top)),maxLabel:Math.max(...samples.map(s=>s.label)),finalLabel:samples[samples.length-1].label}})
  expect(trace.maxHeight,JSON.stringify(trace)).toBeLessThanOrEqual(Math.max(trace.before.height,trace.after.height)+1)
  expect(trace.minTop,JSON.stringify(trace)).toBeGreaterThanOrEqual(Math.min(trace.before.top,trace.after.top)-1)
  expect(trace.maxLabel,JSON.stringify(trace)).toBeLessThanOrEqual(trace.finalLabel+1)
 }
 expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([])
})

for(const width of [1366,390]) test(`modal rollout: account family draft and disclosure motion ${width}`,async({page})=>{
 await page.setViewportSize({width,height:844});await page.emulateMedia({reducedMotion:'no-preference'})
 const evidence=await installSyntheticBackend(page,'light');await page.goto('/accounts');await page.getByRole('button',{name:/Add Account/}).click()
 const modal=page.getByRole('dialog',{name:'Add New Account',exact:true}),name=modal.getByLabel('Account name',{exact:true}),balance=modal.locator('#account-opening-balance')
 await name.fill('Motion account draft');await balance.fill('50');await name.evaluate(el=>(el as any).__originalNode=true)
 await modal.getByRole('button',{name:'Credit line',exact:true}).click();await expect(modal.getByLabel('Credit limit',{exact:true})).toBeEnabled();await modal.getByLabel('Credit limit',{exact:true}).fill('10000')
 await expect(modal.locator('.account-motion-pair')).toBeVisible();await expect(name).toHaveValue('Motion account draft');expect(await name.evaluate(el=>(el as any).__originalNode)).toBe(true)
 await modal.getByRole('button',{name:'Liquid',exact:true}).evaluate(async el=>{(el as HTMLElement).click();await new Promise(requestAnimationFrame)})
 await expect(modal.locator('.account-motion-pair[inert] input')).toBeDisabled();await expect(modal.locator('.account-motion-pair')).toHaveCount(0)
 await expect(balance).toHaveValue('50');await expect(name).toHaveValue('Motion account draft')
 const summary=modal.locator('summary');await summary.click();await modal.getByLabel('Bank / issuer').fill('Draft issuer');await summary.click();await expect(summary).toHaveAttribute('aria-expanded','false');await expect(modal.getByLabel('Bank / issuer')).toHaveCount(0)
 await summary.click();await expect(modal.getByLabel('Bank / issuer')).toHaveValue('Draft issuer');await expect(summary).toHaveAttribute('aria-expanded','true')
 expect(await modal.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);await modal.screenshot({path:`.qa-checkpoints/modal-rollout-account-${width}.png`})
 expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([])
})

for(const width of [1366,390]) test(`modal rollout: calendar old grid exits before new grid ${width}`,async({page})=>{
 await page.setViewportSize({width,height:844});await page.emulateMedia({reducedMotion:'no-preference'})
 const {evidence}=await installVaultTransferFixtures(page,'light');await page.goto('/accounts');await page.locator(width>=768?'.app-desktop-fab':'.app-mobile-fab').click();await page.getByRole('button',{name:'Transaction',exact:true}).click()
 const tx=page.getByRole('dialog',{name:'New Transaction',exact:true});await tx.getByRole('button',{name:'Open calendar',exact:true}).click()
 const calendar=page.getByRole('dialog',{name:'Choose date',exact:true}),month=calendar.getByRole('combobox',{name:'Choose the Month',exact:true}),year=calendar.getByRole('combobox',{name:'Choose the Year',exact:true})
 const current=await calendar.locator('.fm-calendar-change').innerText();await month.click();const options=calendar.getByRole('listbox',{name:'Months',exact:true});const option=options.getByRole('option',{name:'January',exact:true});await option.click()
 await expect(calendar.locator('.fm-calendar-change[inert]')).toHaveCount(1)
 await expect.poll(()=>calendar.locator('.fm-calendar-change').evaluate(el=>el.getAnimations().some(a=>a.effect?.getTiming().duration===600))).toBe(true)
 await expect(calendar.locator('.fm-calendar-change[inert]')).toHaveCount(0);await expect(month.locator('.fm-change-text-visible')).toHaveText('January')
 expect(await year.evaluate(el=>el.getAnimations({subtree:true}).length)).toBe(0)
 await calendar.locator('.rdp-day_button').filter({hasText:/^15$/}).first().click();await expect(calendar).toHaveCount(0);await expect(tx.getByLabel('Occurrence date',{exact:true})).toHaveValue(/-01-15$/)
 expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([])
})

for(const reduced of [false,true]) test(`modal rollout: inline account keeps outgoing draft and keyboard focus ${reduced}`,async({page})=>{
 await page.setViewportSize({width:1366,height:844});await page.emulateMedia({reducedMotion:reduced?'reduce':'no-preference'})
 const {evidence}=await installVaultTransferFixtures(page,'light');await page.goto('/accounts');await page.locator('.app-desktop-fab').click();await page.getByRole('button',{name:'Transaction',exact:true}).click()
 const tx=page.getByRole('dialog',{name:'New Transaction',exact:true});await tx.getByLabel('Amount',{exact:true}).fill('1250');await tx.getByLabel('Description',{exact:true}).fill('Latest unsaved draft')
 const source=tx.getByLabel('From Account',{exact:true});await expect(source.locator('option[value="NEW"]')).toBeAttached()
 const outgoing=await source.evaluate(async el=>{const select=el as HTMLSelectElement;select.focus();select.value='NEW';select.dispatchEvent(new Event('change',{bubbles:true}));await new Promise(requestAnimationFrame);return {amount:(document.querySelector('#transaction-amount') as HTMLInputElement|null)?.value,description:(document.querySelector('#transaction-description') as HTMLInputElement|null)?.value}})
 if(!reduced){expect(outgoing.amount).toBe('1250');expect(outgoing.description).toBe('Latest unsaved draft')}
 const inline=page.getByRole('dialog',{name:'Create New Account',exact:true}),name=inline.getByPlaceholder('e.g., HDFC Salary')
 await expect(name).toBeVisible();await expect(name).toBeFocused();await inline.getByRole('button',{name:'Back',exact:true}).click()
 await expect(tx.getByLabel('Amount',{exact:true})).toHaveValue('1250');await expect(tx.getByLabel('Description',{exact:true})).toHaveValue('Latest unsaved draft');await expect(tx.getByLabel('Amount',{exact:true})).toBeFocused()
 await tx.getByText('Advanced options',{exact:true}).click();await expect(tx.getByLabel('Use saved transaction template')).toHaveCount(0)
 const details=tx.locator('details.fm-details');await details.locator('summary').click();await page.emulateMedia({reducedMotion:'reduce'});await expect(details).not.toHaveAttribute('open');await expect(details.locator('[inert]')).toHaveCount(0)
 expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([])
})

for(const theme of ['light','dark'] as const) for(const width of [1366,390,320]) test(`people debts: filters, contact repayment and confirmed offset ${theme} ${width}`,async({page})=>{
 await page.setViewportSize({width,height:844});await page.emulateMedia({reducedMotion:'reduce'})
 const evidence=await installSyntheticBackend(page,theme)
 const friend='50000000-0000-4000-a000-000000001601',family='50000000-0000-4000-a000-000000001602'
 let rows=[{id:'20000000-0000-4000-a000-000000001601',owner_id:syntheticUserId,type:'lent',amount:300,total_amount:300,status:'ACCEPTED',creditor_profile_id:syntheticUserId,debtor_profile_id:null,shadow_contact_id:friend,contact_id:null,description:'Dinner lent',reason:null,is_emi:false,created_at:'2026-10-22T12:00:00Z'},
 {id:'20000000-0000-4000-a000-000000001602',owner_id:syntheticUserId,type:'borrowed',amount:500,total_amount:500,status:'PENDING',creditor_profile_id:null,debtor_profile_id:syntheticUserId,shadow_contact_id:friend,contact_id:null,description:'EMI Master Debt: friend',reason:null,is_emi:true,created_at:'2026-10-25T12:00:00Z'},
 {id:'20000000-0000-4000-a000-000000001603',owner_id:syntheticUserId,type:'lent',amount:100,total_amount:100,status:'ACCEPTED',creditor_profile_id:syntheticUserId,debtor_profile_id:null,shadow_contact_id:family,contact_id:null,description:'Family groceries',reason:null,is_emi:false,created_at:'2026-10-20T12:00:00Z'}]
 const payments:Array<Record<string,unknown>>=[],offsets:Array<Record<string,unknown>>=[]
 await page.route('**/rest/v1/contacts?*',route=>fulfillJson(route,new URL(route.request().url()).searchParams.get('select')==='name'?[{name:'Friend'}]:[{id:friend,name:'Friend'},{id:family,name:'Family'}]))
 await page.route('**/rest/v1/obligations?*',route=>fulfillJson(route,new URL(route.request().url()).searchParams.has('or')&&new URL(route.request().url()).searchParams.get('or')?.includes(friend)?rows.filter(r=>r.shadow_contact_id===friend):rows))
 await page.route('**/rest/v1/transactions?*',route=>fulfillJson(route,[]))
 await page.route('**/rest/v1/rpc/post_ledger_transaction',async route=>{payments.push(route.request().postDataJSON());rows=rows.map(r=>r.type==='borrowed'?{...r,amount:450}:r);await fulfillJson(route,'30000000-0000-4000-a000-000000001601')})
 await page.route('**/rest/v1/rpc/request_debt_adjustment',async route=>{offsets.push(route.request().postDataJSON());rows=rows.map(r=>r.shadow_contact_id===friend?{...r,amount:r.type==='lent'?0:150,status:r.type==='lent'?'SETTLED':r.status}:r);await fulfillJson(route,'60000000-0000-4000-a000-000000001601')})
 await page.goto('/debts')
 await expect(page.locator('.people-debt-card')).toHaveCount(2)
 const card=page.locator('.people-debt-card').filter({has:page.getByRole('heading',{name:'Friend',exact:true})})
 const link=card.getByRole('link',{name:'Open Friend People 360',exact:true})
 const contrast=await link.evaluate(el=>{const c=getComputedStyle(el);return {color:c.color,bg:c.backgroundColor,height:el.getBoundingClientRect().height}})
 expect(contrast.color).toBe('rgb(255, 255, 255)');expect(contrast.height).toBeGreaterThanOrEqual(40);expect(contrast.bg).not.toBe('rgba(0, 0, 0, 0)')
 await page.getByLabel('Filter people by balance').selectOption('borrowed');await expect(page.locator('.people-debt-card')).toHaveCount(1)
 await page.getByLabel('Filter people by balance').selectOption('all');await page.getByLabel('Find a person').fill('Family');await expect(page.locator('.people-debt-card')).toHaveCount(1);await page.getByLabel('Find a person').fill('')
 await page.screenshot({path:`.qa-checkpoints/people-debt-cards-${theme}-${width}.png`})
 await link.click();await expect(page.getByRole('heading',{name:'Friend',exact:true})).toBeVisible()
 await page.getByText('Filter activity',{exact:true}).click();await page.getByLabel('History type').selectOption('Obligation');await page.getByLabel('History direction').selectOption('borrowed')
 await expect(page.getByText('Dinner lent',{exact:true})).toHaveCount(0);await expect(page.getByText('EMI Master Debt: friend',{exact:true})).toBeVisible()
 await page.getByRole('button',{name:'Reset filters',exact:true}).click();await expect(page.getByText('Dinner lent',{exact:true})).toBeVisible()
 await page.getByText('Filter activity',{exact:true}).click()
 await page.getByRole('button',{name:'Settle / Pay',exact:true}).click()
 const payment=page.getByRole('dialog',{name:'Record Repayment',exact:true})
 await expect(payment).toBeVisible();await payment.locator('#settlement-amount').fill('50');await expectCompactModalFits(payment,width,844)
 await payment.getByRole('button',{name:'Record repayment',exact:true}).click();await expect(payment).toHaveCount(0)
 expect(payments).toHaveLength(1);expect(payments[0]).toMatchObject({p_amount:50,p_from_account_id:syntheticAccountId,p_to_account_id:null,p_obligation_id:'20000000-0000-4000-a000-000000001602',p_contact_id:friend})
 await page.getByRole('button',{name:'Adjust balances',exact:true}).click()
 const adjustment=page.getByRole('dialog',{name:'Adjust balances',exact:true})
 await expect(adjustment).toContainText('No money is transferred');expect(offsets).toHaveLength(0)
 await adjustment.getByRole('button',{name:'Confirm adjustment',exact:true}).click()
 const confirm=adjustment.getByRole('button',{name:/Yes, offset/});await expect(confirm).toBeDisabled();expect(offsets).toHaveLength(0)
 await adjustment.getByRole('checkbox').check();await expectCompactModalFits(adjustment,width,844);await adjustment.screenshot({path:`.qa-checkpoints/people-offset-${theme}-${width}.png`});await confirm.click();await expect(adjustment).toHaveCount(0)
 expect(offsets).toHaveLength(1);expect(offsets[0]).toMatchObject({p_kind:'contact',p_person_id:friend,p_expected_lent:300,p_expected_borrowed:450})
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
 expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([])
})

for(const width of [1366,390])test(`people debts: registered adjustment approval has review and confirmation ${width}`,async({page})=>{
 await page.setViewportSize({width,height:844});await page.emulateMedia({reducedMotion:'reduce'});const evidence=await installSyntheticBackend(page,'light')
 const decisions:Array<Record<string,unknown>>=[]
 let pending=true
 const row={id:'60000000-0000-4000-a000-000000001602',initiator_id:syntheticSearchProfileId,counterparty_profile_id:syntheticUserId,contact_id:null,lent_before:250,borrowed_before:400,offset_amount:250,status:'PENDING_APPROVAL',created_at:'2026-10-31T10:00:00Z',entries:[{id:'debt',amount:250,before:400,direction:'lent',description:'Shared loan'}]}
 await page.route('**/rest/v1/debt_adjustments?*',route=>fulfillJson(route,pending?[row]:[]))
 await page.route('**/rest/v1/rpc/profile_labels',route=>fulfillJson(route,[{id:syntheticSearchProfileId,full_name:'Registered friend'}]))
 await page.route('**/rest/v1/rpc/decide_debt_adjustment',async route=>{decisions.push(route.request().postDataJSON());pending=false;await fulfillJson(route,'COMPLETED')})
 await page.goto('/notifications');await page.getByRole('button',{name:'Review',exact:true}).click()
 const modal=page.getByRole('dialog',{name:'Review adjustment',exact:true});await expect(modal).toContainText('Shared loan')
 expect(decisions).toHaveLength(0);await modal.getByRole('button',{name:'Confirm adjustment',exact:true}).click();await modal.getByRole('checkbox').check();await modal.getByRole('button',{name:'Approve offset',exact:true}).click();await expect(modal).toHaveCount(0)
 expect(decisions).toEqual([{p_adjustment_id:row.id,p_accept:true}]);expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.tableMutations).toEqual([])
})

test('monthend reports: mobile width diagnostic',async({page})=>{
 await installSyntheticBackend(page);await page.setViewportSize({width:390,height:844});await page.goto('/reports');await expect(page.getByText('Synthetic groceries')).toBeVisible()

 await page.screenshot({path:'.qa-checkpoints/monthend-reports-mobile.png'})
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('monthend reset: old offline drafts retire while a new backdated entry syncs',async({page,context})=>{
 const evidence=await installSyntheticBackend(page,'light');await page.setViewportSize({width:390,height:844});await page.goto('/accounts')
 await expect(page.getByRole('heading',{name:'Accounts',exact:true})).toBeVisible()
 await expect.poll(()=>page.evaluate(async()=>{
  const databases=await indexedDB.databases();return databases.some(database=>database.name==='FinancialOS_OfflineDB'&&(database.version??0)>=8)
 })).toBe(true)
 const cutoff='2026-10-31T12:00:00.000Z',calls:Array<Record<string,unknown>>=[]
 await page.route('**/rest/v1/rpc/get_financial_reset_state',route=>fulfillJson(route,cutoff))
 await page.route('**/rest/v1/rpc/post_ledger_transaction',async route=>{calls.push(route.request().postDataJSON());await fulfillJson(route,'30000000-0000-4000-a000-000000001701')})
 await context.setOffline(true)
 await page.evaluate(async({owner,account})=>{
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{const r=indexedDB.open('FinancialOS_OfflineDB');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
  await new Promise<void>((resolve,reject)=>{const tx=db.transaction('outbox','readwrite'),store=tx.objectStore('outbox');const base={owner_id:owner,from_account_id:account,to_account_id:null,amount:10,fee_amount:0,sync_status:'pending',created_at:'2026-10-01T06:30:00.000Z'};store.add({...base,description:'Old queue',request_id:'60000000-0000-4000-a000-000000001701'});store.add({...base,description:'New historical entry',queued_at:'2026-10-31T12:01:00.000Z',request_id:'60000000-0000-4000-a000-000000001702'});tx.oncomplete=()=>{db.close();resolve()};tx.onerror=()=>reject(tx.error)})
 },{owner:syntheticUserId,account:syntheticAccountId})
 await context.setOffline(false);await page.goto('/offline')
 await expect.poll(()=>calls.length,{timeout:20000}).toBe(1);expect(calls[0]).toMatchObject({p_description:'New historical entry',p_created_at:'2026-10-01T06:30:00.000Z',p_request_id:'60000000-0000-4000-a000-000000001702'})
 expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.tableMutations).toEqual([])
})


test('fresh profile reset: defaults clear device setup once and preserve signed-in identity',async({page})=>{
 const evidence=await installSyntheticBackend(page,'light')
 const cutoff='2026-10-31T15:00:00.000Z'
 await page.addInitScript(()=>{localStorage.setItem('financial_os_pin','9876');localStorage.setItem('financial_os_autolock','true');localStorage.setItem('financial_os_last_active','1');localStorage.setItem('financial_os_devices',JSON.stringify([{id:'old-device'}]));localStorage.setItem('financial_os_bio_enabled','true');localStorage.setItem('rr:other-owner:keep','untouched')})
 await page.route('**/rest/v1/rpc/get_profile_reset_state',route=>fulfillJson(route,cutoff))
 await page.goto('/accounts');await expect(page.getByRole('heading',{name:'Accounts',exact:true})).toBeVisible()
 const reset=await page.evaluate(owner=>({pin:localStorage.getItem('financial_os_pin'),hash:localStorage.getItem('financial_os_pin_hash'),bio:localStorage.getItem('financial_os_bio_enabled'),lock:localStorage.getItem('financial_os_autolock'),marker:localStorage.getItem(`rr:profile-reset-applied:${owner}`),session:!!localStorage.getItem('sb-rr-capital-test-auth-token'),other:localStorage.getItem('rr:other-owner:keep')}),syntheticUserId)
 expect(reset).toEqual({pin:null,hash:null,bio:null,lock:null,marker:cutoff,session:true,other:'untouched'})
 // A later choice after the reset must survive subsequent visits.
 await page.evaluate(()=>localStorage.setItem('financial_os_lock_time','7'))
 await page.getByRole('link',{name:'Settings',exact:true}).first().click();await expect(page.getByRole('heading',{name:'Settings',exact:true})).toBeVisible()
 expect(await page.evaluate(()=>localStorage.getItem('financial_os_lock_time'))).toBe('7')
 expect(evidence.unexpectedRpcs).toEqual([]);expect(evidence.tableMutations).toEqual([])
})


test('settings redesign: desktop categories retain every group with theme contrast and no writes',async({page})=>{
 const evidence=await installSyntheticBackend(page,'light')
 await page.setViewportSize({width:1366,height:900});await page.goto('/settings')
 const nav=page.getByRole('navigation',{name:'Settings categories'})
 await expect(nav.getByRole('button')).toHaveCount(6)
 await expect(page.getByRole('heading',{name:'Workspace & modules',exact:true})).toHaveCount(0)
 const panels=[['Profile','Profile & Identity'],['Appearance','Appearance'],['Security','Security Preferences'],['Features','Optional features'],['Integrations',/^AI assistants/],['Updates','App Version & Updates']]
 for(const [category,heading] of panels){
  await nav.getByRole('button',{name:new RegExp('^'+category)}).click()
  await expect(page.getByRole('heading',{name:heading,exact:true})).toBeVisible()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
 }
 await nav.getByRole('button',{name:/^Security/}).click()
 await page.screenshot({animations:'disabled',path:'.qa-checkpoints/settings-redesign-desktop-light.png'})
 const contrast=await page.locator('#settings-app-pin').evaluate(el=>({ink:getComputedStyle(el).color,surface:getComputedStyle(el).backgroundColor}))
 expect(contrast.ink).not.toBe(contrast.surface)
 expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([])
})

test('settings redesign: mobile Back returns to index and preserves drafts across categories',async({page})=>{
 const evidence=await installSyntheticBackend(page,'light');const prompts:string[]=[]
 page.on('dialog',async dialog=>{prompts.push(dialog.message());await dialog.dismiss()})
 await page.setViewportSize({width:390,height:844});await page.goto('/settings')
 const nav=page.getByRole('navigation',{name:'Settings categories'})
 await expect(nav).toBeVisible()
 await page.evaluate(async()=>{await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);await Promise.all(document.getAnimations().filter(a=>a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})))})
 const labels=await nav.locator('strong').evaluateAll(nodes=>nodes.map(node=>{const style=getComputedStyle(node);let opacity=1;for(let el:Element|null=node;el;el=el.parentElement)opacity*=Number(getComputedStyle(el).opacity);return{text:node.textContent,opacity,color:style.color}}))
 expect(labels).toHaveLength(6);expect(labels.every(label=>label.opacity>=.9)).toBe(true)
 await page.screenshot({path:'.qa-checkpoints/settings-redesign-mobile-index.png'})
 await nav.getByRole('button',{name:/^Profile/}).click()
 await page.getByLabel('Full Name',{exact:true}).fill('Retained draft')
 await expect(page.getByRole('region',{name:'Unsaved changes'})).toBeVisible()
 await page.goBack();await expect(nav).toBeVisible();expect(prompts).toEqual([])
 await nav.getByRole('button',{name:/^Appearance/}).click()
 await expect(page.getByRole('heading',{name:'Appearance',exact:true})).toBeVisible()
 await page.getByRole('button',{name:'All settings',exact:true}).click()
 await expect(nav).toBeVisible()
 await nav.getByRole('button',{name:/^Profile/}).click()
 await expect(page.getByLabel('Full Name',{exact:true})).toHaveValue('Retained draft')
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
 await page.screenshot({animations:'disabled',path:'.qa-checkpoints/settings-redesign-mobile-profile.png'})
 expect(prompts).toEqual([]);expect(evidence.tableMutations).toEqual([])
})

test('settings redesign: one-letter search opens exact controls and aliases select the correct panels',async({page})=>{
 const evidence=await installSyntheticBackend(page,'dark');await page.setViewportSize({width:390,height:844});await page.goto('/settings')
 const search=page.getByRole('textbox',{name:'Search settings',exact:true})
 await search.fill('p');const results=page.getByRole('region',{name:'Settings search results'})
 await expect(results.getByRole('button').first()).toBeVisible()
 await search.fill('pi');await expect(results.getByRole('button',{name:/^App PIN/})).toBeVisible()
 await results.getByRole('button',{name:/^App PIN/}).click()
 await expect(page.locator('#settings-app-pin')).toBeFocused();await expect(search).toHaveValue('')
 await page.goto('/settings?section=appearance');await expect(page.getByRole('heading',{name:'Appearance',exact:true})).toBeVisible()
 await expect(page.getByRole('heading',{name:'Profile & Identity',exact:true})).toBeHidden()
 await page.goto('/settings?section=modules');await expect(page.getByRole('heading',{name:'Optional features',exact:true})).toBeVisible()
 await page.goto('/settings?tab=updates');await expect(page.getByRole('heading',{name:'App Version & Updates',exact:true})).toBeVisible()
 await page.goto('/settings?section=navigation');await expect(page.getByRole('dialog',{name:'Customize navigation shortcuts',exact:true})).toBeVisible()
 expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([])
})

test('settings redesign: theme preview and discard restore all drafts without touching immediate settings',async({page})=>{
 const evidence=await installSyntheticBackend(page,'light');await page.setViewportSize({width:1366,height:900});await page.goto('/settings')
 const original=await page.getByLabel('Full Name',{exact:true}).inputValue()
 await page.getByLabel('Full Name',{exact:true}).fill('Temporary name')
 const nav=page.getByRole('navigation',{name:'Settings categories'})
 await nav.getByRole('button',{name:/^Appearance/}).click()
 await page.getByRole('radio',{name:'Dark',exact:true}).click()
 await expect(page.locator('html')).toHaveAttribute('data-theme','dark')
 await nav.getByRole('button',{name:/^Security/}).click()
 await page.screenshot({animations:'disabled',path:'.qa-checkpoints/settings-redesign-desktop-dark.png'})
 await page.getByRole('button',{name:'Discard',exact:true}).click()
 await nav.getByRole('button',{name:/^Profile/}).click()
 await expect(page.getByLabel('Full Name',{exact:true})).toHaveValue(original)
 await expect(page.locator('html')).toHaveAttribute('data-theme','light')
 expect(evidence.tableMutations).toEqual([])
})


test('settings redesign: modal Back wins and repeated dirty categories retain a cancellable leave guard',async({page})=>{
 const evidence=await installSyntheticBackend(page,'light');const prompts:string[]=[];let discard=false
 page.on('dialog',async dialog=>{prompts.push(dialog.message());if(discard)await dialog.accept();else await dialog.dismiss()})
 await page.setViewportSize({width:390,height:844});await page.goto('/accounts')
 await page.getByRole('link',{name:'Settings',exact:true}).first().click()
 const nav=page.getByRole('navigation',{name:'Settings categories'})
 await nav.getByRole('button',{name:/^Appearance/}).click()
 await page.getByRole('button',{name:'Customize navigation shortcuts'}).click()
 let modal=page.getByRole('dialog',{name:'Customize navigation shortcuts',exact:true})
 await expect(modal).toBeVisible();await page.goBack();await expect(modal).toHaveCount(0)
 await expect(page.getByRole('heading',{name:'Appearance',exact:true})).toBeVisible()
 await page.getByRole('button',{name:'Customize navigation shortcuts'}).click()
 await modal.getByRole('button',{name:'Done',exact:true}).click();await expect(modal).toHaveCount(0)
 await expect.poll(()=>page.evaluate(()=>!!history.state?.rrDialog)).toBe(false)
 await expect(page.getByRole('heading',{name:'Appearance',exact:true})).toBeVisible()
 await page.goBack();await expect(nav).toBeVisible()
 await nav.getByRole('button',{name:/^Profile/}).click();await page.getByLabel('Full Name',{exact:true}).fill('Keep this draft')
 await page.goBack();await expect(nav).toBeVisible()
 for(let i=0;i<2;i++){
  await nav.getByRole('button',{name:/^Appearance/}).click()
  await page.getByRole('button',{name:'Customize navigation shortcuts'}).click()
  await expect(modal).toBeVisible();await page.goBack();await expect(modal).toHaveCount(0)
  await expect(page.getByRole('heading',{name:'Appearance',exact:true})).toBeVisible()
  await page.goBack();await expect(nav).toBeVisible()
 }
 expect(prompts).toEqual([])
 await page.goBack();await expect.poll(()=>prompts.length).toBe(1);await expect(nav).toBeVisible()
 await nav.getByRole('button',{name:/^Profile/}).click();await expect(page.getByLabel('Full Name',{exact:true})).toHaveValue('Keep this draft')
 await page.goBack();await expect(nav).toBeVisible();discard=true
 await page.goBack();await expect(page.getByRole('heading',{name:'Accounts',exact:true})).toBeVisible()
 expect(prompts).toHaveLength(2);expect(evidence.tableMutations).toEqual([])
})

test('settings redesign: saving a profile with missing fallback PIN reveals Security and focuses PIN',async({page})=>{
 await installSyntheticBackend(page,'light')
 await page.route(`${backendOrigin}/rest/v1/profiles**`,async route=>{
  if(route.request().method()!=='GET')return route.fallback()
  await fulfillJson(route,{...syntheticProfile,is_biometric_enabled:true,registered_devices:[]})
 })
 await page.addInitScript(()=>{localStorage.removeItem('financial_os_pin');localStorage.removeItem('financial_os_pin_hash')})
 const prompts:string[]=[];page.on('dialog',async dialog=>{prompts.push(dialog.message());await dialog.accept()})
 await page.setViewportSize({width:390,height:844});await page.goto('/settings?section=profile')
 await page.getByLabel('Full Name',{exact:true}).fill('Preserve validation draft')
 await page.getByRole('button',{name:'Save All Changes',exact:true}).click()
 await expect(page.getByRole('heading',{name:'Security Preferences',exact:true})).toBeVisible()
 await expect(page.locator('#settings-app-pin')).toBeFocused()
 expect(prompts).toContain('Set an app PIN before enabling biometrics. It is needed if biometric verification is cancelled or fails.')
 await page.getByRole('button',{name:'All settings',exact:true}).click()
 await page.getByRole('navigation',{name:'Settings categories'}).getByRole('button',{name:/^Profile/}).click()
 await expect(page.getByLabel('Full Name',{exact:true})).toHaveValue('Preserve validation draft')
})


test('settings redesign: native capture deep link reveals and focuses capture without requesting permissions',async({page})=>{
 const evidence=await installSyntheticBackend(page,'light');await installNativeVaultBridge(page)
 await page.setViewportSize({width:390,height:844});await page.goto('/settings#bank-message-capture')
 const capture=page.locator('#bank-message-capture')
 await expect(page.getByRole('heading',{name:'Bank message capture',exact:true})).toBeVisible()
 await expect(capture).toBeFocused()
 await expect.poll(()=>capture.evaluate(el=>el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(56)
 await expect.poll(()=>capture.evaluate(el=>el.getBoundingClientRect().top)).toBeLessThan(140)
 await expect(capture.getByRole('switch',{name:'Bank SMS parsing',exact:true})).toHaveAttribute('aria-checked','false')
 expect(await page.evaluate(()=>(window as any).__rrNativeVault.state.permissionRequests)).toBe(0)
 expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([])
})

test('settings desktop top cap: categories fit the utility header and cap tracks selection with either sidebar width',async({page})=>{
 const evidence=await installSyntheticBackend(page,'light')
 await page.setViewportSize({width:1680,height:900});await page.goto('/settings')
 const nav=page.getByRole('navigation',{name:'Settings categories',exact:true})
 await expect(page.locator('#workspace-page-controls').getByRole('navigation',{name:'Settings categories',exact:true})).toBeVisible()
 await expect(page.locator('.settings-category-index')).toHaveCount(0)
 for(const expanded of [false,true]){
  await page.setViewportSize({width:1680,height:900})
  const toggle=page.getByRole('button',{name:expanded?'Expand sidebar':'Collapse sidebar',exact:true}).first()
  if(await toggle.isVisible())await toggle.click()
  await expect.poll(()=>page.getByRole('complementary',{name:'Workspace sidebar',exact:true}).evaluate(el=>el.getBoundingClientRect().width)).toBe(expanded?240:72)
  for(const width of [1680,1440,1280,1100]){
   await page.setViewportSize({width,height:900})
   for(const label of width===1440?['Profile','Appearance','Security','Features','Integrations','Updates']:['Appearance','Updates']){
    const item=nav.getByRole('button',{name:label,exact:true});await item.click()
    await expect(item).toHaveAttribute('aria-current','page')
    await expect.poll(()=>item.evaluate(el=>{const track=el.closest('.liquid-switcher')!;return Math.abs(parseFloat(getComputedStyle(track).getPropertyValue('--cap-w'))-(el as HTMLElement).offsetWidth)})).toBeLessThanOrEqual(1.5)
    await expect.poll(()=>item.evaluate(el=>{const track=el.closest('.liquid-switcher')!;return Math.abs(parseFloat(getComputedStyle(track).getPropertyValue('--cap-x'))-(el as HTMLElement).offsetLeft)})).toBeLessThanOrEqual(1.5)
   }
   const bounds=await nav.evaluate(el=>{const r=el.getBoundingClientRect(),header=el.closest('header')!.getBoundingClientRect();return{left:r.left,right:r.right,bottom:r.bottom,headerBottom:header.bottom,overflow:document.documentElement.scrollWidth-innerWidth}})
   expect(bounds.left).toBeGreaterThanOrEqual(0);expect(bounds.right).toBeLessThanOrEqual(width);expect(bounds.bottom).toBeLessThanOrEqual(bounds.headerBottom);expect(bounds.overflow).toBeLessThanOrEqual(1)
   const searchBounds=await page.getByRole('textbox',{name:'Search settings',exact:true}).boundingBox()
   expect(searchBounds!.x).toBeGreaterThanOrEqual(bounds.right)
   expect(searchBounds!.x+searchBounds!.width).toBeLessThanOrEqual(width-80)
  }
 }
 await page.setViewportSize({width:1440,height:900});await nav.getByRole('button',{name:'Security',exact:true}).click()
 await page.evaluate(async()=>{await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);await Promise.all(document.getAnimations().filter(a=>a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})))})
 await page.screenshot({path:'.qa-checkpoints/settings-top-cap-desktop.png'})
 await page.setViewportSize({width:390,height:844})
 await expect(page.locator('.settings-desktop-switcher')).toHaveCount(0)
 await page.getByRole('button',{name:'All settings',exact:true}).click()
 await expect(nav.getByRole('button')).toHaveCount(6)
 await expect(nav.getByRole('button',{name:/^Appearance & Navigation/})).toBeVisible()
 expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([])
})


test('global search speed: shared Settings aliases appear while all cloud results are delayed',async({page})=>{
 const evidence=await installSyntheticBackend(page,'light');await page.setViewportSize({width:1440,height:900});await page.goto('/settings')
 await expect(page.getByRole('heading',{name:'Settings',exact:true})).toBeVisible()
 let delayed=true;const releases:Array<()=>void>=[]
 await page.route(`${backendOrigin}/rest/v1/**`,async route=>{
  if(delayed && route.request().method()==='GET')await new Promise<void>(resolve=>releases.push(resolve))
  await route.fallback().catch(()=>{})
 })
 await page.keyboard.press('Control+k')
 const dialog=page.getByRole('dialog',{name:'Search RR Capital',exact:true}),input=dialog.getByRole('combobox')
 for(const keyword of ['dark','light','dark mode','night mode','passcode']){
  await input.fill(keyword)
  await expect(dialog.getByRole('option',{name:keyword==='passcode'?/App PIN/:/Color theme/})).toBeVisible()
 }
 await expect.poll(()=>releases.length).toBeGreaterThan(0)
 await dialog.getByRole('option',{name:/App PIN/}).click()
 delayed=false;releases.forEach(resolve=>resolve())
 await expect(page).toHaveURL(/settings\?section=security#settings-app-pin$/)
 await expect(page.locator('#settings-app-pin')).toBeFocused()
 await expect(page.getByRole('heading',{name:'Security Preferences',exact:true})).toBeVisible()
 expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([])
})

test('global search speed: account and contact matches stream before slow unrelated tables',async({page})=>{
 const evidence=await installSyntheticBackend(page,'light');await page.setViewportSize({width:390,height:844});await page.goto('/')
 await expect(page.getByRole('heading',{name:'Financial overview',exact:true})).toBeVisible()
 await page.route(`${backendOrigin}/rest/v1/contacts**`,route=>fulfillJson(route,[{id:'10000000-0000-4000-a000-000000000096',owner_id:syntheticUserId,name:'Synthetic Friend'}]))
 let delayed=true,featureReads=0;const releases:Array<()=>void>=[]
 await page.route(`${backendOrigin}/rest/v1/obligations**`,async route=>{
  if(delayed)await new Promise<void>(resolve=>releases.push(resolve))
  await route.fallback().catch(()=>{})
 })
 await page.route(`${backendOrigin}/rest/v1/user_feature_flags**`,async route=>{featureReads++;await route.fallback()})
 await page.keyboard.press('Control+k')
 const dialog=page.getByRole('dialog',{name:'Search RR Capital',exact:true}),input=dialog.getByRole('combobox')
 await input.fill('synthetic')
 await expect.poll(()=>releases.length).toBeGreaterThan(0)
 await expect(dialog.getByRole('group',{name:'Accounts',exact:true})).toBeVisible()
 await expect(dialog.getByRole('group',{name:'People',exact:true})).toBeVisible()
 await expect(dialog.locator('.liquid-suggestions')).toHaveAttribute('data-updating','true')
 await input.fill('synthetic p')
 await expect(dialog.getByRole('option').filter({hasText:'Synthetic primary bank'})).toBeVisible()
 delayed=false;releases.forEach(resolve=>resolve())
 await expect(dialog.locator('.liquid-suggestions')).toHaveAttribute('data-updating','false')
 expect(featureReads).toBe(0)
 expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([])
})


test('global search speed: keyboard choice stays on its row as a faster category arrives',async({page})=>{
 await installSyntheticBackend(page,'light');await page.goto('/')
 await expect(page.getByRole('button',{name:'Open search',exact:true}).first()).toBeVisible()
 let releasePeople:()=>void=()=>{};const peopleReady=new Promise<void>(resolve=>{releasePeople=resolve})
 await page.route(`${backendOrigin}/rest/v1/contacts**`,async route=>{await peopleReady;await fulfillJson(route,[{id:'10000000-0000-4000-a000-000000000096',name:'Synthetic Friend'}])})
 await page.keyboard.press('Control+k')
 const dialog=page.getByRole('dialog',{name:'Search RR Capital',exact:true}),input=dialog.getByRole('combobox')
 await input.fill('synthetic')
 await expect(dialog.getByRole('option').filter({hasText:'Synthetic primary bank'})).toBeVisible()
 await input.press('Home')
 await expect(dialog.getByRole('option',{selected:true})).toContainText('Synthetic primary bank')
 releasePeople()
 await expect(dialog.getByRole('group',{name:'People',exact:true})).toBeVisible()
 await expect(dialog.getByRole('option',{selected:true})).toContainText('Synthetic primary bank')
 await input.press('Enter')
 await expect(page).toHaveURL(new RegExp(`/accounts/${syntheticAccountId}$`))
})


test('platform search: vocabulary across pages and actions works with cloud delayed',async({page})=>{
 const evidence=await installSyntheticBackend(page,'light');await page.setViewportSize({width:390,height:844});await page.goto('/')
 await expect(page.getByRole('button',{name:'Open search',exact:true}).first()).toBeVisible()
 let delayed=true;const releases:Array<()=>void>=[]
 await page.route(`${backendOrigin}/rest/v1/**`,async route=>{
  if(delayed && route.request().method()==='GET')await new Promise<void>(resolve=>releases.push(resolve))
  await route.fallback().catch(()=>{})
 })
 await page.keyboard.press('Control+k')
 const dialog=page.getByRole('dialog',{name:'Search RR Capital',exact:true}),input=dialog.getByRole('combobox')
 for(const [term,label] of [['friends','Contacts'],['pots','Savings'],['due bills','Calendar'],['chitty','Chittis'],['credit cards','Accounts'],['unsent','Offline queue'],['parsed suggestions','Notifications'],['analytics','Reports'],['dark','Color theme']]){
  await input.fill(term)
  await expect(dialog.getByRole('option').filter({hasText:label}).first()).toBeVisible()
 }
 await input.fill('new debt')
 await dialog.getByRole('option').filter({hasText:'Track P2P debt'}).click()
 delayed=false;releases.forEach(resolve=>resolve())
 await expect(page.getByRole('heading',{name:'Track P2P Debt',exact:true})).toBeVisible()
 expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([])
})

test('platform search: learned record matches survive reopening and invalidate after changes',async({page})=>{
 const evidence=await installSyntheticBackend(page,'light');await page.goto('/')
 await expect(page.getByRole('button',{name:'Open search',exact:true}).first()).toBeVisible()
 await page.keyboard.press('Control+k')
 const dialog=page.getByRole('dialog',{name:'Search RR Capital',exact:true}),input=dialog.getByRole('combobox')
 await input.fill('synthetic')
 await expect(dialog.getByRole('option').filter({hasText:'Synthetic primary bank'})).toBeVisible()
 await input.press('Escape')
 let delayed=true;const releases:Array<()=>void>=[]
 await page.route(`${backendOrigin}/rest/v1/**`,async route=>{
  if(delayed && route.request().method()==='GET')await new Promise<void>(resolve=>releases.push(resolve))
  await route.fallback().catch(()=>{})
 })
 await page.keyboard.press('Control+k')
 await input.fill('primary')
 await expect(dialog.getByRole('option').filter({hasText:'Synthetic primary bank'})).toBeVisible()
 await page.evaluate(()=>window.dispatchEvent(new Event('rr:page-data-mutated')))
 await expect(dialog.getByRole('option').filter({hasText:'Synthetic primary bank'})).toHaveCount(0)
 delayed=false;releases.forEach(resolve=>resolve())
 await expect(dialog.getByRole('option').filter({hasText:'Synthetic primary bank'})).toBeVisible()
 expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([])
})


test('platform search: categories and transaction types find connected ledger entries',async({page})=>{
 const evidence=await installSyntheticBackend(page,'light');await page.goto('/')
 await expect(page.getByRole('button',{name:'Open search',exact:true}).first()).toBeVisible()
 await page.route(`${backendOrigin}/rest/v1/transactions**`,async route=>{
  const params=new URL(route.request().url()).searchParams
  if(params.has('transaction_categories.name'))return fulfillJson(route,[{id:'10000000-0000-4000-a000-000000000097',description:'Family dinner',amount:250,contact_id:null,tagged_profile_id:null,transaction_categories:{name:'Food'}}])
  if(params.get('type')==='eq.expense')return fulfillJson(route,[{id:'10000000-0000-4000-a000-000000000098',description:'Monthly electricity',amount:400,contact_id:null,tagged_profile_id:null}])
  if(params.get('select')==='tagged_profile_id')return route.fallback()
  await fulfillJson(route,[])
 })
 await page.keyboard.press('Control+k')
 const dialog=page.getByRole('dialog',{name:'Search RR Capital',exact:true}),input=dialog.getByRole('combobox')
 await input.fill('food')
 await expect(dialog.getByRole('option').filter({hasText:'Family dinner'})).toBeVisible()
 await input.fill('spending')
 await expect(dialog.getByRole('option').filter({hasText:'Monthly electricity'})).toBeVisible()
 expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([])
})


const aiCatalogue=[{id:'economy/free',label:'Economy',images:false,inputPrice:0,outputPrice:0,reasoning:{efforts:['none','low','high'],mandatory:false}}]
function aiFixtures(){return ['Claude','GPT','Gemini'].map((label,index)=>({id:`20000000-0000-4000-a000-00000000000${index+1}`,label,provider:['anthropic','openai','gemini'][index],model:`test-model-${index}`,auth_method:'api_key',endpoint:null,supports_images:true,enabled:true,priority:index}))}
for(const dropQuery of [false,true])test(`OpenRouter full authorization redirect preserves account connection ${dropQuery?'code-state-only':'with-marker'}`,async({page})=>{
 const evidence=await installSyntheticBackend(page,'light');let connections:any[]=[],exchanges=0
 await page.route(`${backendOrigin}/functions/v1/manage-ai-connections`,async route=>{
  const b=route.request().postDataJSON()
  if(b.action==='list')return fulfillJson(route,{connections})
  if(b.action==='models')return fulfillJson(route,{models:aiCatalogue})
  expect(b.action).toBe('openrouter-exchange');expect(b.connection.model).toBe('economy/free');expect(b.connection.reasoning_effort).toBe('none');exchanges++
  connections=[{...b.connection,id:aiFixtures()[0].id,priority:0}]
  return fulfillJson(route,{saved:true,id:connections[0].id})
 })
 await page.route('https://openrouter.ai/auth**',async route=>{
  const auth=new URL(route.request().url()),callback=new URL(auth.searchParams.get('callback_url')!)
  expect(auth.searchParams.get('code_challenge_method')).toBe('S256')
  if(dropQuery)callback.search=''
  else {callback.searchParams.set('section','integrations');callback.searchParams.set('ai_oauth','openrouter')}
  callback.searchParams.set('code','fixture-authorization-code');callback.searchParams.set('state',auth.searchParams.get('state')!)
  await route.fulfill({contentType:'text/html',body:`<!doctype html><script>location.replace(${JSON.stringify(callback.href)})</script>`})
 })
 await page.goto('/settings?section=integrations')
 const panel=page.getByRole('region',{name:'AI connections',exact:true})
 await panel.getByRole('button',{name:'Add AI',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:/^OpenRouter/}).click()
 await page.getByRole('dialog').getByRole('button',{name:'Continue with OpenRouter',exact:true}).click()
 await expect(panel.locator('.ai-cards>button')).toHaveCount(1)
 await expect(panel.getByRole('status')).toContainText('credentials saved')
 expect(exchanges).toBe(1);expect(evidence.tableMutations).toEqual([])
 await page.reload();await expect(panel.locator('.ai-cards>button')).toHaveCount(1)
})
for(const width of [1440,390])test(`AI verification: exact model, persisted status and primary ${width}`,async({page})=>{
 const evidence=await installSyntheticBackend(page,'light');await page.setViewportSize({width,height:900})
 let connections:any[]=aiFixtures().map(c=>({...c,verification_status:'untested',verification_revision:`revision-${c.id}`}));const checks:string[]=[]
 await page.route(`${backendOrigin}/functions/v1/manage-ai-connections`,async route=>{
  const b=route.request().postDataJSON()
  if(b.action==='list')return fulfillJson(route,{connections})
  if(b.action==='models')return fulfillJson(route,{models:aiCatalogue})
  if(b.action==='reorder'){connections=b.ids.map((id:string,priority:number)=>({...connections.find(c=>c.id===id),priority}));return fulfillJson(route,{saved:true})}
  expect(b.action).toBe('verify');expect(Object.keys(b).sort()).toEqual(['action','id']);checks.push(b.id)
  const status=b.id===aiFixtures()[0].id?'failed':'verified',failure=status==='failed'?'access':null
  connections=connections.map(c=>c.id===b.id?{...c,verification_status:status,verification_failure:failure,verification_checked_at:'2026-11-01T06:00:00Z',verification_latency_ms:125}:c)
  return fulfillJson(route,{status,failure,checkedAt:'2026-11-01T06:00:00Z',latencyMs:125,scope:'cloud'})
 })
 await page.goto('/settings?section=integrations');const panel=page.getByRole('region',{name:'AI connections',exact:true})
 await panel.getByRole('button',{name:'Open Claude connection',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Verify',exact:true}).click();await expect(page.getByRole('dialog')).toContainText('Needs attention');await page.getByRole('button',{name:'Close AI connection'}).click()
 expect(checks).toEqual([aiFixtures()[0].id]);await expect(panel.getByRole('button',{name:'Open GPT connection'})).toContainText('Not verified')
 await panel.getByRole('button',{name:'Open GPT connection'}).click();await page.getByRole('dialog').getByRole('button',{name:'Verify',exact:true}).click();await expect(page.getByRole('dialog')).toContainText('Text response verified');await page.getByRole('button',{name:'Close AI connection'}).click()
 await page.reload();await expect(panel.getByRole('button',{name:'Open GPT connection'})).toContainText('Text response verified')
 await expect(panel.getByRole('button',{name:'Open Claude connection'})).toContainText('Primary')
 await panel.getByRole('button',{name:'Manage fallback order'}).click();await page.getByRole('dialog').getByRole('button',{name:'Move GPT up',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Save order',exact:true}).click();await expect(panel.getByRole('button',{name:'Manage fallback order'})).toContainText('GPT')
 await panel.getByRole('button',{name:'Add AI',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:/^OpenRouter/}).click()
 await expect(page.getByRole('dialog').getByRole('button',{name:'Continue with OpenRouter',exact:true})).toBeEnabled()
 await expect(page.getByRole('dialog').getByLabel('AI model ID',{exact:true})).not.toBeVisible();await expect(page.getByRole('dialog').getByLabel('AI API key',{exact:true})).toHaveCount(0)
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth)).toBeLessThanOrEqual(1)
 await panel.screenshot({path:`.qa-checkpoints/ai-verification-${width}.png`,animations:'disabled'})
 expect(evidence.tableMutations).toEqual([])
})
test('AI verification: local test stays on caller device without account bearer',async({page})=>{
 const evidence=await installSyntheticBackend(page,'dark');let model='first-model',revision='first-revision',authChecks=0,localCalls=0
 const local=()=>({...aiFixtures()[0],provider:'local',auth_method:'local',endpoint:'https://local-verification.test.invalid/v1',model,label:'Local model',verification_revision:revision})
 await page.route(`${backendOrigin}/functions/v1/manage-ai-connections`,async route=>{
  const b=route.request().postDataJSON();if(b.action==='list')return fulfillJson(route,{connections:[local()]})
  expect(b.action).toBe('verify');authChecks++;return fulfillJson(route,{allowed:true,revision})
 })
 await page.route('https://local-verification.test.invalid/**',async route=>{
  if(route.request().method()==='GET')return route.fulfill({status:200,headers:{'content-type':'application/json','access-control-allow-origin':'*'},body:JSON.stringify({data:[{id:model}]})})
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-methods':'POST,OPTIONS','access-control-allow-headers':'content-type'}})
  localCalls++;expect(route.request().headers().authorization).toBeUndefined();expect(route.request().postData()).not.toContain('financial')
  await route.fulfill({status:200,headers:{'content-type':'application/json','access-control-allow-origin':'*'},body:JSON.stringify({choices:[{message:{content:'connected'}}]})})
 })
 await page.goto('/settings?section=integrations');const panel=page.getByRole('region',{name:'AI connections',exact:true})
 await panel.getByRole('button',{name:'Open Local model connection'}).click();await page.getByRole('dialog').getByRole('button',{name:'Verify',exact:true}).click();await expect(page.getByRole('dialog')).toContainText('Text response verified')
 expect(authChecks).toBe(1);expect(localCalls).toBe(1)
 model='second-model';revision='second-revision';await page.reload();await expect(panel.locator('.ai-cards')).toContainText('Not verified')
 expect(evidence.tableMutations).toEqual([])
})
test('AI verification: API key setup discovers a model and verifies without technical fields',async({page})=>{
 const evidence=await installSyntheticBackend(page,'light');let connections:any[]=[];const operations:string[]=[]
 await page.route(`${backendOrigin}/functions/v1/manage-ai-connections`,async route=>{
  const b=route.request().postDataJSON();if(b.action==='list')return fulfillJson(route,{connections})
  if(b.action==='models'&&b.provider==='openrouter')return fulfillJson(route,{models:aiCatalogue})
  operations.push(b.action)
  if(b.action==='models')return fulfillJson(route,{models:[{id:'account-model',label:'Available model',images:null}]})
  if(b.action==='save'){
   expect(b.connection.label).toBe('OpenAI / GPT');expect(b.connection.model).toBe('account-model');expect(b.connection.supports_images).toBe(false)
   connections=[{...b.connection,id:aiFixtures()[1].id,priority:0,verification_revision:'new-revision',verification_status:'untested'}]
   return fulfillJson(route,{saved:true,id:connections[0].id})
  }
  expect(b.action).toBe('verify');expect(b.id).toBe(connections[0].id);expect(b.apiKey).toBeUndefined()
  connections[0]={...connections[0],verification_status:'verified',verification_checked_at:'2026-11-01T06:00:00Z'}
  return fulfillJson(route,{status:'verified',checkedAt:'2026-11-01T06:00:00Z',latencyMs:50,failure:null,scope:'cloud'})
 })
 await page.goto('/settings?section=integrations');const panel=page.getByRole('region',{name:'AI connections',exact:true})
 await panel.getByRole('button',{name:'Add AI',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:/^OpenAI \/ GPT/}).click();await page.getByRole('dialog').getByLabel('AI connection method',{exact:true}).selectOption('api')
 await expect(page.getByRole('dialog').getByLabel('AI connection name',{exact:true})).not.toBeVisible();await expect(page.getByRole('dialog').getByLabel('AI model ID',{exact:true})).not.toBeVisible()
 await page.getByRole('dialog').getByLabel('AI API key',{exact:true}).fill('fixture-only-credential')
 await page.getByRole('dialog').getByRole('button',{name:'Refresh available models',exact:true}).click()
 await expect(page.getByRole('dialog').getByLabel('Available AI models',{exact:true})).toHaveValue('account-model')
 await page.getByRole('dialog').getByRole('button',{name:'Verify and finish',exact:true}).click()
 await expect(panel.locator('.ai-cards')).toContainText('Text response verified')
 expect(operations).toEqual(['models','save','verify']);expect(evidence.tableMutations).toEqual([])
 await expect(panel).not.toContainText('fixture-only-credential')
})
test('AI verification: quota is visible and stop does not claim success',async({page})=>{
 const evidence=await installSyntheticBackend(page,'dark');let slow=false,checks=0
 await page.route(`${backendOrigin}/functions/v1/manage-ai-connections`,async route=>{
  const b=route.request().postDataJSON();if(b.action==='list')return fulfillJson(route,{connections:aiFixtures()})
  if(b.action==='models')return fulfillJson(route,{models:aiCatalogue})
  expect(b.action).toBe('verify');checks++
  if(slow)await new Promise(resolve=>setTimeout(resolve,1500))
  await fulfillJson(route,{error:'Verification limit reached. Try again later.'},429).catch(()=>{})
 })
 await page.goto('/settings?section=integrations');const panel=page.getByRole('region',{name:'AI connections',exact:true})
 await panel.getByRole('button',{name:'Open Claude connection'}).click();await page.getByRole('dialog').getByRole('button',{name:'Verify',exact:true}).click();await expect(page.getByRole('dialog').getByRole('alert')).toHaveText('Verification limit reached. Try again later.')
 expect(checks).toBe(1);slow=true;await page.getByRole('dialog').getByRole('button',{name:'Verify',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Stop test',exact:true}).click()
 await expect(page.getByRole('dialog').getByRole('button',{name:'Verify',exact:true})).toBeEnabled();await expect(panel.getByRole('button',{name:'Open Claude connection'})).toContainText('Not verified')
 expect(evidence.tableMutations).toEqual([])
})
for (const width of [1440,390]) test(`Financial Adviser: advice, privacy, research and fallback ${width}`,async({page})=>{
 const evidence=await installSyntheticBackend(page,'light');await page.setViewportSize({width,height:900})
 await page.route(`${backendOrigin}/functions/v1/manage-ai-connections`,route=>fulfillJson(route,{connections:aiFixtures()}))
 const requests:any[]=[]
 await page.route(`${backendOrigin}/functions/v1/financial-advice`,async route=>{
  const body=route.request().postDataJSON();requests.push(body)
  if(body.connectionId===aiFixtures()[0].id)return fulfillJson(route,{error:'Provider unavailable'},502)
  return fulfillJson(route,{text:body.research?'Compare alternatives using the product source.':'Start by building an emergency fund.',researched:body.research,sources:body.research?[{url:'https://example.com/product',title:'Product source'}]:[]})
 })
 await page.goto('/adviser');await expect(page.getByRole('heading',{name:'Financial Adviser',exact:true})).toBeVisible()
 await page.getByLabel('Optional background',{exact:true}).fill('Private income 50000')
 await page.getByLabel('Ask your adviser',{exact:true}).fill('Where should I start?')
 await page.getByRole('button',{name:'Ask adviser',exact:true}).click()
 await expect(page.locator('.adviser-turn-assistant')).toHaveCount(1)
 expect(requests.map(r=>r.connectionId)).toEqual(aiFixtures().slice(0,2).map(c=>c.id));expect(requests.every(r=>r.context==='')).toBeTruthy()
 await page.getByLabel('Include these details in my request',{exact:true}).check()
 await page.getByLabel('Ask your adviser',{exact:true}).fill('Make a savings plan')
 await page.getByRole('button',{name:'Ask adviser',exact:true}).click();await expect(page.locator('.adviser-turn-assistant')).toHaveCount(2)
 expect(requests.at(-1).context).toBe('Private income 50000');expect(requests.at(-1).history).toEqual([])
 await page.getByLabel('Include these details in my request',{exact:true}).uncheck()
 await page.getByLabel('Research the web',{exact:true}).check()
 await page.getByLabel('Ask your adviser',{exact:true}).fill('Compare a purchase')
 await page.getByRole('button',{name:'Ask adviser',exact:true}).click();await expect(page.getByRole('link',{name:'Product source'})).toBeVisible()
 expect(requests.at(-1).connectionId).toBe(aiFixtures()[1].id);expect(requests.at(-1).history).toEqual([]);expect(requests.at(-1).context).toBe('')
 await page.getByLabel('Ask your adviser',{exact:true}).fill('Another purchase question')
 await page.getByRole('button',{name:'Ask adviser',exact:true}).click();await expect(page.locator('.adviser-turn-assistant')).toHaveCount(4)
 expect(requests.at(-1).history.map((m:any)=>m.content)).toEqual(['Compare a purchase','Compare alternatives using the product source.'])
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth)).toBeLessThanOrEqual(1)
 await page.locator('.adviser-turn-assistant').last().scrollIntoViewIfNeeded()
 await page.screenshot({path:`.qa-checkpoints/financial-adviser-${width}.png`,fullPage:true,animations:'disabled'})
 expect(evidence.tableMutations).toEqual([])
})
test('Financial Adviser: quota stops fallback and cancellation keeps the draft',async({page})=>{
 const evidence=await installSyntheticBackend(page,'dark');let calls=0,slow=false
 await page.route(`${backendOrigin}/functions/v1/manage-ai-connections`,route=>fulfillJson(route,{connections:aiFixtures()}))
 await page.route(`${backendOrigin}/functions/v1/financial-advice`,async route=>{calls++;if(slow)await new Promise(resolve=>setTimeout(resolve,1500));await fulfillJson(route,{error:'private provider diagnostics'},429).catch(()=>{})})
 await page.goto('/adviser');await page.getByLabel('Ask your adviser',{exact:true}).fill('Help with debt')
 await page.getByRole('button',{name:'Ask adviser',exact:true}).click()
 await expect(page.getByRole('alert')).toHaveText('Advice limit reached. Try again later.');expect(calls).toBe(1)
 slow=true;await page.getByRole('button',{name:'Ask adviser',exact:true}).click()
 await page.getByRole('button',{name:'Stop',exact:true}).click()
 await expect(page.getByRole('button',{name:'Ask adviser',exact:true})).toBeEnabled()
 await expect(page.getByLabel('Ask your adviser',{exact:true})).toHaveValue('Help with debt')
 expect(await page.locator('.adviser-turn').count()).toBe(0);expect(evidence.tableMutations).toEqual([])
})
for(const width of [1440,390])test(`AI connections: priority, pause and multiple models ${width}`,async({page})=>{
 const evidence=await installSyntheticBackend(page,'light');await page.setViewportSize({width,height:900})
 let connections=aiFixtures();const writes:string[]=[]
 await page.route(`${backendOrigin}/functions/v1/manage-ai-connections`,async route=>{
  const body=route.request().postDataJSON()
  if(body.action==='list')return fulfillJson(route,{connections})
  if(body.action==='models')return fulfillJson(route,{models:[{id:'test-vision',label:'Test vision model',images:true}]})
  writes.push(body.action)
  if(body.action==='reorder')connections=body.ids.map((id:string,index:number)=>({...connections.find(c=>c.id===id),priority:index}))
  if(body.action==='save'){
   if(body.connection.id)connections=connections.map(c=>c.id===body.connection.id?{...c,...body.connection}:c)
   else connections.push({...body.connection,id:'20000000-0000-4000-a000-000000000004',priority:connections.length})
  }
  await fulfillJson(route,{saved:true})
 })
 await page.goto('/settings?section=integrations')
 const panel=page.getByRole('region',{name:'AI connections',exact:true})
 await expect(panel.locator('.ai-cards>button')).toHaveCount(3)
 
 await panel.getByRole('button',{name:'Manage fallback order'}).click();await page.getByRole('dialog').getByRole('button',{name:'Move Gemini up',exact:true}).click();await expect(page.getByRole('dialog').locator('.ai-order-list>li').nth(1)).toContainText('Gemini');await page.getByRole('dialog').getByRole('button',{name:'Save order',exact:true}).click()
 await panel.getByRole('button',{name:'Open Claude connection'}).click();await page.getByRole('dialog').getByLabel('Use this AI in the fallback order').uncheck();await page.getByRole('button',{name:'Close AI connection'}).click();await expect(panel.getByRole('button',{name:'Open Claude connection'})).toContainText('Paused')
 await panel.getByRole('button',{name:'Add AI',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:/^OpenAI \/ GPT/}).click();await page.getByRole('dialog').getByLabel('AI connection method',{exact:true}).selectOption('api')
 await page.getByRole('dialog').locator('.ai-more-options summary').click()
 await page.getByRole('dialog').getByLabel('AI connection name',{exact:true}).fill('Another model')
 await page.getByRole('dialog').getByLabel('AI API key',{exact:true}).fill('fixture-only-secret-not-real')
 await page.getByRole('dialog').getByRole('button',{name:'Refresh available models',exact:true}).click()
 await page.getByRole('dialog').getByLabel('Available AI models',{exact:true}).selectOption('test-vision')
 await page.getByRole('dialog').getByRole('button',{name:'Save without testing',exact:true}).click()
 await expect(page.getByRole('dialog')).toHaveCount(0)
 await expect(panel.locator('.ai-cards>button')).toHaveCount(4)
 await expect(panel).not.toContainText('fixture-only-secret-not-real')
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth)).toBeLessThanOrEqual(1)
 await panel.screenshot({path:`.qa-checkpoints/ai-connections-${width}.png`})
 expect(writes).toEqual(['reorder','save','save']);expect(evidence.tableMutations).toEqual([])
})

test('AI connections: receipt falls back immediately in selected order without posting finances',async({page})=>{
 const evidence=await installSyntheticBackend(page,'light');const calls:string[]=[]
 await page.route(`${backendOrigin}/functions/v1/manage-ai-connections`,route=>fulfillJson(route,{connections:aiFixtures()}))
 await page.route(`${backendOrigin}/functions/v1/scan-receipt`,async route=>{
  const body=route.request().postDataJSON();calls.push(body.connectionId)
  if(calls.length===1)return fulfillJson(route,{error:'Provider unavailable',code:'provider_failed'},502)
  await fulfillJson(route,{amount:25250,description:'Synthetic store',type:'expense'})
 })
 await page.goto('/')
 await page.locator('.app-desktop-fab').click()
 await page.getByRole('button',{name:'Transaction',exact:true}).click()
 const modal=page.getByRole('dialog',{name:'New Transaction',exact:true})
 await modal.locator('summary').click()
 await modal.locator('input[type=file]').setInputFiles({name:'receipt.png',mimeType:'image/png',buffer:Buffer.from('fixture receipt')})
 await expect(modal.getByLabel('Amount',{exact:true})).toHaveValue('25250')
 await expect(modal.getByLabel('Description',{exact:true})).toHaveValue('Synthetic store')
 expect(calls).toEqual(aiFixtures().slice(0,2).map(c=>c.id))
 await expect(modal.getByRole('status')).toContainText('Read by GPT')
 expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([])
})

test('AI connections: OpenRouter callback validates state and keeps provider key server-side',async({page})=>{
 const evidence=await installSyntheticBackend(page,'light');let connections=aiFixtures();let exchanges=0
 await page.route(`${backendOrigin}/functions/v1/manage-ai-connections`,async route=>{
  const body=route.request().postDataJSON()
  if(body.action==='list')return fulfillJson(route,{connections})
  if(body.action==='openrouter-exchange'){exchanges++;expect(body.verifier).toMatch(/^[\w-]{43,128}$/);connections.push({...aiFixtures()[0],id:'20000000-0000-4000-a000-000000000004',label:'OpenRouter signed in',provider:'openrouter',auth_method:'oauth'});return fulfillJson(route,{saved:true,id:connections[3].id})}
  await fulfillJson(route,{error:'Unexpected action'},400)
 })
 await page.goto('/settings?section=integrations')
 await expect(page.getByRole('region',{name:'AI connections'})).toBeVisible()
 await page.evaluate(({owner})=>sessionStorage.setItem(`rr-ai-openrouter-${owner}`,JSON.stringify({owner,verifier:'x'.repeat(64),state:'expected-state',expires:Date.now()+600000,headless:false,connection:{provider:'openrouter',label:'OpenRouter signed in',model:'test-model',auth_method:'oauth',endpoint:null,supports_images:true,enabled:true}})),{owner:syntheticUserId})
 await page.goto('/settings?section=integrations&ai_oauth=openrouter&code=fixture-code&state=wrong-state')
 await expect(page.getByRole('region',{name:'AI connections'}).getByRole('alert')).toContainText('did not match')
 expect(exchanges).toBe(0)
 await page.evaluate(({owner})=>sessionStorage.setItem(`rr-ai-openrouter-${owner}`,JSON.stringify({owner,verifier:'x'.repeat(64),state:'expected-state',expires:Date.now()+600000,headless:false,connection:{provider:'openrouter',label:'OpenRouter signed in',model:'test-model',auth_method:'oauth',endpoint:null,supports_images:true,enabled:true}})),{owner:syntheticUserId})
 await page.goto('/settings?section=integrations&ai_oauth=openrouter&code=fixture-code&state=expected-state')
 await expect(page.getByRole('region',{name:'AI connections'}).locator('.ai-cards')).toContainText('OpenRouter signed in')
 expect(exchanges).toBe(1);await expect(page).not.toHaveURL(/code=/)
 expect(evidence.tableMutations).toEqual([]);expect(evidence.unexpectedRpcs).toEqual([])
})


test('AI connections: another model reuses its connection without another sign-in',async({page})=>{
 await installSyntheticBackend(page,'dark');let connections=aiFixtures();const operations:string[]=[]
 await page.route(`${backendOrigin}/functions/v1/manage-ai-connections`,async route=>{
  const body=route.request().postDataJSON();if(body.action==='list')return fulfillJson(route,{connections})
  if(body.action==='models')return fulfillJson(route,{models:aiCatalogue});operations.push(body.action);expect(body.action).toBe('clone');expect(body.sourceId).toBe(connections[0].id);expect(body.apiKey).toBeUndefined()
  connections.push({...body.connection,id:'20000000-0000-4000-a000-000000000004',priority:3})
  await fulfillJson(route,{saved:true})
 })
 await page.goto('/settings?section=integrations')
 const panel=page.getByRole('region',{name:'AI connections',exact:true})
 await panel.getByRole('button',{name:'Open Claude connection'}).click();await page.getByRole('dialog').getByRole('button',{name:'Add another model',exact:true}).click()
 await page.getByRole('dialog').locator('.ai-more-options summary').click()
 await page.getByRole('dialog').getByLabel('AI connection name',{exact:true}).fill('Second Claude')
 await page.getByRole('dialog').getByLabel('AI model ID',{exact:true}).fill('another-model')
 await expect(page.getByRole('dialog').getByLabel('AI API key',{exact:true})).toHaveCount(0)
 await page.getByRole('dialog').getByRole('button',{name:'Save without testing',exact:true}).click()
 await expect(page.getByRole('dialog')).toHaveCount(0)
 await expect(panel.locator('.ai-cards>button')).toHaveCount(4);expect(operations).toEqual(['clone'])
})
test('AI connections: OpenRouter reconnect replaces the same connection and preserves priority',async({page})=>{
 const evidence=await installSyntheticBackend(page,'light');const connection={...aiFixtures()[1],provider:'openrouter',auth_method:'oauth',label:'Existing OpenRouter',verification_status:'failed',verification_failure:'access'}
 let exchanges=0
 await page.route(`${backendOrigin}/functions/v1/manage-ai-connections`,async route=>{
  const b=route.request().postDataJSON();if(b.action==='list')return fulfillJson(route,{connections:[aiFixtures()[0],connection]})
  if(b.action==='models')return fulfillJson(route,{models:aiCatalogue})
  expect(b.action).toBe('openrouter-exchange');expect(b.connection.id).toBe(connection.id);expect(b.connection.model).toBe(connection.model);exchanges++
  return fulfillJson(route,{saved:true,id:connection.id})
 })
 await page.goto('/settings?section=integrations')
 await page.getByRole('button',{name:'Open Existing OpenRouter connection'}).click();await expect(page.getByRole('dialog').getByRole('button',{name:'Reconnect',exact:true})).toBeVisible()
 await page.evaluate(({owner,connection})=>sessionStorage.setItem(`rr-ai-openrouter-${owner}`,JSON.stringify({owner,verifier:'x'.repeat(64),state:'reconnect-state',expires:Date.now()+600000,headless:false,connection})),{owner:syntheticUserId,connection})
 await page.goto('/settings?section=integrations&ai_oauth=openrouter&code=fixture-code&state=reconnect-state')
 const panel=page.getByRole('region',{name:'AI connections',exact:true})
 await expect(panel.getByRole('status')).toContainText('credentials saved')
 await expect(panel.locator('.ai-cards>button')).toHaveCount(2);await expect(panel.locator('.ai-cards>button').first()).toContainText('Claude')
 expect(exchanges).toBe(1);expect(evidence.tableMutations).toEqual([])
})

test('AI connections: local failure falls back to cloud; app quota stops the chain',async({page})=>{
 const evidence=await installSyntheticBackend(page,'light');const local={...aiFixtures()[0],provider:'ollama',auth_method:'local',endpoint:'https://local-ai.test.invalid',label:'Local model'}
 let cloudCalls=0,localCalls=0,quota=false
 await page.route(`${backendOrigin}/functions/v1/manage-ai-connections`,async route=>{const body=route.request().postDataJSON();await fulfillJson(route,body.action==='list'?{connections:[local,aiFixtures()[1],aiFixtures()[2]]}:{allowed:true})})
 await page.route('https://local-ai.test.invalid/**',async route=>{
  if(route.request().method()==='POST'){localCalls++;expect(route.request().headers().authorization).toBeUndefined()}
  await route.fulfill({status:route.request().method()==='OPTIONS'?204:502,headers:{'access-control-allow-origin':'*','access-control-allow-methods':'POST,OPTIONS','access-control-allow-headers':'content-type'},body:route.request().method()==='OPTIONS'?'':'{}'})
 })
 await page.route(`${backendOrigin}/functions/v1/scan-receipt`,async route=>{cloudCalls++;await fulfillJson(route,quota?{error:'Scan limit reached'}:{amount:99,description:'Fallback store',type:'expense'},quota?429:200)})
 await page.goto('/');await page.locator('.app-desktop-fab').click();await page.getByRole('button',{name:'Transaction',exact:true}).click()
 const modal=page.getByRole('dialog',{name:'New Transaction',exact:true});await modal.locator('summary').click()
 const file={name:'receipt.png',mimeType:'image/png',buffer:Buffer.from('fixture receipt')}
 await modal.locator('input[type=file]').setInputFiles(file)
 await expect(modal.getByLabel('Amount',{exact:true})).toHaveValue('99');expect(localCalls).toBe(1);expect(cloudCalls).toBe(1)
 quota=true;await modal.locator('input[type=file]').setInputFiles(file)
 await expect(modal.getByText('This scan limit has been reached. Try again later.',{exact:true})).toBeVisible()
 expect(cloudCalls).toBe(2);expect(localCalls).toBe(2)
 expect(evidence.tableMutations).toEqual([])
})

for(const width of [1440,390])test(`AI setup modal: compact cards, persona and supported reasoning ${width}`,async({page})=>{
 const evidence=await installSyntheticBackend(page,'light');await page.setViewportSize({width,height:900})
 let persona='Be candid and concise',connections:any[]=[{...aiFixtures()[1],provider:'openrouter',auth_method:'oauth',model:'economy/free',reasoning_effort:'none'}]
 const writes:any[]=[]
 await page.route(`${backendOrigin}/functions/v1/manage-ai-connections`,async route=>{
  const b=route.request().postDataJSON()
  if(b.action==='list')return fulfillJson(route,{connections,persona})
  if(b.action==='models')return fulfillJson(route,{models:[{id:'paid/model',label:'Paid',images:true,inputPrice:0.000001,outputPrice:0.000003,reasoning:null},...aiCatalogue]})
  writes.push(b)
  if(b.action==='save-persona'){persona=b.persona;return fulfillJson(route,{persona,saved:true})}
  if(b.action==='save'){connections=connections.map(c=>c.id===b.connection.id?{...c,...b.connection}:c);return fulfillJson(route,{saved:true,id:connections[0].id})}
  return fulfillJson(route,{error:'Unexpected action'},400)
 })
 await page.goto('/settings?section=integrations')
 const panel=page.getByRole('region',{name:'AI connections',exact:true})
 await expect(panel.getByRole('link',{name:'Open Financial Adviser'})).toHaveCount(0)
 await expect(page.getByRole('dialog')).toHaveCount(0)
 const card=panel.getByRole('button',{name:'Open GPT connection'})
 await expect(card).toBeVisible();expect((await card.boundingBox())!.width).toBeLessThan(340)
 await panel.getByRole('button',{name:'Choose adviser persona'}).click();await page.getByRole('dialog').getByRole('radio',{name:'Custom',exact:true}).check();await page.getByRole('dialog').getByRole('textbox',{name:'Adviser persona',exact:true}).fill('Use Malayalam, challenge my assumptions and be concise.')
 await page.getByRole('dialog').getByRole('button',{name:'Save persona'}).click()
 await page.reload({waitUntil:'commit'});await expect(panel.getByRole('button',{name:'Choose adviser persona'})).toContainText('Custom');await panel.getByRole('button',{name:'Choose adviser persona'}).click();await expect(page.getByRole('dialog').getByRole('textbox',{name:'Adviser persona',exact:true})).toHaveValue(persona);await page.getByRole('button',{name:'Close adviser style'}).click()
 await panel.getByRole('button',{name:'Add AI',exact:true}).click()
 let dialog=page.getByRole('dialog');await expect(dialog).toContainText('Choose how you want to connect')
 await dialog.getByRole('button',{name:/^OpenRouter/}).click()
 await expect(dialog.getByLabel('Available AI models',{exact:true})).toHaveValue('economy/free')
 await expect(dialog.getByLabel('AI reasoning level',{exact:true})).toHaveValue('none')
 await expect(dialog.getByRole('button',{name:'Save without testing',exact:true})).toHaveCount(0)
 const box=(await dialog.boundingBox())!;expect(box.x).toBeGreaterThanOrEqual(0);expect(box.y).toBeGreaterThanOrEqual(0);expect(box.y+box.height).toBeLessThan(900-(width===390?85:10))
 expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1)
 await page.screenshot({path:`.qa-checkpoints/ai-setup-modal-${width}.png`,animations:'disabled'})
 await page.getByRole('button',{name:'Close AI connection'}).click();await card.click()
 dialog=page.getByRole('dialog');await expect(dialog).toContainText('OpenRouter account')
 await dialog.getByLabel('AI reasoning level',{exact:true}).selectOption('high')
 await dialog.getByRole('button',{name:'Save without testing',exact:true}).click()
 await expect(page.getByRole('dialog')).toHaveCount(0)
 await expect(panel.getByRole('button',{name:'Add AI',exact:true})).toBeEnabled()
 expect(writes.map(b=>b.action)).toEqual(['save-persona','save']);expect(writes[1].connection.reasoning_effort).toBe('high')
 await page.reload({waitUntil:'commit'});await card.click();await expect(page.getByRole('dialog').getByLabel('AI reasoning level',{exact:true})).toHaveValue('high')
 expect(evidence.tableMutations).toEqual([])
})

for(const family of ['openai','anthropic','gemini','xai'])test(`AI cloud routes: ${family} uses explicit OpenRouter sign-in without a desktop`,async({page})=>{
 const evidence=await installSyntheticBackend(page,'light')
 const meta:any={openai:['OpenAI / GPT','openai/gpt-free','GPT'],anthropic:['Claude','anthropic/claude-small','Claude'],gemini:['Google Gemini','google/gemini-fast','Gemini'],xai:['Grok / xAI','x-ai/grok-small','Grok']}
 const current={...aiFixtures()[0],provider:'openrouter',auth_method:'oauth',label:'My router',model:'openrouter/auto'}
 let connections:any[]=[current],saved:any
 await page.route(`${backendOrigin}/functions/v1/manage-ai-connections`,async route=>{
  const b=route.request().postDataJSON()
  if(b.action==='list')return fulfillJson(route,{connections})
  if(b.action==='models')return fulfillJson(route,{models:Object.values(meta).map((m:any)=>({id:m[1],label:m[2],images:false,inputPrice:0,outputPrice:0,reasoning:null}))})
  expect(b.action).toBe('clone');expect(b.sourceId).toBe(current.id);expect(b.apiKey).toBeUndefined();saved=b.connection
  connections.push({...saved,id:aiFixtures()[1].id,priority:1});return fulfillJson(route,{id:aiFixtures()[1].id,saved:true})
 })
 await page.goto('/settings?section=integrations');await page.getByRole('button',{name:'Add AI',exact:true}).click()
 await page.getByRole('dialog').getByRole('button',{name:meta[family][0],exact:false}).click()
 const dialog=page.getByRole('dialog');await expect(dialog).toContainText('not your')
 await expect(dialog.getByLabel('Available AI models',{exact:true})).toHaveValue(meta[family][1])
 expect(await dialog.getByLabel('Available AI models',{exact:true}).locator('option').count()).toBe(2)
 await expect(dialog.getByRole('button',{name:/Continue with ChatGPT|Continue with Claude|Continue with Gemini|Continue with Grok/})).toHaveCount(0)
 await dialog.locator('.ai-cloud-route summary').click();await expect(dialog.locator('.ai-cloud-route')).toContainText(family==='anthropic'?'does not offer':family==='gemini'?'OAuth client':family==='openai'?'eligible':'not configured')
 await dialog.getByRole('button',{name:'Save without testing',exact:true}).click()
 expect(saved.provider).toBe('openrouter');expect(saved.auth_method).toBe('oauth');expect(saved.model).toBe(meta[family][1]);expect(saved.label).toBe(`${meta[family][2]} via OpenRouter`)
 expect(evidence.tableMutations).toEqual([])
})
for(const width of [1440,390])test(`AI preferences: presets, custom draft and cancel ordering ${width}`,async({page})=>{
 const evidence=await installSyntheticBackend(page,'light');await page.setViewportSize({width,height:900})
 let persona='My existing custom persona';const changes:any[]=[]
 await page.route(`${backendOrigin}/functions/v1/manage-ai-connections`,async route=>{
  const b=route.request().postDataJSON();if(b.action==='list')return fulfillJson(route,{connections:aiFixtures(),persona})
  if(b.action==='save-persona'){persona=b.persona;changes.push(b);return fulfillJson(route,{persona,saved:true})}
  throw new Error('Cancel must not mutate fallback order')
 })
 await page.goto('/settings?section=integrations')
 const panel=page.getByRole('region',{name:'AI connections',exact:true})
 await expect(panel.locator('textarea,.ai-order-list')).toHaveCount(0)
 await panel.getByRole('button',{name:'Choose adviser persona'}).click()
 let dialog=page.getByRole('dialog');await expect(dialog.getByRole('radio')).toHaveCount(6)
 await dialog.getByRole('radio',{name:'Coach',exact:true}).check();await expect(dialog.getByRole('textbox',{name:'Adviser persona'})).toHaveCount(0)
 await dialog.getByRole('radio',{name:'Custom',exact:true}).check();await expect(dialog.getByRole('textbox',{name:'Adviser persona'})).toHaveValue(persona)
 await dialog.getByRole('textbox',{name:'Adviser persona'}).fill('My unsaved draft')
 await dialog.getByRole('button',{name:'Cancel',exact:true}).click();await panel.getByRole('button',{name:'Choose adviser persona'}).click()
 dialog=page.getByRole('dialog');await expect(dialog.getByRole('textbox',{name:'Adviser persona'})).toHaveValue(persona)
 await dialog.getByRole('radio',{name:'Goal planner',exact:true}).check();await dialog.getByRole('button',{name:'Save persona'}).click()
 await expect(panel.getByRole('button',{name:'Choose adviser persona'})).toContainText('Goal planner')
 await panel.getByRole('button',{name:'Manage fallback order'}).click();dialog=page.getByRole('dialog')
 await dialog.getByRole('button',{name:'Move Gemini up'}).click();await expect(dialog.locator('.ai-order-list>li').nth(1)).toContainText('Gemini')
 await dialog.getByRole('button',{name:'Cancel',exact:true}).click();await panel.getByRole('button',{name:'Manage fallback order'}).click()
 await expect(page.getByRole('dialog').locator('.ai-order-list>li').nth(1)).toContainText('GPT')
 expect(changes.map(c=>c.action)).toEqual(['save-persona']);expect(evidence.tableMutations).toEqual([])
 await page.getByRole('button',{name:'Close fallback order'}).click()
 await page.screenshot({path:`.qa-checkpoints/integrations-layout-${width}.png`,fullPage:true,animations:'disabled'})
})

test('speed: long reports draw 50 entries at a time while totals and count cover all of them',async({page})=>{
  await installSyntheticBackend(page)
  const rows=Array.from({length:120},(_,index)=>({...syntheticTransactions[0],id:`speed-${index}`,amount:10,fee_amount:0,from_account_id:syntheticAccountId,to_account_id:null,description:`Speed entry ${index}`,created_at:new Date().toISOString()}))
  await page.route('**/rest/v1/transactions?*',route=>route.request().method()==='GET'?fulfillJson(route,rows):route.fallback())
  await page.goto('/reports')
  const entries=page.locator('tbody tr')
  await expect(entries).toHaveCount(50)
  await expect(page.getByText(/^Showing 120 entries/)).toBeVisible()
  await expect(page.locator('.surface-panel',{hasText:'Expenses incl. fees'}).getByText(formatINR(1200)).first()).toBeAttached()
  await page.getByRole('button',{name:/^Show next 50/}).click()
  await expect(entries).toHaveCount(100)
  await page.getByRole('button',{name:/^Show next 20/}).click()
  await expect(entries).toHaveCount(120)
  await expect(page.getByRole('button',{name:/^Show next/})).toHaveCount(0)
  await page.getByRole('button',{name:'All',exact:true}).click()
  await expect(entries).toHaveCount(50)
})

test('speed: page-wide color fades run only while the theme changes',async({page})=>{
  await installSyntheticBackend(page,'light')
  await page.goto('/accounts')
  const heading=page.getByRole('heading',{name:'Accounts',exact:true}).first()
  await expect(heading).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-theme','light')
  const fade=()=>heading.evaluate(element=>getComputedStyle(element).transitionDuration)
  expect(await fade()).toBe('0s')
  await page.evaluate(()=>{document.documentElement.dataset.themeFading=''})
  expect(await fade()).toBe('0.32s')
  await page.evaluate(()=>window.dispatchEvent(new Event('rr:profile-reset')))
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark')
  await expect.poll(fade).toBe('0s')
})

test('speed: reduced motion applies size changes at once',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'})
  await installSyntheticBackend(page)
  await page.goto('/accounts')
  const heading=page.getByRole('heading',{name:'Accounts',exact:true}).first()
  await expect(heading).toBeVisible()
  const resized=await heading.evaluate(element=>{
    const before=getComputedStyle(element).fontSize
    element.style.fontSize='11px'
    return {before,after:getComputedStyle(element).fontSize}
  })
  expect(resized.before).not.toBe('11px')
  expect(resized.after,'reduced motion must not delay size changes').toBe('11px')
})

test('speed: phones draw no glass blur and the solid bottom bar stays readable',async({page})=>{
  test.setTimeout(60_000)
  await installSyntheticBackend(page,'light')
  await page.setViewportSize({width:390,height:844})
  const nav=page.locator('.app-mobile-nav')
  for(const path of ['/','/ledger','/reports','/calendar','/accounts']){
    await page.goto(path)
    await expect(nav).toBeVisible()
    await expect(page.locator('main h1, main h2').first()).toBeVisible()
    const blurred=await page.evaluate(()=>[...document.querySelectorAll('body *')].filter(element=>element.getBoundingClientRect().width>0&&[null,'::before','::after'].some(part=>getComputedStyle(element,part).backdropFilter!=='none')).map(element=>String(element.getAttribute('class'))))
    expect(blurred,path).toEqual([])
  }
  for(const [theme,ink] of [['light','dark-ink'],['dark','light-ink']] as const){
    if(theme==='dark') await page.evaluate(()=>window.dispatchEvent(new Event('rr:profile-reset')))
    await expect(page.locator('html')).toHaveAttribute('data-theme',theme)
    await expect(nav).toHaveAttribute('data-contrast',ink)
    await expect(page.locator('.app-mobile-fab')).toHaveAttribute('data-contrast',ink)
    // A solid bar hides whatever scrolls behind it, so the theme's ink is always the right one.
    await expect.poll(()=>nav.evaluate(element=>{
      const canvas=document.createElement('canvas').getContext('2d',{willReadFrequently:true})!
      canvas.fillStyle=getComputedStyle(element).backgroundColor;canvas.fillRect(0,0,1,1)
      const [red,green,blue,alpha]=canvas.getImageData(0,0,1,1).data
      return alpha===255?((red+green+blue)/3>127?'light':'dark'):'see-through'
    })).toBe(theme)
  }
})
