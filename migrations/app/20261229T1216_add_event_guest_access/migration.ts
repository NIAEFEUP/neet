#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/46b381615b27dfadc37a6ec73afab11a3125c234f3ab5efe8df9d7e64be2d89e/contract';
import startContract from '../../snapshots/46b381615b27dfadc37a6ec73afab11a3125c234f3ab5efe8df9d7e64be2d89e/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/517333a2848c5522f106521cebbb3fce50c5822d4727129e5adb8cdae3d7899e/contract';
import endContract from '../../snapshots/517333a2848c5522f106521cebbb3fce50c5822d4727129e5adb8cdae3d7899e/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'Event',
        column: col('allowGuests', 'bool', {
          notNull: true,
          default: lit(false),
          codecRef: { codecId: 'pg/bool@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Participant',
        column: col('guestTokenHash', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.dropNotNull({ schema: 'public', table: 'Participant', column: 'userId' }),
      this.createIndex({
        schema: 'public',
        table: 'Participant',
        index: 'Participant_eventId_guestTokenHash_idx_47cdad54',
        columns: ['eventId', 'guestTokenHash'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
