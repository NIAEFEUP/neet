#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/1a45590f99accd759cfaf1cdaf03bbfd5bbecdef9822e1bf5c00801577fe9ad2/contract';
import startContract from '../../snapshots/1a45590f99accd759cfaf1cdaf03bbfd5bbecdef9822e1bf5c00801577fe9ad2/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/46b381615b27dfadc37a6ec73afab11a3125c234f3ab5efe8df9d7e64be2d89e/contract';
import endContract from '../../snapshots/46b381615b27dfadc37a6ec73afab11a3125c234f3ab5efe8df9d7e64be2d89e/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, fn, primaryKey, rawSql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'EventCreator',
        columns: [
          col('createdAt', 'timestamptz', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamptz-temporal@1' },
          }),
          col('eventId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('userId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addUnique({
        schema: 'public',
        table: 'EventCreator',
        constraint: 'EventCreator_eventId_userId_key',
        columns: ['eventId', 'userId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'EventCreator',
        index: 'EventCreator_eventId_idx_6a266d47',
        columns: ['eventId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'EventCreator',
        index: 'EventCreator_userId_idx_a489d58a',
        columns: ['userId'],
      }),
      // Events used to point at at most one creator through Event.creatorId.
      // Copy those links into the new join table before the column is dropped
      // so existing events keep their creator.
      rawSql({
        id: 'data_migration.backfill-EventCreator-from-creatorId',
        label: 'Data transform: backfill EventCreator from Event.creatorId',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'copy Event.creatorId rows into EventCreator',
            sql: 'INSERT INTO "public"."EventCreator" ("id", "eventId", "userId", "createdAt") SELECT gen_random_uuid(), "Event"."id", "Event"."creatorId", now() FROM "public"."Event" WHERE "Event"."creatorId" IS NOT NULL ON CONFLICT ("eventId", "userId") DO NOTHING',
          },
        ],
        postcheck: [],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'EventCreator',
        foreignKey: {
          name: 'EventCreator_eventId_fkey',
          columns: ['eventId'],
          references: { schema: 'public', table: 'Event', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'EventCreator',
        foreignKey: {
          name: 'EventCreator_userId_fkey',
          columns: ['userId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.dropConstraint({
        schema: 'public',
        table: 'Event',
        constraint: 'Event_creatorId_fkey',
        kind: 'foreignKey',
      }),
      this.dropIndex({ schema: 'public', table: 'Event', index: 'Event_creatorId_idx_3a77d800' }),
      this.dropColumn({ schema: 'public', table: 'Event', column: 'creatorId' }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
