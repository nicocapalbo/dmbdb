export const createSingleFlightRequest = (
  load,
  keyFor = (...args) => JSON.stringify(args),
) => {
  const pending = new Map()

  const request = (...args) => {
    const key = keyFor(...args)
    if (pending.has(key)) return pending.get(key)

    const request = Promise.resolve().then(() => load(...args))
    pending.set(key, request)
    request.then(
      () => {
        if (pending.get(key) === request) pending.delete(key)
      },
      () => {
        if (pending.get(key) === request) pending.delete(key)
      },
    )
    return request
  }

  request.clear = (...args) => {
    pending.delete(keyFor(...args))
  }

  return request
}
