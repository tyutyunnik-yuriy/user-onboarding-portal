const { Client } = require("pg");

async function main() {
  if (!process.env.PGPASSWORD || process.env.PGUSER !== "hr_portal_runtime") {
    throw new Error("Runtime requires PGUSER=hr_portal_runtime and PGPASSWORD");
  }
  if (process.env.DATABASE_URL || process.env.RUNTIME_DB_PASSWORD || process.env.POSTGRES_PASSWORD) {
    throw new Error("Remove migration credentials and DATABASE_URL from runtime environment");
  }
  const client = new Client({ connectionTimeoutMillis: 10000 });
  try {
    await client.connect();
    const { rows } = await client.query(
      "SELECT rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls FROM pg_roles WHERE rolname = current_user"
    );
    if (!rows.length || Object.values(rows[0]).some(Boolean)) {
      throw new Error("Unsafe runtime database role attributes");
    }
  } finally {
    await client.end();
  }
  require("../server.js");
}

main().catch(() => {
  console.error("Runtime bootstrap failed; check database readiness and runtime credentials/privileges.");
  process.exitCode = 1;
});
