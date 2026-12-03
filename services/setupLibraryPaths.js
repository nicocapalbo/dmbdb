import axios from 'axios'

const endpoint = '/api/process/setup/library-paths'
const absolutePath = value => typeof value === 'string' && value.startsWith('/') && !value.includes('\0') && value.length <= 4096
const directory = value => value && typeof value.name === 'string' && absolutePath(value.path)

export function setupLibraryPathError(error) {
  const code = error?.response?.data?.detail?.code
  if (code === 'path_forbidden') return 'System and private folders are not shown here. Choose a mounted media folder, or enter the library path manually.'
  if (code === 'invalid_resource') return 'Choose a media server managed by this DUMB installation before browsing folders.'
  if (code === 'path_missing') return 'This folder is no longer available inside DUMB. Check its mount or choose another folder.'
  const status = error?.response?.status
  if (status === 401) return 'Sign in to DUMB again, then reopen the folder browser.'
  if (status === 403) return 'DUMB cannot read this folder. Check its permissions or choose another folder.'
  if (status === 404) return 'This folder could not be opened, or this backend does not support folder browsing. You can still enter a library path manually.'
  if (status === 409) return 'Browse folders only for a media server managed by this DUMB installation. Enter external server paths manually.'
  if (status === 429) return 'Another folder request is still running. Wait a moment, then retry.'
  if (status === 503 || status === 504 || error?.code === 'ECONNABORTED') return 'The folder did not respond in time. Check its mount, then retry or enter the path manually.'
  if (status === 400 || status === 422) return 'Choose an existing absolute folder path visible inside DUMB.'
  return 'Could not browse this folder. Retry, choose another folder, or enter the library path manually.'
}

export const setupLibraryPathsRepository = (client = axios) => ({
  async list(resourceId, path = '', { signal } = {}) {
    const params = { resource_id: resourceId }
    if (path) params.path = path
    const { data } = await client.get(endpoint, { params, timeout: 7000, signal })
    if (!data || data.resource_id !== resourceId || !absolutePath(data.path)
      || !Array.isArray(data.entries) || data.entries.length > 1000
      || !data.entries.every(directory)
      || !Array.isArray(data.roots) || data.roots.length > 1000
      || !data.roots.every(root => root && typeof root.label === 'string' && absolutePath(root.path))
      || data.parent_path != null && !absolutePath(data.parent_path)) {
      throw new Error('Unsupported library folder response.')
    }
    return data
  },
})
