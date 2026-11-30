CREATE TABLE "ops"."invoices" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organisation_id" uuid NOT NULL,
	"number" text NOT NULL,
	"sales_order_id" uuid NOT NULL,
	"issue_date" date NOT NULL,
	"due_date" date,
	"currency" char(3) NOT NULL,
	"total_minor" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoices_org_id_key" UNIQUE("organisation_id","id"),
	CONSTRAINT "invoices_org_number_key" UNIQUE("organisation_id","number"),
	CONSTRAINT "invoices_order_key" UNIQUE("organisation_id","sales_order_id"),
	CONSTRAINT "invoices_total_not_negative" CHECK ("ops"."invoices"."total_minor" >= 0),
	CONSTRAINT "invoices_due_after_issue" CHECK ("ops"."invoices"."due_date" is null or "ops"."invoices"."due_date" >= "ops"."invoices"."issue_date")
);
--> statement-breakpoint
ALTER TABLE "ops"."invoices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ops"."sale_batch_allocations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organisation_id" uuid NOT NULL,
	"sales_line_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"storage_location_id" uuid NOT NULL,
	"quantity_kg" numeric(14, 3) NOT NULL,
	"cost_minor" bigint NOT NULL,
	CONSTRAINT "sale_batch_allocations_positive" CHECK ("ops"."sale_batch_allocations"."quantity_kg" > 0 and "ops"."sale_batch_allocations"."cost_minor" >= 0)
);
--> statement-breakpoint
ALTER TABLE "ops"."sale_batch_allocations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ops"."sales_lines" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organisation_id" uuid NOT NULL,
	"sales_order_id" uuid NOT NULL,
	"line_no" integer NOT NULL,
	"catalogue_item_id" uuid NOT NULL,
	"batch_id" uuid,
	"quantity" numeric(14, 3) NOT NULL,
	"unit_code" text NOT NULL,
	"quantity_kg" numeric(14, 3) NOT NULL,
	"unit_price_minor" bigint NOT NULL,
	"line_total_minor" bigint NOT NULL,
	"cost_minor" bigint,
	CONSTRAINT "sales_lines_org_id_key" UNIQUE("organisation_id","id"),
	CONSTRAINT "sales_lines_order_line_no_key" UNIQUE("sales_order_id","line_no"),
	CONSTRAINT "sales_lines_quantity_positive" CHECK ("ops"."sales_lines"."quantity" > 0 and "ops"."sales_lines"."quantity_kg" > 0),
	CONSTRAINT "sales_lines_money_not_negative" CHECK ("ops"."sales_lines"."unit_price_minor" >= 0 and "ops"."sales_lines"."line_total_minor" >= 0 and ("ops"."sales_lines"."cost_minor" is null or "ops"."sales_lines"."cost_minor" >= 0))
);
--> statement-breakpoint
ALTER TABLE "ops"."sales_lines" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ops"."sales_orders" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organisation_id" uuid NOT NULL,
	"number" text NOT NULL,
	"partner_id" uuid NOT NULL,
	"sale_date" date NOT NULL,
	"status" text DEFAULT 'quoted' NOT NULL,
	"currency" char(3) NOT NULL,
	"total_minor" bigint NOT NULL,
	"cost_minor" bigint,
	"notes" text,
	"fulfilled_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "sales_orders_org_id_key" UNIQUE("organisation_id","id"),
	CONSTRAINT "sales_orders_org_number_key" UNIQUE("organisation_id","number"),
	CONSTRAINT "sales_orders_status_valid" CHECK ("ops"."sales_orders"."status" in ('quoted', 'confirmed', 'fulfilled', 'cancelled')),
	CONSTRAINT "sales_orders_total_not_negative" CHECK ("ops"."sales_orders"."total_minor" >= 0),
	CONSTRAINT "sales_orders_fulfilled_has_cost" CHECK (("ops"."sales_orders"."status" = 'fulfilled') = ("ops"."sales_orders"."fulfilled_at" is not null and "ops"."sales_orders"."cost_minor" is not null)),
	CONSTRAINT "sales_orders_cancelled_at" CHECK (("ops"."sales_orders"."status" = 'cancelled') = ("ops"."sales_orders"."cancelled_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "ops"."sales_orders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ops"."invoices" ADD CONSTRAINT "invoices_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "tenancy"."organisations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops"."invoices" ADD CONSTRAINT "invoices_currency_currencies_code_fk" FOREIGN KEY ("currency") REFERENCES "ref"."currencies"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops"."invoices" ADD CONSTRAINT "invoices_order_fk" FOREIGN KEY ("organisation_id","sales_order_id") REFERENCES "ops"."sales_orders"("organisation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops"."sale_batch_allocations" ADD CONSTRAINT "sale_batch_allocations_line_fk" FOREIGN KEY ("organisation_id","sales_line_id") REFERENCES "ops"."sales_lines"("organisation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops"."sale_batch_allocations" ADD CONSTRAINT "sale_batch_allocations_batch_fk" FOREIGN KEY ("organisation_id","batch_id") REFERENCES "ops"."batches"("organisation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops"."sale_batch_allocations" ADD CONSTRAINT "sale_batch_allocations_location_fk" FOREIGN KEY ("organisation_id","storage_location_id") REFERENCES "ops"."storage_locations"("organisation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops"."sales_lines" ADD CONSTRAINT "sales_lines_unit_code_units_code_fk" FOREIGN KEY ("unit_code") REFERENCES "ref"."units"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops"."sales_lines" ADD CONSTRAINT "sales_lines_order_fk" FOREIGN KEY ("organisation_id","sales_order_id") REFERENCES "ops"."sales_orders"("organisation_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops"."sales_lines" ADD CONSTRAINT "sales_lines_item_fk" FOREIGN KEY ("organisation_id","catalogue_item_id") REFERENCES "ops"."catalogue_items"("organisation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops"."sales_lines" ADD CONSTRAINT "sales_lines_batch_fk" FOREIGN KEY ("organisation_id","batch_id") REFERENCES "ops"."batches"("organisation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops"."sales_orders" ADD CONSTRAINT "sales_orders_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "tenancy"."organisations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops"."sales_orders" ADD CONSTRAINT "sales_orders_currency_currencies_code_fk" FOREIGN KEY ("currency") REFERENCES "ref"."currencies"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops"."sales_orders" ADD CONSTRAINT "sales_orders_partner_fk" FOREIGN KEY ("organisation_id","partner_id") REFERENCES "ops"."trading_partners"("organisation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sale_batch_allocations_org_line_idx" ON "ops"."sale_batch_allocations" USING btree ("organisation_id","sales_line_id");--> statement-breakpoint
CREATE INDEX "sale_batch_allocations_org_batch_idx" ON "ops"."sale_batch_allocations" USING btree ("organisation_id","batch_id");--> statement-breakpoint
CREATE INDEX "sales_orders_org_status_date_idx" ON "ops"."sales_orders" USING btree ("organisation_id","status","sale_date");--> statement-breakpoint
CREATE INDEX "sales_orders_org_partner_idx" ON "ops"."sales_orders" USING btree ("organisation_id","partner_id");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "ops"."invoices" AS PERMISSIVE FOR ALL TO public USING ("ops"."invoices"."organisation_id" = app.current_org_id()) WITH CHECK ("ops"."invoices"."organisation_id" = app.current_org_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "ops"."sale_batch_allocations" AS PERMISSIVE FOR ALL TO public USING ("ops"."sale_batch_allocations"."organisation_id" = app.current_org_id()) WITH CHECK ("ops"."sale_batch_allocations"."organisation_id" = app.current_org_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "ops"."sales_lines" AS PERMISSIVE FOR ALL TO public USING ("ops"."sales_lines"."organisation_id" = app.current_org_id()) WITH CHECK ("ops"."sales_lines"."organisation_id" = app.current_org_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "ops"."sales_orders" AS PERMISSIVE FOR ALL TO public USING ("ops"."sales_orders"."organisation_id" = app.current_org_id()) WITH CHECK ("ops"."sales_orders"."organisation_id" = app.current_org_id());