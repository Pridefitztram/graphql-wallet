import pg from 'pg';

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
try {
  await db.query(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'wallet_app') THEN
        CREATE ROLE wallet_app LOGIN;
      END IF;
    END $$;
    REVOKE SELECT ON accounts, transactions FROM wallet_app;
    GRANT SELECT ON users, account_funds, account_entries, monthly_flows TO wallet_app;
    GRANT EXECUTE ON FUNCTION post_payment(integer, integer, numeric, text) TO wallet_app;
  `);
  const { rows } = await db.query(
    "SELECT format('ALTER ROLE wallet_app PASSWORD %L', $1::text) AS statement",
    [process.env.APP_PASSWORD],
  );
  await db.query(rows[0].statement);
} finally {
  await db.end();
}
