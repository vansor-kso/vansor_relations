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
