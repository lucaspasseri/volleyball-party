import pg from 'pg';
import { checkAdminTarget } from './admin-target.mjs';

const [environment, ...args] = process.argv.slice(2);
const apply = args.includes('--apply');
if (!['dev', 'production'].includes(environment) ||
    args.some(arg => !['--apply', '--confirm-production'].includes(arg)) ||
    new Set(args).size !== args.length ||
    (args.includes('--confirm-production') && (!apply || environment !== 'production')) ||
    (apply && environment === 'production' && !args.includes('--confirm-production'))) {
  throw new Error('Usage: cleanup.mjs dev|production [--apply [--confirm-production]]');
}
const variable = environment === 'production' ? 'ADMIN_DATABASE_URL' : 'DEV_ADMIN_DATABASE_URL';
if (!process.env[variable]) throw new Error(`Set ${variable} to the direct owner connection.`);
const tables = ['sticker_placements', 'character_photos', 'rsvps', 'guest_profiles',
  'mutation_limits', 'analytics_events', 'analytics_ingestion_limit', 'analytics_daily',
  'analytics_dirty_days', 'analytics_publication', 'analytics_pipeline_runs'];
const client = new pg.Client({ connectionString: process.env[variable], connectionTimeoutMillis: 10000 });
try {
  await client.connect();
  await client.query(apply ? 'BEGIN' : 'BEGIN READ ONLY');
  const target = await checkAdminTarget(client, environment);
  console.log(`Cleanup target: ${environment}, ${target.identity}`);
  if (apply) {
    await client.query("SET LOCAL lock_timeout = '15s'");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('pesca.analytics_pipeline'))");
    await client.query(`LOCK TABLE ${tables.map(t => `pesca.${t}`).join(', ')} IN ACCESS EXCLUSIVE MODE`);
  }
  for (const table of tables) {
    const { rows: [row] } = await client.query(`SELECT count(*)::text AS count FROM pesca.${table}`);
    console.log(`${table}: ${row.count}`);
  }
  if (apply) {
    // Explicit ordering follows the actual foreign keys; no CASCADE can reach preserved tables.
    for (const table of tables) await client.query(`DELETE FROM pesca.${table}`);
    await client.query('COMMIT');
    console.log('Cleanup committed.');
  } else {
    await client.query('ROLLBACK');
    console.log('Preview only; no data changed.');
  }
} catch (error) {
  console.error(error.code ? `Cleanup failed (${error.code}).` : error.message.replace(/postgres(?:ql)?:\/\/\S+/gi, '[redacted]'));
  process.exitCode = 1;
} finally {
  await client.end();
}
