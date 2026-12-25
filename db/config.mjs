// Database settings come from the environment (see .env.example).
// Scripts are run with `node --env-file-if-exists=.env`, so a local .env works too.
const host = process.env.DB_HOST ?? '127.0.0.1';
const isLocal = host === '127.0.0.1' || host === 'localhost' || host === '::1';

export const dbConfig = {
  host,
  port: Number(process.env.DB_PORT ?? 3306),
  user: process.env.DB_USER ?? 'root',
  password: process.env.DB_PASSWORD ?? '',
  database: process.env.DB_NAME ?? 'hawkeye',
  // MySQL 8 password logins (caching_sha2_password) need either TLS or the
  // server's public key. Fetching that key in the clear is only safe when
  // nothing sits between us and the server, so it is allowed on this machine
  // only. For a remote server set DB_SSL=true and the connection uses TLS.
  ...(process.env.DB_SSL === 'true' ? { ssl: {} } : isLocal ? { allowPublicKeyRetrieval: true } : {}),
};

export function describeTarget() {
  return `${dbConfig.user}@${dbConfig.host}:${dbConfig.port}/${dbConfig.database}`;
}
