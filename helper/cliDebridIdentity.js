const compact = value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '')

const aliasMatch = value => {
  const raw = String(value || '').trim()
  if (!raw) return null
  if (/^clyde\s*\(formerly\s+cli[\s_-]*debrid\)$/i.test(raw)) return { suffix: '' }
  const match = raw.match(/^(clyde|cli[\s_-]*debrid|clidebrid)(?:([\s._:/-]+)(.*))?$/i)
  if (!match) return null
  return { suffix: String(match[3] || '').trim() }
}

export const isCliDebridIdentity = (...values) => values.some(value => {
  return aliasMatch(value) !== null
})

export const serviceDisplayName = service => {
  const source = typeof service === 'string'
    ? service
    : service?.process_name || service?.name || service?.config_key || service?.key || ''
  const identity = aliasMatch(source)
  if (!identity) return String(source || '')
  const suffix = identity.suffix.replace(/^\(formerly\s+cli[\s_-]*debrid\)$/i, '').trim()
  return suffix ? `Clyde ${suffix}` : 'Clyde'
}

const processAliasSuffix = value => {
  const identity = aliasMatch(value)
  if (!identity) return null
  return compact(identity.suffix)
}

const instanceIdentity = service => compact(
  service?.instance_name || service?.instance || service?.config?.instance_name || '',
)

export const resolveCliDebridProcessName = (routeServiceId, services = []) => {
  const routeSuffix = processAliasSuffix(routeServiceId)
  if (routeSuffix === null) return null
  const candidates = (Array.isArray(services) ? services : []).filter(service => isCliDebridIdentity(
    service?.config_key, service?.service_key, service?.key,
    service?.process_name, service?.name,
  ) && typeof service?.process_name === 'string' && service.process_name.trim())
  if (!routeSuffix) {
    const exact = candidates.filter(service => processAliasSuffix(service.process_name) === '')
    if (exact.length === 1) return exact[0].process_name
    return candidates.length === 1 ? candidates[0].process_name : null
  }
  const matches = candidates.filter(service => {
    const processSuffix = processAliasSuffix(service.process_name)
    return instanceIdentity(service) === routeSuffix || processSuffix === routeSuffix
  })
  return matches.length === 1 ? matches[0].process_name : null
}
