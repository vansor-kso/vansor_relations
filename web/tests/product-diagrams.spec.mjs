import { expect, test } from '@playwright/test'

/** Use fictional, read-only portfolio responses without changing the review database. */
async function portfolio(page) {
  const fixture = (id, name, kind, data) => ({ id, name, kind, status: 'active', data, tags: [], roles: [], revision: 1, priority: 'normal', visibility: 'workspace' })
  const items = [
    fixture('alpha', 'Alpha project', 'initiative', { initiativeType: 'product', stage: 'planned', trl: 4, dueAt: '2027-09-21', relatedIds: ['beta', 'lab'] }),
    fixture('beta', 'Beta concept', 'initiative', { initiativeType: 'idea', stage: 'idea', trl: 2 }),
    fixture('lab', 'Example lab', 'organization', {}),
  ]
  await page.route('**/api/v1/records?*', route => route.fulfill({ json: { items, total: items.length } }))
  await page.goto('/#products')
}

for (const width of [1440, 390]) {
  test('product and idea pages, roadmap and interactive links at ' + width + 'px', async ({ page }) => {
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.setViewportSize({ width, height: 900 })
    await portfolio(page)
    await page.getByRole('button', { name: 'Roadmap', exact: true }).click()
    const stages = page.locator('.roadmap-stages')
    await expect(stages.locator('.stage-node')).toHaveCount(2)
    await stages.getByLabel('Roadmap labels').selectOption('type')
    await expect(stages.locator('.stage-node small')).toHaveText(['Idea', 'Product'])
    await stages.locator('[data-stage="planned"]').first().click()
    await expect(stages.locator('.stage-node')).toHaveCount(1)
    await stages.getByRole('button', { name: 'Plan Alpha project stage and dates' }).click()
    await expect(stages.getByLabel('Stage for Alpha project')).toHaveValue('planned')
    await stages.getByRole('button', { name: 'Show all stages' }).click()
    expect(await stages.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThan(2)
    await page.getByRole('button', { name: 'Priorities', exact: true }).click()
    const product = page.locator('.product-comparison tr').filter({ hasText: 'Alpha project' })
    await product.getByRole('button', { name: 'Open full page' }).click()
    await expect(page).toHaveURL(/#products\/alpha\/page$/)
    const links = page.locator('.product-links')
    await expect(links.locator('.link-leaf')).toHaveCount(2)
    await links.getByRole('button', { name: /Stakeholders/ }).click()
    await expect(links.getByText('Example lab')).toHaveCount(0)
    await links.getByLabel('Connection labels').selectOption('status')
    await expect(links.locator('.link-leaf small')).toHaveText('Active')
    expect(await links.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThan(2)
    await links.locator('.link-leaf button').click()
    await expect(page).toHaveURL(/#products\/beta\/page$/)
    await expect(page.locator('.link-source')).toHaveText('Beta concept')
    await expect(page.locator('.link-leaf strong')).toHaveText('Alpha project')
    await page.goto('/#products')
    await page.getByRole('button', { name: 'Priorities', exact: true }).click()
    await page.locator('.product-comparison .product-title').filter({ hasText: 'Beta concept' }).click()
    await expect(page).toHaveURL(/#products\/beta\/page$/)
    await expect(page.locator('.product-visuals')).toBeVisible()
    expect(errors).toEqual([])
  })
}
