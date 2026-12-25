BEGIN;

ALTER TABLE transactions ADD COLUMN request_id varchar(96);
CREATE UNIQUE INDEX transactions_request_id_key ON transactions (request_id);

CREATE FUNCTION post_payment(
  source_id integer, destination_id integer, payment_amount numeric, request_key text,
  OUT receipt transactions, OUT rejection text
)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  account_count integer;
  currency_count integer;
BEGIN
  IF source_id IS NOT DISTINCT FROM destination_id THEN
    rejection := 'Expected distinct accounts';
    RETURN;
  END IF;

  IF payment_amount IS NULL OR payment_amount <= 0 OR payment_amount >= 1e16
      OR payment_amount <> round(payment_amount, 2) THEN
    rejection := 'Invalid amount';
    RETURN;
  END IF;

  IF request_key IS NOT NULL THEN
    IF request_key !~ '^[A-Za-z0-9._:-]{1,96}$' THEN
      rejection := 'Invalid request ID';
      RETURN;
    END IF;
    PERFORM pg_advisory_xact_lock(1, hashtext(request_key));
    SELECT * INTO receipt FROM transactions WHERE request_id = request_key;
    IF FOUND THEN
      IF (receipt.account_from, receipt.account_to, receipt.amount)
          IS DISTINCT FROM (source_id, destination_id, payment_amount) THEN
        rejection := 'Request ID already used for a different payment';
        receipt := NULL;
      END IF;
      RETURN;
    END IF;
  END IF;

  SELECT count(*), count(DISTINCT currency) INTO account_count, currency_count
  FROM (
    SELECT currency FROM accounts
    WHERE id IN (source_id, destination_id)
    ORDER BY id FOR UPDATE
  ) locked;

  IF account_count <> num_nonnulls(source_id, destination_id) THEN
    rejection := 'Account not found';
    RETURN;
  END IF;
  IF currency_count > 1 THEN
    rejection := 'Currency mismatch';
    RETURN;
  END IF;
  IF source_id IS NOT NULL AND
      (SELECT available FROM account_funds WHERE id = source_id) < payment_amount THEN
    rejection := 'Insufficient available funds';
    RETURN;
  END IF;

  INSERT INTO transactions (account_from, account_to, amount, status, request_id, created_at)
  VALUES (source_id, destination_id, payment_amount, 'COMPLETED', request_key, clock_timestamp())
  RETURNING * INTO receipt;
END;
$$;

REVOKE ALL ON FUNCTION post_payment(integer, integer, numeric, text) FROM PUBLIC;

COMMIT;
