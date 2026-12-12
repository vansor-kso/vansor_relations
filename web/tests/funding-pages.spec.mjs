import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { handleApi } from '../../review/api.js'
import { LocalDatabase } from '../../review/local-database.js'

test.use({ timezoneId: 'Europe/Copenhagen' })

/** Each browser gets the real review API backed by its own temporary in-memory database. */
async function workspace(page) {
  const db = new LocalDatabase()
  db.migrate(fileURLToPath(new URL('../../drizzle/', import.meta.url)))
  page.on('close', () => db.close())
  async function api(path, method = 'GET', body) {
    const origin = 'https://review.example.test'
    return handleApi(new Request(origin + path, {
      method, body, headers: { Origin: origin, 'Content-Type': 'application/json', 'oai-authenticated-user-id': 'test-owner' },
    }), { DB: db })
  }
  await page.route('**/api/v1/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const result = await api(url.pathname + url.search, request.method(), request.postData())
    await route.fulfill({ status: result.status, contentType: 'application/json', body: await result.text() })
  })
  await api('/api/v1/bootstrap')
  return async (kind, name, data) => {
    const result = await api('/api/v1/records', 'POST', JSON.stringify({ kind, name, data }))
    const payload = await result.json()
    expect(result.status, JSON.stringify(payload.error)).toBe(201)
    return payload.record
  }
}

test('funding map drawer opens the full page and preserves phase and internal times', async ({ page }) => {
  const create = await workspace(page)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const record = await create('funding', 'Example research grant', {
    amountMax: 50000, currency: 'EUR', latitude: 53, longitude: 2,
    deadlines: [{ id: 'main', name: 'Full proposal', dueAt: '2040-01-12', time: '14:00', timezone: 'Europe/Copenhagen', dateStatus: 'confirmed' }],
    scheduledDates: [{ id: 'review', label: 'Internal review', dueAt: '2040-02-01T12:00:00Z' }],
    applications: [{ name: 'First round', status: 'awarded', currency: 'EUR', requestedAmount: 40000, awardedAmount: 25000, payments: [{ amount: 3000, receivedAt: '2026-01-16' }] }],
    documentChecklist: ['untouched', 'underway', 'done', 'blocked'].map(workflowState => ({ id: workflowState, label: workflowState, category: 'proposal', workflowState })),
  })
  await create('document', 'Example call text', { relatedIds: [record.id] })
  await create('interaction', 'Logged example correspondence', { channel: 'email', completed: true, relatedIds: [record.id] })
  await page.goto('/#map')
  await page.getByRole('button', { name: 'Browse records' }).click()
  await page.locator('.map-result-title').filter({ hasText: record.name }).click()
  await page.getByRole('button', { name: 'Open full page', exact: true }).click()
  await expect(page).toHaveURL(new RegExp('#map/' + record.id + '/page$'))
  const full = page.locator('.full-record-page')
  await expect(full.locator('.funding-cutoff')).toContainText('14:00 · Europe/Copenhagen')
  await expect(full.locator('.funding-money-summary')).toContainText('3,000')
  const nav = full.locator('.full-record-section-links')
  await nav.getByText('Applications').click()
  await expect(full.locator('[data-record-section="applications"]')).toBeFocused()
  await nav.getByText('Documents').click()
  await expect(full.locator('[data-record-section=documents]').getByText('Example call text').first()).toBeVisible()
  for (const color of ['white', 'yellow', 'green', 'red']) {
    await expect(full.locator('.document-workflow-control.workflow-' + color)).toBeVisible()
  }
  await nav.getByText('Emails').click()
  await expect(full.locator('[data-record-section="emails"]')).toContainText('Logged example correspondence')
  await nav.getByText('Summary').click()
  await full.getByText('Edit dates and times').click()
  const phase = page.locator('.funding-phases-editor')
  await expect(phase).toBeVisible()
  // NcModal installs its keyboard focus trap when the entry transition finishes.
  await expect(page.locator('.fade-enter-active')).toHaveCount(0)
  await phase.getByText('Show all dates & times').click()
  await phase.locator('input[type=time]').fill('15:30')
  await page.locator('.scheduled-date-editor-row input[type=datetime-local]').fill('2040-02-01T15:45')
  const saved = page.waitForResponse(res => res.request().method() === 'PUT' && res.url().endsWith(record.id))
  await page.getByRole('button', { name: 'Save changes' }).click()
  const data = (await (await saved).json()).record.data
  expect(data.deadlines[0].time).toBe('15:30')
  expect(Date.parse(data.scheduledDates[0].dueAt)).toBe(Date.parse('2040-02-01T14:45:00Z'))
  await expect(full.locator('.funding-cutoff')).toContainText('15:30')
  await full.getByText('Back to list / map').click()
  await expect(page.locator('.map-page')).toBeVisible()
  expect(errors).toEqual([])
})

