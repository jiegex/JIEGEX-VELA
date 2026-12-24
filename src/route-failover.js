/** Prevent duplicate or stale media errors from advancing the active route twice. */
export function createRouteFailureGuard() {
  let failedToken = null
  return Object.freeze({
    claim(token) {
      if (!Number.isInteger(token) || token < 1 || token === failedToken) return false
      failedToken = token
      return true
    },
    reset() {
      failedToken = null
    }
  })
}
