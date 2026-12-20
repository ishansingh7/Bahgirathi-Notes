const { isDeepStrictEqual: equal } = require('node:util')
function merge(base, local, remote) {
  if (equal(local, remote)) return remote
  if (
    !base ||
    base.deleted !== remote.deleted ||
    base.deleted !== local.deleted ||
    local.purged ||
    remote.purged
  )
    return null
  const result = { ...remote }
  for (const key of new Set([...Object.keys(base), ...Object.keys(local)])) {
    if (
      ['updatedAt', 'deletedAt'].includes(key) ||
      equal(local[key], base[key])
    )
      continue
    if (!equal(remote[key], base[key]) && !equal(local[key], remote[key]))
      return null
    if (key in local) result[key] = local[key]
    else delete result[key]
  }
  result.updatedAt = new Date().toISOString()
  return result
}
module.exports = merge
