-- Custom migration: FORCE row-level security on the payment tables, and keep money records
-- permanent for the application (privileges otherwise come from the defaults in 0004).
--   * payment_allocations: append-only.
--   * payments: never deleted; the only change allowed is reversing one (reversed_at,
--     reversal_reason and the version counter), and only once (trigger below). Amounts,
--     partners, dates and references can never be edited.
ALTER TABLE ops.payments            FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE ops.payment_allocations FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON ops.payment_allocations FROM app_runtime;
--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON ops.payments FROM app_runtime;
--> statement-breakpoint
GRANT UPDATE (reversed_at, reversal_reason, version) ON ops.payments TO app_runtime;
--> statement-breakpoint
CREATE FUNCTION ops.payments_reverse_once() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog
AS $$
BEGIN
  IF OLD.reversed_at IS NOT NULL THEN
    RAISE EXCEPTION 'payment % is already reversed', OLD.number
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER payments_reverse_once
  BEFORE UPDATE ON ops.payments
  FOR EACH ROW EXECUTE FUNCTION ops.payments_reverse_once();
