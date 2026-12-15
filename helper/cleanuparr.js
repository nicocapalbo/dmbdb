// New backends explicitly advertise the replacement. Older backends keep their
// NeutArr catalog and contract; an unavailable new service never becomes a
// silently altered onboarding request.
export function onboardingAutomation(capabilities = {}, services = []) {
  const replacement = capabilities?.cleanuparr_managed_service === true
  const candidate = replacement ? 'cleanuparr' : 'neutarr'
  const available = services.some(service => service?.key === candidate)
  return {
    key: available ? candidate : null,
    label: replacement ? 'Cleanuparr' : 'NeutArr',
    flag: replacement ? 'use_cleanuparr' : 'use_neutarr',
  }
}

export function filterOnboardingAutomation(services = [], capabilities = {}) {
  const replacement = capabilities?.cleanuparr_managed_service === true
  return services.filter(service => replacement ? service?.key !== 'neutarr' : service?.key !== 'cleanuparr')
}

export function cleanuparrTransitionSupported(capabilities) {
  return capabilities?.neutarr_cleanuparr_migration === true
}
