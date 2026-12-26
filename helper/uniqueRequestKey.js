let requestKeySequence = 0

export const createUniqueRequestKey = (prefix) => (
  `${prefix}-${++requestKeySequence}`
)
