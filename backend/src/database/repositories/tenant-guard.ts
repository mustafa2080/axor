import { sql } from 'drizzle-orm';
import { unauthorized } from '../../common/errors.js';
import type { Database, RowDataPacket } from '../client.js';

type Tx = Parameters<Parameters<Database['db']['transaction']>[0]>[0];

/**
 * Call it FIRST inside a transaction that writes for a company (ADR-0041 §race with suspension).
 *
 * Every request checks the company's status when it authenticates. But a request that passed that
 * check a millisecond before staff suspended the company would still write afterwards. This takes
 * a shared lock on the company row and re-reads the status inside the writing transaction:
 *  - if the suspension committed first, the write is refused (the same 401 the next request gets);
 *  - if the write got here first, the suspension waits for it and then takes effect.
 * Either way no write is committed after the suspension is. A shared lock, so writes of the same
 * company do not queue behind each other.
 */
export async function assertTenantActive(tx: Tx, tenantId: string, lock: 'shared' | 'exclusive' = 'shared'): Promise<void> {
  // MariaDB spells a shared row lock LOCK IN SHARE MODE (it has no FOR SHARE).
  const [rows] = (await tx.execute(
    sql`SELECT status FROM tenants WHERE id = ${tenantId} LIMIT 1 ${lock === 'exclusive' ? sql`FOR UPDATE` : sql`LOCK IN SHARE MODE`}`,
  )) as unknown as [RowDataPacket[]];
  const row = rows[0] as { status?: string } | undefined;
  if (row?.status !== 'active') throw unauthorized('Invalid or expired token');
}
