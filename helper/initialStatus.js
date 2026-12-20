// Limit the initial burst when a dashboard opens without a live snapshot.
// Recheck each card at execution time: the socket may have caught up meanwhile.
const pending = []
let active = 0

export function queueInitialStatus(check) {
  pending.push(check)
  drain()
}

function drain() {
  while (active < 4 && pending.length) {
    const check = pending.shift()
    active++
    Promise.resolve().then(check).finally(() => {
      active--
      drain()
    })
  }
}
