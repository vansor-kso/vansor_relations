import { expect, test } from '@playwright/test'

/** Keep the coverage and cluster fixtures independent of prior review sessions. */
async function mapFixture(page) {
  const record = (id, kind, name, data = {}) => ({
    id, kind, name, data, roles: [], tags: [], revision: 1, status: 'active', priority: 'normal', visibility: 'workspace',
  })
  const items = [
    record('org', 'organization', 'Example laboratory'),
    record('site', 'site', 'Example address', { organizationId: 'org', latitude: 50, longitude: 8 }),
    record('contact', 'person', 'Example colleague'),
    record('grant', 'funding', 'Example grant', { latitude: 50, longitude: 8, stage: 'researching' }),
    record('idea', 'initiative', 'Example concept', { initiativeType: 'idea', relatedIds: ['org'] }),
  ]
  await page.route('**/api/v1/records?*', route => route.fulfill({ json: { items, total: items.length } }))
  await page.goto('/#map')
}

for (const width of [1280, 390]) {
  test('map opens linked records in place and lets a stakeholder pick a location at ' + width + 'px', async ({ page }) => {
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.setViewportSize({ width, height: 815 })
    await mapFixture(page)
    await page.locator('.map-layer-bar label').filter({ hasText: 'Products' }).click()
    const marker = page.locator('.vansor-pin-container')
    await expect(marker).toHaveAttribute('aria-label', /3 locations/)
    await marker.hover()
    const tooltip = page.locator('.vansor-tooltip')
    await expect(tooltip).toBeVisible()
    const bounds = await page.locator('.map-surface').boundingBox()
    const box = await tooltip.boundingBox()
    expect(box.x).toBeGreaterThanOrEqual(bounds.x)
    expect(box.y).toBeGreaterThanOrEqual(bounds.y)
    expect(box.x + box.width).toBeLessThanOrEqual(bounds.x + bounds.width)
    expect(box.y + box.height).toBeLessThanOrEqual(bounds.y + bounds.height)
    await marker.click()
    const results = page.locator('.map-result-title')
    await expect(results).toHaveCount(3)
    await results.filter({ hasText: 'Example concept' }).click()
    await expect(page).toHaveURL(/#map\/idea$/)
    await expect(page.locator('.relations-record-sidebar')).toBeVisible()
    await expect(page.locator('.relations-record-sidebar.slide-right-enter-active')).toHaveCount(0)
    await page.goto('/#map')
    await page.getByRole('button', { name: 'Filters', exact: true }).click()
    await page.getByLabel('Location coverage').selectOption('unmapped')
    await expect(results).toHaveCount(1)
    await page.getByRole('button', { name: 'Add location on map' }).click()
    await page.getByText('Choose location on map', { exact: true }).click()
    await page.locator('.location-picker-surface.leaflet-container').click({ position: { x: 126, y: 148 } })
    await expect(page.locator('.location-picker [role=status]')).toHaveText(/Selected coordinates/)
    expect(errors).toEqual([])
  })
}
