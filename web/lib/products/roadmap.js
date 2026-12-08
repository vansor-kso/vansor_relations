import { buildFundingTimeline, calendarDate } from '../funding/timeline.js'
import { isProductRecord } from './model.js'

export const TRL_LEVELS = [
  { value: 1, label: 'Basic principles' }, { value: 2, label: 'Technology concept' },
  { value: 3, label: 'Proof of concept' }, { value: 4, label: 'Validated in a lab' },
  { value: 5, label: 'Validated in a relevant environment' }, { value: 6, label: 'Demonstrated in a relevant environment' },
  { value: 7, label: 'Prototype in operational use' }, { value: 8, label: 'Complete and qualified system' },
  { value: 9, label: 'Proven in operation' },
]

/** A missing or invalid TRL remains unknown rather than being treated as low maturity. */
export function trlLabel(value) {
  return TRL_LEVELS.find(level => level.value === value)?.label || 'Not assessed'
}

/** Reuse the canonical date model; never add a duration to an undated product. */
export function productRoadmap(records = []) {
  const products = records.filter(isProductRecord)
  return buildFundingTimeline(products, products, { includeRelated: false })
}

/** Count each dated product once per intersecting year, with a bounded expansion. */
export function roadmapYears(items = []) {
  const counts = new Map()
  for (const item of items) {
    if (!calendarDate(item.start) || !calendarDate(item.end) || item.end < item.start) continue
    const first = Number(item.start.slice(0, 4)); const last = Number(item.end.slice(0, 4))
    const years = Array.from({ length: Math.min(last - first + 1, 150) }, (_, index) => String(first + index))
    if (last - first >= 150) years.push(String(last))
    for (const year of years) {
      if (!counts.has(year)) counts.set(year, new Set())
      counts.get(year).add(item.recordId)
    }
  }
  return [...counts].map(([year, ids]) => ({ year, count: ids.size })).sort((a, b) => a.year.localeCompare(b.year))
}

/** Return all dates intersecting a selected year; long-running work stays visible. */
export function roadmapInYear(items, year) {
  return items.filter(item => !year || item.start <= `${year}-12-31` && item.end >= `${year}-01-01`)
}

/** Explicit time/currency context stays attached to amounts without combining unlike estimates. */
export function commercialEstimate(record) {
  const data = record.data || {}
  return {
    amount: Number.isFinite(data.valueAmount) && data.valueAmount >= 0 ? data.valueAmount : null,
    currency: /^[A-Z]{3}$/.test(data.currency || '') ? data.currency : null,
    probability: Number.isFinite(data.revenueProbability) && data.revenueProbability >= 0 && data.revenueProbability <= 100 ? data.revenueProbability : null,
    horizon: data.revenueHorizon || '', basis: data.valueBasis || '',
  }
}
