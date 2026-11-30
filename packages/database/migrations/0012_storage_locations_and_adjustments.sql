-- Storage locations, and stock per batch per location (increment 3.5). Hand-edited from the
-- generated migration: existing balances and movements are moved into a "Main store" default
-- location per organisation before the new columns become NOT NULL.
CREATE TABLE "ops"."storage_locations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organisation_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "storage_locations_org_id_key" UNIQUE("organisation_id","id"),
	CONSTRAINT "storage_locations_kind_valid" CHECK ("ops"."storage_locations"."kind" in ('cold_room', 'freezer', 'ambient', 'ice_box', 'vehicle')),
	CONSTRAINT "storage_locations_default_active" CHECK (not ("ops"."storage_locations"."is_default" and "ops"."storage_locations"."archived_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "ops"."storage_locations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ops"."storage_locations" ADD CONSTRAINT "storage_locations_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "tenancy"."organisations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "storage_locations_org_name_key" ON "ops"."storage_locations" USING btree ("organisation_id","name") WHERE "ops"."storage_locations"."archived_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "storage_locations_org_default_key" ON "ops"."storage_locations" USING btree ("organisation_id") WHERE "ops"."storage_locations"."is_default";--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "ops"."storage_locations" AS PERMISSIVE FOR ALL TO public USING ("ops"."storage_locations"."organisation_id" = app.current_org_id()) WITH CHECK ("ops"."storage_locations"."organisation_id" = app.current_org_id());--> statement-breakpoint

-- Backfill across all tenants. RLS is forced even for the table owner, so lift the forcing for
-- these tables during the backfill only; it is restored below, in this same transaction.
ALTER TABLE "ops"."batches" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ops"."inventory_balances" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ops"."inventory_movements" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint

-- A default location for every organisation that already has stock.
INSERT INTO "ops"."storage_locations" ("id", "organisation_id", "name", "kind", "is_default")
SELECT gen_random_uuid(), o.organisation_id, 'Main store', 'ambient', true
FROM (SELECT DISTINCT "organisation_id" FROM "ops"."batches") AS o;--> statement-breakpoint

ALTER TABLE "ops"."inventory_balances" ADD COLUMN "storage_location_id" uuid;--> statement-breakpoint
ALTER TABLE "ops"."inventory_movements" ADD COLUMN "storage_location_id" uuid;--> statement-breakpoint
ALTER TABLE "ops"."inventory_movements" ADD COLUMN "loss_reason" text;--> statement-breakpoint
ALTER TABLE "ops"."inventory_movements" ADD COLUMN "note" text;--> statement-breakpoint
UPDATE "ops"."inventory_balances" b SET "storage_location_id" = l."id"
FROM "ops"."storage_locations" l
WHERE l."organisation_id" = b."organisation_id" AND l."is_default";--> statement-breakpoint
UPDATE "ops"."inventory_movements" m SET "storage_location_id" = l."id"
FROM "ops"."storage_locations" l
WHERE l."organisation_id" = m."organisation_id" AND l."is_default";--> statement-breakpoint
ALTER TABLE "ops"."batches" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ops"."inventory_balances" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ops"."inventory_movements" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ops"."storage_locations" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ops"."inventory_balances" ALTER COLUMN "storage_location_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "ops"."inventory_movements" ALTER COLUMN "storage_location_id" SET NOT NULL;--> statement-breakpoint

ALTER TABLE "ops"."inventory_balances" DROP CONSTRAINT "inventory_balances_pkey";--> statement-breakpoint
ALTER TABLE "ops"."inventory_balances" ADD CONSTRAINT "inventory_balances_batch_id_storage_location_id_pk" PRIMARY KEY("batch_id","storage_location_id");--> statement-breakpoint
ALTER TABLE "ops"."inventory_balances" ADD CONSTRAINT "inventory_balances_location_fk" FOREIGN KEY ("organisation_id","storage_location_id") REFERENCES "ops"."storage_locations"("organisation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops"."inventory_movements" ADD CONSTRAINT "inventory_movements_location_fk" FOREIGN KEY ("organisation_id","storage_location_id") REFERENCES "ops"."storage_locations"("organisation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops"."inventory_movements" ADD CONSTRAINT "inventory_movements_loss_reason" CHECK (("ops"."inventory_movements"."movement_type" = 'loss') = ("ops"."inventory_movements"."loss_reason" is not null));--> statement-breakpoint
ALTER TABLE "ops"."inventory_movements" ADD CONSTRAINT "inventory_movements_loss_reason_valid" CHECK ("ops"."inventory_movements"."loss_reason" is null or "ops"."inventory_movements"."loss_reason" in ('spoilage', 'rejection', 'damage', 'theft', 'shrinkage_drying', 'weighing_variance', 'other'));--> statement-breakpoint
ALTER TABLE "ops"."inventory_movements" ADD CONSTRAINT "inventory_movements_sign" CHECK (case when "ops"."inventory_movements"."movement_type" in ('receipt', 'transfer_in', 'processing_in', 'adjustment_gain') then "ops"."inventory_movements"."quantity_kg" > 0 else "ops"."inventory_movements"."quantity_kg" < 0 end);