test('overview controls page each list independently and reset on changing filters', async ({ page }) => {
  const create = await workspace(page)
  for (let i = 0; i < 10; i++) await create('task', 'Overdue example ' + i, { dueAt: '2020-01-06' })
  await page.goto('/#overview')
  const actions = page.getByRole('navigation', { name: 'Next actions pagination' })
  const dates = page.getByRole('navigation', { name: 'Coming up pagination' })
  await actions.getByText('Next', { exact: true }).click()
  await expect(actions).toContainText('7–')
  await expect(dates).toContainText('1–4')
  await dates.locator('select').selectOption('2')
  await expect(dates).toContainText('5–')
  await expect(actions).toContainText('7–')
  await page.locator('#overview-period').selectOption('90')
  await expect(actions).toContainText('1–6')
  await expect(dates).toContainText('1–4')
})

test('both the name and Open button lead to a full page for undated opportunities', async ({ page }) => {
  const create = await workspace(page)
  const rolling = await create('funding', 'Example rolling route', { deadlineStatus: 'rolling' })
  const unknown = await create('funding', 'Example unannounced route', { deadlineStatus: 'awaiting' })
  await page.goto('/#funding-opportunities')
  const full = page.locator('.full-record-page')
  await page.getByRole('button', { name: rolling.name, exact: true }).click()
  await expect(full.locator('.funding-cutoff')).toContainText('Rolling')
  await expect(page).toHaveURL(new RegExp('#funding-opportunities/' + rolling.id + '/page$'))
  await full.getByText('Back to list / map').click()
  await page.getByRole('button', { name: 'Open full page for ' + unknown.name }).click()
  await expect(full.locator('.funding-cutoff')).toContainText('Awaiting announcement')
  await expect(page).toHaveURL(new RegExp('#funding-opportunities/' + unknown.id + '/page$'))
})

test('select a particular application round from the map drawer and the application list', async ({ page }) => {
  const create = await workspace(page)
  const record = await create('funding', 'Regional innovation grant', {
    amountMax: 220000, currency: 'EUR', latitude: 53, longitude: 2,
    applications: [
      { name: 'Research round', status: 'draft', currency: 'EUR', requestedAmount: 50000 },
      { name: 'Prototype round', status: 'awarded', currency: 'EUR', requestedAmount: 70000, awardedAmount: 60000 },
    ],
  })
  const active = page.locator('.full-record-page .funding-application-card').filter({ hasText: 'Prototype round' })
  await page.goto('/#map')
  await page.getByRole('button', { name: 'Browse records' }).click()
  await page.locator('.map-result-title').filter({ hasText: record.name }).click()
  await page.getByRole('button', { name: 'Open application Prototype round' }).click()
  await expect(active).toBeFocused()
  await expect(active).toBeInViewport()
  await expect(page).toHaveURL(new RegExp('#map/' + record.id + '/page$'))
  await page.goto('/#funding-applications')
  await page.getByRole('button', { name: 'Prototype round', exact: true }).click()
  await expect(active).toBeFocused()
  await expect(page).toHaveURL(new RegExp('#funding-applications/' + record.id + '/page$'))
  await page.locator('.full-record-page').getByText('Back to list / map').click()
  await page.getByRole('button', { name: 'Open application Research round' }).click()
  await expect(page.locator('.full-record-page .funding-application-card').first()).toBeFocused()
})

test('linked documents and logged correspondence are accessible directly from the grant', async ({ page }) => {
  const create = await workspace(page)
  const grant = await create('funding', 'Regional innovation grant', { amountMax: 120000, currency: 'EUR' })
  await create('document', 'Research budget', { relatedIds: [grant.id], fileId: 7 })
  await create('document', 'Programme guide', { relatedIds: [grant.id], url: 'https://guide.example.invalid/programme' })
  await create('interaction', 'Eligibility confirmed', { channel: 'email', completed: true,
    relatedIds: [grant.id], summary: 'Our proposal is eligible for the prototype round.' })
  let allowed = true
  await page.route('**/api/v1/files/7', route => route.fulfill(allowed
    ? { json: { file: { id: 7, url: '/index.php/f/7' } } }
    : { status: 404, json: { error: { message: 'This file is unavailable' } } }))
  await page.route('**/index.php/f/7', route => route.fulfill({ body: 'Accessible file' }))
  await page.goto('/#funding-opportunities')
  await page.getByRole('button', { name: grant.name, exact: true }).click()
  const nav = page.locator('.full-record-section-links')
  await nav.getByText('Documents').click()
  const file = page.getByRole('button', { name: 'Open Research budget in Files' })
  await expect(page.locator('.linked-document-row a')).toHaveAttribute('href', 'https://guide.example.invalid/programme')
  const opened = page.context().waitForEvent('page')
  await file.click()
  const popup = await opened
  await expect(popup).toHaveURL(/\/index.php\/f\/7$/)
  await popup.close()
  allowed = false
  await file.click()
  await expect(page.getByText('This file is unavailable').first()).toBeVisible()
  expect(page.context().pages()).toHaveLength(1)
  await nav.getByText('Emails').click()
  await page.locator('.logged-email summary').click()
  await expect(page.locator('.logged-email p')).toHaveText('Our proposal is eligible for the prototype round.')
})

