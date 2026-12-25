BEGIN;

ALTER TABLE transactions
  ALTER COLUMN amount TYPE numeric(18,2) USING amount::numeric(18,2),
  ADD CONSTRAINT amount_positive CHECK (amount > 0 AND amount <> 'NaN'),
  ADD CONSTRAINT different_accounts CHECK (account_from IS DISTINCT FROM account_to);

CREATE UNIQUE INDEX users_name_key ON users (name);
CREATE INDEX accounts_user_id_idx ON accounts (user_id);
CREATE INDEX transactions_account_from_idx ON transactions (account_from);
CREATE INDEX transactions_account_to_idx ON transactions (account_to);
CREATE INDEX transactions_parent_id_idx ON transactions (parent_id);
CREATE INDEX outgoing_holds ON transactions (account_from) WHERE status = 'HELD';

SELECT setval('users_id_seq', max(id)) FROM users;
SELECT setval('accounts_id_seq', max(id)) FROM accounts;
SELECT setval('transactions_id_seq', max(id)) FROM transactions;

CREATE VIEW account_entries AS
  SELECT id, account_to AS account_id, account_from AS counterparty_id,
         amount AS delta, status, created_at
  FROM transactions WHERE account_to IS NOT NULL
  UNION ALL
  SELECT id, account_from, account_to, -amount, status, created_at
  FROM transactions WHERE account_from IS NOT NULL;

ALTER TABLE accounts ADD COLUMN balance numeric(28,2) NOT NULL DEFAULT 0;
UPDATE accounts a SET balance = sums.balance
FROM (
  SELECT account_id, sum(delta) AS balance
  FROM account_entries WHERE status = 'COMPLETED'
  GROUP BY account_id
) sums WHERE a.id = sums.account_id;

CREATE FUNCTION apply_payment() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  UPDATE accounts SET balance = balance - NEW.amount WHERE id = NEW.account_from;
  UPDATE accounts SET balance = balance + NEW.amount WHERE id = NEW.account_to;
  RETURN NEW;
END;
$$;

CREATE TRIGGER apply_payment AFTER INSERT ON transactions
FOR EACH ROW WHEN (NEW.status = 'COMPLETED') EXECUTE FUNCTION apply_payment();

CREATE VIEW account_funds AS
  SELECT a.id, a.user_id, a.currency, a.balance,
         a.balance - coalesce((
           SELECT sum(h.amount)
           FROM transactions h
           WHERE h.account_from = a.id AND h.status = 'HELD'
             AND NOT EXISTS (
               SELECT 1 FROM transactions outcome
               WHERE outcome.parent_id = h.id AND outcome.status IN ('COMPLETED', 'FAILED')
             )
         ), 0.00) AS available
  FROM accounts a;

CREATE VIEW monthly_flows AS
  SELECT a.user_id, a.currency, to_char(e.created_at AT TIME ZONE 'UTC', 'YYYY-MM') AS month,
         sum(greatest(e.delta, 0.00)) AS income,
         sum(greatest(-e.delta, 0.00)) AS expense,
         count(*) AS count
  FROM account_entries e
  JOIN accounts a ON a.id = e.account_id
  LEFT JOIN accounts other ON other.id = e.counterparty_id
  WHERE e.status = 'COMPLETED' AND other.user_id IS DISTINCT FROM a.user_id
  GROUP BY a.user_id, a.currency, month;

COMMIT;
