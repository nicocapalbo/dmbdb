// One read-only feed per authenticated URL across visible same-origin tabs.
// The URL contains credentials: never put it in a lock name or channel message.
export function openFeed(url) {
  if (!new URL(url).searchParams.get('token') || !globalThis.isSecureContext
      || !navigator.locks?.request || !globalThis.BroadcastChannel || !crypto.subtle) {
    return new WebSocket(url)
  }

  const feed = new EventTarget()
  const controller = new AbortController()
  let channel
  let socket
  let release
  feed.readyState = WebSocket.CONNECTING

  const open = () => {
    if (feed.readyState !== WebSocket.CONNECTING) return
    feed.readyState = WebSocket.OPEN
    feed.dispatchEvent(new Event('open'))
  }
  const receive = data => {
    if (controller.signal.aborted) return
    open()
    feed.dispatchEvent(new MessageEvent('message', { data }))
  }
  const close = (code = 1000, reason = '') => {
    if (controller.signal.aborted) return
    controller.abort()
    channel?.close()
    socket?.close()
    release?.()
    feed.readyState = WebSocket.CLOSED
    feed.dispatchEvent(new CloseEvent('close', { code, reason }))
  }
  feed.close = () => close()

  const lead = () => {
    if (controller.signal.aborted) return
    const done = new Promise(resolve => { release = resolve })
    socket = new WebSocket(url)
    socket.addEventListener('open', open)
    socket.addEventListener('message', ({ data }) => {
      if (controller.signal.aborted) return
      channel?.postMessage(data)
      receive(data)
    })
    socket.addEventListener('close', event => close(event.code, event.reason))
    return done
  }

  const join = async () => {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url))
    if (controller.signal.aborted) return
    // Lock names are enumerable. Do not expose the channel name through them.
    const id = Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('')
    const key = 'dumb-feed:' + id.slice(0, 32)
    channel = new BroadcastChannel('dumb-data:' + id.slice(32))
    channel.onmessage = event => { if (!socket && typeof event.data === 'string') receive(event.data) }
    // A queued follower takes over if the owner navigates away or crashes.
    await navigator.locks.request(key, { signal: controller.signal }, lead)
  }
  join().catch(() => {
    if (controller.signal.aborted) return
    channel?.close()
    channel = null
    if (socket) close(1006)
    else {
      try { lead() } catch { close(1006) }
    }
  })
  return feed
}
