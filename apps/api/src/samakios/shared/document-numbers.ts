import { documentSequences, type Transaction } from '@blue/database';
import { sql } from 'drizzle-orm';

/**
 * Next document number for the organisation, per type and year: PO-2026-000001,
 * INV-2026-000042. The sequence row is created on first use and incremented under its row lock
 * inside the caller's transaction, so numbers never repeat (and a rolled-back document gives its
 * number back).
 */
export async function nextNumber(
  tx: Transaction,
  documentType: string,
  prefix: string,
  date: string,
): Promise<string> {
  const period = date.slice(0, 4);
  const [row] = await tx
    .insert(documentSequences)
    .values({ organisationId: sql`app.current_org_id()`, documentType, period, nextValue: 2 })
    .onConflictDoUpdate({
      target: [
        documentSequences.organisationId,
        documentSequences.documentType,
        documentSequences.period,
      ],
      set: { nextValue: sql`${documentSequences.nextValue} + 1` },
    })
    .returning({ value: sql<string>`${documentSequences.nextValue} - 1` });
  if (!row) throw new Error('document sequence returned no row');
  return `${prefix}-${period}-${String(row.value).padStart(6, '0')}`;
}
