BEGIN;

DROP TRIGGER apply_payment ON transactions;
DROP FUNCTION apply_payment();

CREATE FUNCTION apply_postings() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  UPDATE accounts a SET balance = a.balance + changes.total
  FROM (
    SELECT account_id, sum(delta) AS total
    FROM inserted i
    CROSS JOIN LATERAL (
      VALUES (i.account_from, -i.amount), (i.account_to, i.amount)
    ) AS leg(account_id, delta)
    WHERE i.status = 'COMPLETED' AND account_id IS NOT NULL
    GROUP BY account_id
  ) changes
  WHERE a.id = changes.account_id AND changes.total <> 0;
  RETURN NULL;
END;
$$;

CREATE TRIGGER apply_postings AFTER INSERT ON transactions
REFERENCING NEW TABLE AS inserted
FOR EACH STATEMENT EXECUTE FUNCTION apply_postings();

COMMIT;
