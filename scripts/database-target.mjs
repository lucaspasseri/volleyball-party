export async function checkDatabaseTarget(client, environment) {
  const { rows: [target] } = await client.query(`
    SELECT current_database() AS db, current_setting('neon.project_id', true) AS project,
           current_setting('neon.branch_id', true) AS branch
  `);
  const isProduction =
    target.project === "quiet-waterfall-79162856" &&
    target.branch === "br-fragrant-lake-be7ise18" &&
    target.db === "neondb";
  if ((environment === "production") !== isProduction) {
    throw new Error("Connected database does not match the selected environment.");
  }
  return target;
}
