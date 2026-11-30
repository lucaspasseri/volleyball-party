import { checkDatabaseTarget } from './database-target.mjs';

// Administrative writes require an independently configured, exact development identity.
export async function checkAdminTarget(client, environment) {
  const target = await checkDatabaseTarget(client, environment);
  if (environment === 'dev') {
    const expected = process.env.DEV_DATABASE_IDENTITY;
    let actual = target.project && target.branch
      ? `${target.project}/${target.branch}/${target.db}`
      : null;
    if (!target.project && !target.branch) {
      const url = new URL(process.env.DEV_ADMIN_DATABASE_URL);
      const { rows: [server] } = await client.query("SELECT inet_server_addr()::text AS address, inet_server_port() AS port");
      const localUrl = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
      const localServer = server.address === null || ['127.0.0.1', '::1'].includes(server.address);
      if (localUrl && localServer) actual = `local/${target.db}/${server.port ?? (url.port || '5432')}`;
    }
    target.identity = actual;
    if (!expected || !actual || expected !== actual) {
      throw new Error('Development administration requires DEV_DATABASE_IDENTITY matching the Neon project/branch/database or local/database/port.');
    }
  }
  target.identity ??= `${target.project}/${target.branch}/${target.db}`;
  return target;
}
