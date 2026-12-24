const text = value => typeof value === 'string' ? value.trim() : ''

const splitIdentity = (service, configKey, instance) => {
  const rawConfig = text(configKey)
  const rawService = text(service)
  const dot = rawConfig.indexOf('.')
  const serviceKey = (rawService || (dot >= 0 ? rawConfig.slice(0, dot) : rawConfig)).toLowerCase()
  const rawInstance = text(instance) || (dot >= 0 ? rawConfig.slice(dot + 1) : '')
  const instanceKey = rawInstance.startsWith(serviceKey + '.') ? rawInstance.slice(serviceKey.length + 1) : rawInstance
  return serviceKey ? { serviceKey, instanceKey: instanceKey.toLowerCase() } : null
}

const resourceIdentity = resource => splitIdentity(
  resource?.service_key,
  resource?.config_key || resource?.id || resource?.key,
  resource?.instance_key || resource?.instance_name,
)

const enabledValue = process => process?.enabled ?? process?.config?.enabled
const booleanValue = value => {
  if (value === true || value === 'true') return true
  if (value === false || value === 'false') return false
  return null
}

/**
 * Compare only managed resources recorded by the saved run with the current
 * process inventory. This is topology drift detection; it never verifies setup
 * actions or infers completion from service counts or health.
 */
export function compareSetupRunInventory(run, inventoryState, inventory) {
  const managed = Array.isArray(run?.services)
    ? run.services.filter(service => service && service.external !== true && service.selection_kind !== 'external')
    : []
  if (!run?.run_id || !managed.length || inventoryState !== 'ready' || !Array.isArray(inventory)) {
    return { state: 'unknown', missing: [], disabled: [] }
  }

  const selected = managed.map(service => ({ service, identity: resourceIdentity(service) }))
  if (selected.some(entry => !entry.identity)) return { state: 'unknown', missing: [], disabled: [] }
  if (inventory.some(process => !process || typeof process !== 'object')) return { state: 'unknown', missing: [], disabled: [] }

  const current = inventory.map(process => ({ process, identity: resourceIdentity(process) }))
  const missing = []
  const disabled = []
  for (const entry of selected) {
    const matches = current.filter(candidate => candidate.identity
      && candidate.identity.serviceKey === entry.identity.serviceKey
      && candidate.identity.instanceKey === entry.identity.instanceKey)
    const name = text(entry.service.process_name || entry.service.name || entry.service.label || entry.service.service_key)
      || entry.identity.serviceKey
    if (!matches.length) {
      missing.push(name)
      continue
    }
    const statuses = matches.map(candidate => booleanValue(enabledValue(candidate.process)))
    if (statuses.some(status => status === null)) return { state: 'unknown', missing: [], disabled: [] }
    if (!statuses.some(Boolean)) disabled.push(name)
  }
  return { state: missing.length || disabled.length ? 'changed' : 'matches', missing, disabled }
}
