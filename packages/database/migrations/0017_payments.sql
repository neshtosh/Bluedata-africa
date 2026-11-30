CREATE TABLE "ops"."payment_allocations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organisation_id" uuid NOT NULL,
	"payment_id" uuid NOT NULL,
	"invoice_id" uuid,
	"purchase_id" uuid,
	"amount_minor" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_allocations_one_document" CHECK (num_nonnulls("ops"."payment_allocations"."invoice_id", "ops"."payment_allocations"."purchase_id") = 1),
	CONSTRAINT "payment_allocations_amount_positive" CHECK ("ops"."payment_allocations"."amount_minor" > 0)
);
--> statement-breakpoint
ALTER TABLE "ops"."payment_allocations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ops"."payments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organisation_id" uuid NOT NULL,
	"number" text NOT NULL,
	"direction" text NOT NULL,
	"partner_id" uuid NOT NULL,
	"payment_date" date NOT NULL,
	"method" text NOT NULL,
	"reference" text,
	"currency" char(3) NOT NULL,
	"amount_minor" bigint NOT NULL,
	"notes" text,
	"reversed_at" timestamp with time zone,
	"reversal_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "payments_org_id_key" UNIQUE("organisation_id","id"),
	CONSTRAINT "payments_org_number_key" UNIQUE("organisation_id","number"),
	CONSTRAINT "payments_direction_valid" CHECK ("ops"."payments"."direction" in ('in', 'out')),
	CONSTRAINT "payments_method_valid" CHECK ("ops"."payments"."method" in ('cash', 'mobile_money', 'bank')),
	CONSTRAINT "payments_amount_positive" CHECK ("ops"."payments"."amount_minor" > 0),
	CONSTRAINT "payments_mobile_money_has_reference" CHECK ("ops"."payments"."method" <> 'mobile_money' or "ops"."payments"."reference" is not null),
	CONSTRAINT "payments_reversal_complete" CHECK (("ops"."payments"."reversed_at" is null) = ("ops"."payments"."reversal_reason" is null))
);
--> statement-breakpoint
ALTER TABLE "ops"."payments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ops"."payment_allocations" ADD CONSTRAINT "payment_allocations_payment_fk" FOREIGN KEY ("organisation_id","payment_id") REFERENCES "ops"."payments"("organisation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops"."payment_allocations" ADD CONSTRAINT "payment_allocations_invoice_fk" FOREIGN KEY ("organisation_id","invoice_id") REFERENCES "ops"."invoices"("organisation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops"."payment_allocations" ADD CONSTRAINT "payment_allocations_purchase_fk" FOREIGN KEY ("organisation_id","purchase_id") REFERENCES "ops"."purchases"("organisation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops"."payments" ADD CONSTRAINT "payments_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "tenancy"."organisations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops"."payments" ADD CONSTRAINT "payments_currency_currencies_code_fk" FOREIGN KEY ("currency") REFERENCES "ref"."currencies"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops"."payments" ADD CONSTRAINT "payments_partner_fk" FOREIGN KEY ("organisation_id","partner_id") REFERENCES "ops"."trading_partners"("organisation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payment_allocations_org_payment_idx" ON "ops"."payment_allocations" USING btree ("organisation_id","payment_id");--> statement-breakpoint
CREATE INDEX "payment_allocations_org_invoice_idx" ON "ops"."payment_allocations" USING btree ("organisation_id","invoice_id");--> statement-breakpoint
CREATE INDEX "payment_allocations_org_purchase_idx" ON "ops"."payment_allocations" USING btree ("organisation_id","purchase_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payments_org_method_reference_key" ON "ops"."payments" USING btree ("organisation_id","method",upper("reference")) WHERE "ops"."payments"."reference" is not null and "ops"."payments"."reversed_at" is null;--> statement-breakpoint
CREATE INDEX "payments_org_partner_idx" ON "ops"."payments" USING btree ("organisation_id","partner_id");--> statement-breakpoint
CREATE INDEX "payments_org_date_idx" ON "ops"."payments" USING btree ("organisation_id","payment_date");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "ops"."payment_allocations" AS PERMISSIVE FOR ALL TO public USING ("ops"."payment_allocations"."organisation_id" = app.current_org_id()) WITH CHECK ("ops"."payment_allocations"."organisation_id" = app.current_org_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "ops"."payments" AS PERMISSIVE FOR ALL TO public USING ("ops"."payments"."organisation_id" = app.current_org_id()) WITH CHECK ("ops"."payments"."organisation_id" = app.current_org_id());