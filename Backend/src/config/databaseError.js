function databaseError(err) {
  const atlas = process.env.MONGODB_URI?.includes('.mongodb.net')
  const servers = err.reason?.servers
  const errors = [err]
  if (servers instanceof Map) {
    for (const server of servers.values()) errors.push(server.error)
  }
  const codes = errors.flatMap((error) => [error?.code, error?.cause?.code])
  if (atlas && codes.includes('ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR'))
    return 'MongoDB Atlas TLS handshake failed before authentication. Check the Atlas IP access list, cluster status and TLS filtering.'
  if (atlas && (codes.includes(18) || (err.code === 8000 && /auth/i.test(err.message))))
    return 'MongoDB Atlas authentication failed. Check the database user and URL-encoded password in MONGODB_URI.'
  if (atlas && codes.some(code => ['ENOTFOUND', 'EAI_AGAIN', 'ESERVFAIL'].includes(code)))
    return 'MongoDB Atlas DNS lookup failed. Check the cluster hostname and DNS settings.'
  if (['MongoServerSelectionError', 'MongooseServerSelectionError', 'MongoNetworkError', 'MongoNetworkTimeoutError'].includes(err.name))
    return atlas
      ? 'No MongoDB Atlas server available. Check cluster status, the Atlas IP access list and outbound TCP port 27017.'
      : 'No MongoDB server available. Check the configured server and replica set.'
}

module.exports = databaseError
