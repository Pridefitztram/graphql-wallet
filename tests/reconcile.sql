DO $$
DECLARE
  mismatch integer;
BEGIN
  SELECT a.id INTO mismatch
  FROM accounts a
  LEFT JOIN transactions t
    ON a.id IN (t.account_from, t.account_to) AND t.status = 'COMPLETED'
  GROUP BY a.id, a.balance
  HAVING a.balance <> coalesce(sum(
    CASE WHEN a.id = t.account_from THEN -t.amount ELSE t.amount END
  ), 0)
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'Balance does not match the ledger for account %', mismatch;
  END IF;
END;
$$;
