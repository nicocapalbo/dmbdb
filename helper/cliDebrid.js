export const cliNativeProviderSetupSupported = metadata => metadata?.key === 'cli_debrid'
  && metadata.debrid_provider_optional === true

export const cliNativeProviderSetupSelected = (entry, metadata) => entry?.name === 'cli_debrid'
  && cliNativeProviderSetupSupported(metadata)
  && entry._providerConfiguration === 'native'

export const debridProviderStepReady = (entry, metadata) => cliNativeProviderSetupSelected(entry, metadata)
  || Boolean(entry?.debrid_service && entry?.debrid_key)
