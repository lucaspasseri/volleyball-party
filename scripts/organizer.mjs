import pg from "pg";
import { checkAdminTarget } from "./admin-target.mjs";

const [environment, ...extra] = process.argv.slice(2);
if (!['dev', 'production'].includes(environment) || extra.length) {
  throw new Error('Usage: organizer.mjs dev|production');
}
const variable = environment === 'production' ? 'ADMIN_DATABASE_URL' : 'DEV_ADMIN_DATABASE_URL';
const userId = process.env.ORGANIZER_USER_ID;
if (!userId || userId !== userId.trim() || userId.length > 512 || /[\x00-\x1f\x7f]/.test(userId)) {
  throw new Error('Set ORGANIZER_USER_ID to the authenticated Neon Auth user ID (without surrounding whitespace).');
}
if (!process.env[variable]) throw new Error(`Set ${variable} to the direct owner connection.`);

const client = new pg.Client({ connectionString: process.env[variable], connectionTimeoutMillis: 10000 });
try {
  await client.connect();
  const target = await checkAdminTarget(client, environment);
  console.log(`Organizer target: ${environment}, ${target.identity}`);
  const { rows: [auth] } = await client.query("SELECT to_regclass('neon_auth.\"user\"') IS NOT NULL AS available");
  if (!auth.available) throw new Error('Neon Auth users are not available in this database; use the matching Neon branch.');
  const { rows: [user] } = await client.query('SELECT EXISTS (SELECT 1 FROM neon_auth."user" WHERE id = $1) AS present', [userId]);
  if (!user.present) throw new Error('The configured organizer ID does not exist in this database’s Neon Auth users.');
  const result = await client.query(
    'INSERT INTO pesca.organizers (user_id) VALUES ($1) ON CONFLICT DO NOTHING RETURNING 1', [userId],
  );
  console.log(result.rowCount ? 'Organizer created.' : 'Organizer already exists.');
} catch (error) {
  console.error(error.code ? `Organizer initialization failed (${error.code}).` : error.message.replace(/postgres(?:ql)?:\/\/\S+/gi, '[redacted]'));
  process.exitCode = 1;
} finally {
  await client.end();
}