test('mail text is private, inert and paginated, and lost access clears previously visible messages', async ({ page }) => {
  const create = await workspace(page)
  const grant = await create('funding', 'Renewable energy demonstration grant', { currency: 'EUR' })
  let allowed = true
  let bodyReads = 0
  let remoteLoads = 0
  const publicApi = {
    accountsUrl: '/cloud/ocs/v2.php/apps/mail/account/list',
    mailboxesUrl: '/cloud/ocs/v2.php/apps/mail/ocs/mailboxes',
    messagesUrlTemplate: '/cloud/ocs/v2.php/apps/mail/ocs/mailboxes/{mailboxId}/messages',
    threadUrlTemplate: '/cloud/index.php/apps/mail/box/{mailboxId}/thread/{messageId}',
  }
  const grantMail = 'funding@programme.example.invalid'
  const account = { id: 1, email: 'office@team.example.invalid', aliases: [], isDelegated: false }
  const envelopes = Array.from({ length: 26 }, (_, i) => ({
    databaseId: i + 1, mailboxId: 10, dateInt: 1775606400 + i * 86400,
    subject: i === 25 ? 'Review of your demonstration proposal' : 'Programme update ' + (i + 1),
    previewText: 'Please see the latest notes from the programme team.',
    from: [{ email: grantMail, label: 'Programme office' }], to: [{ email: account.email }],
    cc: [], bcc: [{ email: 'private@example.invalid' }], flags: {},
  }))
  await page.route('**/api/v1/integrations/records/*/mail?**', route => route.fulfill({ json: {
    available: allowed, status: allowed ? 'query-plan' : 'disabled', execution: 'client-public-ocs',
    workspaceId: 'test', viewerId: 'viewer', recordId: grant.id, recordRevision: grant.revision,
    direction: 'both', limit: 25, accountId: null, ruleCount: 1, effectiveRules: { addresses: [grantMail], domains: [] },
    publicApi, openMailUrl: '/cloud/index.php/apps/mail/', items: [], nextCursor: null,
  } }))
  await page.route('**/cloud/ocs/v2.php/apps/mail/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    expect(request.method()).toBe('GET')
    let data
    if (path === publicApi.accountsUrl) data = [account]
    else if (path === publicApi.mailboxesUrl) data = [{ databaseId: 10, accountId: 1, specialUse: ['inbox'] }]
    else if (path.endsWith('/mailboxes/10/messages')) data = envelopes
    else {
      expect(path).toBe('/cloud/ocs/v2.php/apps/mail/message/26')
      bodyReads++
      const { databaseId, mailboxId, ...envelope } = envelopes.at(-1)
      data = { ...envelope, id: databaseId, hasHtmlBody: true,
        body: '<style>hidden text</style><p>Hello team,</p><p>Your proposal is ready for review. Please check <b>costs &amp; timing</b>.</p><img src="https://tracker.example.invalid/pixel"><script>hidden code</script>' }
    }
    return route.fulfill({ json: { ocs: { meta: { statuscode: 100 }, data } } })
  })
  await page.route('https://tracker.example.invalid/**', route => { remoteLoads++; return route.abort() })
  await page.goto('/#funding-opportunities')
  await page.getByRole('button', { name: grant.name, exact: true }).click()
  await page.locator('.full-record-section-links').getByText('Emails').click()
  const panel = page.locator('.record-mail-panel')
  const paging = panel.getByRole('navigation', { name: 'Email pagination' })
  await expect(panel.locator('.mail-message')).toHaveCount(5)
  await expect(paging).toContainText('1–5 of 25+')
  expect(bodyReads).toBe(0)
  await panel.getByText('Read here', { exact: true }).first().click()
  await expect(panel.locator('.mail-reader')).toContainText('costs & timing')
  await expect(panel.locator('.mail-reader img, .mail-reader script')).toHaveCount(0)
  await expect(panel).not.toContainText(/private@example|hidden text|hidden code/)
  expect(remoteLoads).toBe(0)
  expect(bodyReads).toBe(1)
  await paging.getByText('Next').click()
  await expect(paging).toContainText('6–10')
  await expect(panel.locator('.mail-reader')).toHaveCount(0)
  await paging.getByText('Previous').click()
  await expect(paging).toContainText('1–5')
  for (let i = 0; i < 5; i++) await paging.getByText('Next').click()
  await expect(paging).toContainText('26–26 of 26')
  await expect(panel.locator('.mail-message')).toHaveCount(1)
  await panel.getByRole('button', { name: 'Refresh related emails' }).click()
  await expect(paging).toContainText('1–5 of 25+')
  for (let i = 0; i < 4; i++) await paging.getByText('Next').click()
  await expect(paging).toContainText('21–25')
  allowed = false
  await paging.getByText('Next').click()
  await expect(panel).toContainText('Email tracking is paused')
  await expect(panel.locator('.mail-message')).toHaveCount(0)
})
