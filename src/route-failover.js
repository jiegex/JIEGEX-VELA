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


/** Plan one deterministic sequential fallback after a failed route. */
export function createRouteRetryPlan(routes=[], attemptedRoutes=[], failedRoute, retryCount=0) {
  const attempted=[...new Set([...(Array.isArray(attemptedRoutes)?attemptedRoutes:[]),failedRoute].filter(Boolean))]
  const nextRoute=(Array.isArray(routes)?routes:[]).find(route=>!attempted.includes(route))||null
  return {nextRoute,attemptedRoutes:attempted,retryCount:nextRoute?Math.max(0,Number(retryCount)||0)+1:Math.max(0,Number(retryCount)||0)}
}


/** Keep live M3U candidates in upstream order; an explicit current selection changes only the active route. */
export function createLiveRoutePlan(routes=[], selectedRoute=null, isBlocked=()=>false) {
  const candidates=[...new Set((Array.isArray(routes)?routes:[]).filter(route=>typeof route==='string'&&route.trim()))].filter(route=>!isBlocked(route));
  return {routes:candidates,activeRoute:candidates.includes(selectedRoute)?selectedRoute:(candidates[0]||null)};
}
