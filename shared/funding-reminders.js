/** Default workspace policy for display-only Calendar funding reminders. */
export const DEFAULT_FUNDING_REMINDERS = Object.freeze({ enabled: true, daysBefore: 7 })

/** Validate a complete setting without coercing strings or silently changing units. */
export function normalizeFundingReminders(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).some(key => !['enabled', 'daysBefore'].includes(key))
    || typeof value.enabled !== 'boolean'
    || !Number.isInteger(value.daysBefore) || value.daysBefore < 1 || value.daysBefore > 365) {
    throw new Error('Use an enabled setting and a whole number from 1 to 365 days before the deadline.')
  }
  return { enabled: value.enabled, daysBefore: value.daysBefore }
}

/** Existing workspaces receive the documented default until a manager saves a choice. */
export function resolveFundingReminders(value) {
  return value == null ? { ...DEFAULT_FUNDING_REMINDERS } : normalizeFundingReminders(value)
}
