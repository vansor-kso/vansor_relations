import { FUNDING_APPLICATION_STATUSES } from '../../../shared/funding-applications.js'

/** Describe the same nested ledger accepted by the native validator and application editor. */
export const fundingApplicationContract = {
  type: 'array', maxItems: 50, kinds: ['funding'],
  item: { required: ['name'], properties: {
    id: 'Optional unique [A-Za-z0-9_-]{1,64}; retain on subsequent record edits',
    name: 'Text, at most 255 characters', status: FUNDING_APPLICATION_STATUSES,
    reference: 'Optional application reference, at most 2048 characters',
    currency: 'Uppercase three-letter code; required for any amount or payment',
    requestedAmount: 'Optional number 0..1000000000000; null means unknown',
    submittedAt: 'Optional ISO date or zoned timestamp; unknown history stays blank',
    decisionExpectedAt: 'Optional ISO date or zoned timestamp; creates an expected-decision Calendar date',
    decisionAt: 'Optional actual decision ISO date or zoned timestamp',
    awardedAmount: 'Optional number 0..1000000000000; counted as awarded only with status=awarded',
    notes: 'Optional text, at most 4000 characters', sourceUrl: 'Optional http/https URL without credentials, at most 2048 characters',
    scheduledDates: { type: 'array', maxItems: 100, item: 'Same named-date shape as structuredFields.scheduledDates; independent completion, stable IDs' },
    payments: { type: 'array', maxItems: 100, item: { required: ['amount', 'receivedAt'], properties: {
      id: 'Optional unique [A-Za-z0-9_-]{1,64}', amount: 'Number 0..1000000000000 in the application currency',
      receivedAt: 'Actual receipt ISO date or zoned timestamp', reference: 'Optional text, at most 2048 characters', notes: 'Optional text, at most 4000 characters',
    } } },
  } },
  rules: [
    'One opportunity may contain several separate submissions or rounds. Application status is entered explicitly; never infer awards from email.',
    'Requested, awarded and actually received are separate facts. Leave unknown amounts null; zero is a known amount.',
    'Totals group by currency. Programme maxima and legacy opportunity stages do not create application money.',
    'Awarding or submitting an application does not complete its reporting or other named dates.',
    'The entire record remains subject to the 128 KiB limit; maximum item counts are not a promise all maximum-length entries fit together.',
  ],
}
