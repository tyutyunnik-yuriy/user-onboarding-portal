const fs = require("node:fs/promises");
const path = require("node:path");
const { Client, escapeIdentifier, escapeLiteral } = require("pg");

async function main() {
  const password = process.env.RUNTIME_DB_PASSWORD;
  if (!password || Buffer.byteLength(password) < 32) {
    throw new Error("RUNTIME_DB_PASSWORD must contain at least 32 bytes");
  }
  const client = new Client({ connectionTimeoutMillis: 10000 });
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(814720316)");
    await client.query(await fs.readFile(path.join(__dirname, "../db/schema.sql"), "utf8"));
    const role = "hr_portal_runtime";
    const ident = escapeIdentifier(role);
    const existing = await client.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [role]);
    if (!existing.rowCount) await client.query(`CREATE ROLE ${ident}`);
    const memberships = await client.query(
      "SELECT parent.rolname FROM pg_auth_members m JOIN pg_roles parent ON parent.oid=m.roleid JOIN pg_roles child ON child.oid=m.member WHERE child.rolname=$1", [role]
    );
    for (const row of memberships.rows) {
      await client.query(`REVOKE ${escapeIdentifier(row.rolname)} FROM ${ident}`);
    }
    // Refuse unsafe pre-existing ownership instead of transferring user objects.
    const owned = await client.query(
      "SELECT 1 FROM pg_shdepend d JOIN pg_roles r ON r.oid=d.refobjid WHERE r.rolname=$1 AND d.deptype='o' LIMIT 1", [role]
    );
    if (owned.rowCount) throw new Error("Runtime role must not own database objects");
    await client.query(`ALTER ROLE ${ident} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD ${escapeLiteral(password)}`);
    const database = escapeIdentifier(process.env.PGDATABASE || "hr_requests");
    await client.query(`REVOKE ALL ON DATABASE ${database} FROM ${ident}`);
    await client.query(`REVOKE CREATE, TEMPORARY ON DATABASE ${database} FROM PUBLIC`);
    await client.query(`GRANT CONNECT ON DATABASE ${database} TO ${ident}`);
    await client.query(`REVOKE ALL ON SCHEMA public FROM ${ident}`);
    await client.query("REVOKE CREATE ON SCHEMA public FROM PUBLIC");
    await client.query(`GRANT USAGE ON SCHEMA public TO ${ident}`);
    await client.query(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${ident}`);
    await client.query(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ${ident}`);
    const tables = ["employees", "requests", "request_history", "dictionary_items", "portal_users", "notification_jobs", "ad_jobs"];
    for (const table of tables) {
      await client.query(`GRANT SELECT, INSERT, UPDATE ON public.${escapeIdentifier(table)} TO ${ident}`);
    }
    const audit = await client.query("SELECT to_regclass('public.audit_logs') AS name");
    if (audit.rows[0].name) {
      tables.push("audit_logs");
      await client.query(`REVOKE ALL ON public.audit_logs FROM PUBLIC`);
      await client.query(`GRANT SELECT, INSERT ON public.audit_logs TO ${ident}`);
    }
    // Only grant sequences owned by permitted tables, including audit identity columns.
    const sequences = await client.query(
      "SELECT DISTINCT ns.nspname, seq.relname FROM pg_class seq JOIN pg_namespace ns ON ns.oid=seq.relnamespace JOIN pg_depend dep ON dep.objid=seq.oid AND dep.classid='pg_class'::regclass AND dep.refclassid='pg_class'::regclass JOIN pg_class tbl ON tbl.oid=dep.refobjid JOIN pg_namespace tn ON tn.oid=tbl.relnamespace WHERE seq.relkind='S' AND dep.deptype IN ('a','i') AND tn.nspname='public' AND tbl.relname=ANY($1::text[])", [tables]
    );
    for (const row of sequences.rows) {
      await client.query(`GRANT USAGE, SELECT ON SEQUENCE ${escapeIdentifier(row.nspname)}.${escapeIdentifier(row.relname)} TO ${ident}`);
    }
    await client.query("COMMIT");
    console.log("Schema and runtime database privileges ready.");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    await client.end();
  }
}

main().catch(() => {
  // PostgreSQL errors can include the password-bearing ALTER ROLE statement.
  console.error("Migration failed; verify admin access, schema and runtime role ownership. Transaction rolled back.");
  process.exitCode = 1;
});
