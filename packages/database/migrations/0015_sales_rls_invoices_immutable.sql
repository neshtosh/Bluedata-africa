-- Custom migration: FORCE row-level security on the sales tables, and make what records a sale
-- permanent for the application: invoices once issued, and the batch allocations that say
-- which fish a sale took (privileges otherwise come from the defaults in 0004).
ALTER TABLE ops.sales_orders           FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE ops.sales_lines            FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE ops.sale_batch_allocations FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE ops.invoices               FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON ops.invoices FROM app_runtime;
--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON ops.sale_batch_allocations FROM app_runtime;
