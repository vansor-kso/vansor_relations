/** An expected HTTP error whose safe message may be shown in the interface. */
export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    Object.assign(this, { status, code, details });
  }
}

/** Fail a validation or authorization check with a predictable response. */
export function requireThat(condition, status, code, message, details) {
  if (!condition) throw new ApiError(status, code, message, details);
}

/** JSON responses are deliberately never cached. */
export function json(value, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extraHeaders },
  });
}
