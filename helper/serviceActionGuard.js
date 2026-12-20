const activeActions = new Set()
export async function exclusiveAction(name, run) {
  const key = String(name).trim().toLowerCase()
  const conflict = () => { throw Object.assign(new Error('A service action is in progress. Wait for it to finish.'), { code: 'ACTION_BUSY' }) }
  if (activeActions.has(key)) conflict()
  activeActions.add(key)
  try {
    // Web Locks also coordinate separate tabs and split-view frames when available.
    if (globalThis.navigator?.locks?.request) {
      // Report failures outside the lock callback. Firefox also surfaces
      // rejected callback promises as uncaught page errors.
      const result = await navigator.locks.request('dumb-service:' + key, { ifAvailable: true }, async lock => {
        if (!lock) return { busy: true }
        try { return { value: await run() } } catch (error) { return { error } }
      })
      if (result.busy) conflict()
      if ('error' in result) throw result.error
      return result.value
    }
    return await run()
  } finally {
    activeActions.delete(key)
  }
}
