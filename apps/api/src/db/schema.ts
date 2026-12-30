import type { WanInterfaceInfo } from '@nms-olt/shared';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex
} from 'drizzle-orm/pg-core';

export const olts = pgTable('olts', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  brand: text('brand').notNull(),
  modelProfile: text('model_profile').notNull(),
  host: text('host').notNull(),
  syncMode: text('sync_mode').notNull().default('telnet_only'),
  snmpPort: integer('snmp_port').notNull().default(161),
  snmpVersion: text('snmp_version').notNull().default('2c'),
  snmpCommunityEnc: text('snmp_community_enc'),
  telnetPort: integer('telnet_port').notNull().default(23),
  telnetUsernameEnc: text('telnet_username_enc'),
  telnetPasswordEnc: text('telnet_password_enc'),
  telnetEnablePasswordEnc: text('telnet_enable_password_enc'),
  wanIpCommandTemplate: text('wan_ip_command_template'),
  pollIntervalSec: integer('poll_interval_sec').notNull().default(300),
  enableBgWanIp: boolean('enable_bg_wan_ip').notNull().default(true),
  enabled: boolean('enabled').notNull().default(true),
  lastSyncAt: timestamp('last_sync_at', { withTimezone: true }),
  lastSyncStatus: text('last_sync_status'),
  lastSyncError: text('last_sync_error'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

export const onus = pgTable(
  'onus',
  {
    id: serial('id').primaryKey(),
    oltId: integer('olt_id')
      .notNull()
      .references(() => olts.id, { onDelete: 'cascade' }),
    onuKey: text('onu_key').notNull(),
    frame: integer('frame').notNull(),
    slot: integer('slot').notNull(),
    port: integer('port').notNull(),
    onuNumber: integer('onu_number').notNull(),
    name: text('name').notNull().default(''),
    description: text('description').notNull().default(''),
    serialNumber: text('serial_number').notNull().default(''),
    rawSnHex: text('raw_sn_hex'),
    rxPowerDbm: doublePrecision('rx_power_dbm'),
    txPowerDbm: doublePrecision('tx_power_dbm'),
    oltRxPowerDbm: doublePrecision('olt_rx_power_dbm'),
    remoteIp: text('remote_ip'),
    wanInterfacesJson: jsonb('wan_interfaces_json').$type<WanInterfaceInfo[]>().notNull().default([]),
    status: text('status').notNull().default('OFFLINE'),
    rawStatus: text('raw_status'),
    lastDownCause: text('last_down_cause'),
    wanIpUpdatedAt: timestamp('wan_ip_updated_at', { withTimezone: true }),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('onus_olt_key_uidx').on(table.oltId, table.onuKey),
    index('onus_olt_status_idx').on(table.oltId, table.status),
    index('onus_status_idx').on(table.status),
    index('onus_sn_idx').on(table.serialNumber),
    index('onus_remote_ip_idx').on(table.remoteIp),
    index('onus_olt_pon_idx').on(table.oltId, table.frame, table.slot, table.port),
    index('onus_olt_rx_idx').on(table.oltId, table.rxPowerDbm),
    index('onus_wan_bg_idx').on(table.oltId, table.status, table.wanIpUpdatedAt, table.id)
  ]
);

export const unconfiguredOnus = pgTable(
  'unconfigured_onus',
  {
    id: serial('id').primaryKey(),
    oltId: integer('olt_id')
      .notNull()
      .references(() => olts.id, { onDelete: 'cascade' }),
    ponKey: text('pon_key').notNull(),
    serialNumber: text('serial_number').notNull(),
    model: text('model'),
    firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull()
  },
  (table) => [uniqueIndex('unconfigured_onus_olt_sn_uidx').on(table.oltId, table.serialNumber)]
);

export const unconfiguredScans = pgTable('unconfigured_scans', {
  oltId: integer('olt_id')
    .primaryKey()
    .references(() => olts.id, { onDelete: 'cascade' }),
  scannedAt: timestamp('scanned_at', { withTimezone: true }),
  error: text('error')
});

export const syncLogs = pgTable(
  'sync_logs',
  {
    id: serial('id').primaryKey(),
    oltId: integer('olt_id')
      .notNull()
      .references(() => olts.id, { onDelete: 'cascade' }),
    syncType: text('sync_type').notNull(),
    protocolUsed: text('protocol_used').notNull(),
    status: text('status').notNull(),
    onuCount: integer('onu_count').notNull().default(0),
    durationMs: integer('duration_ms'),
    message: text('message'),
    /** One command per line. */
    commands: text('commands'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true })
  },
  (table) => [index('sync_logs_olt_started_idx').on(table.oltId, table.startedAt)]
);

export const onuOpticalSamples = pgTable(
  'onu_optical_samples',
  {
    id: serial('id').primaryKey(),
    onuId: integer('onu_id')
      .notNull()
      .references(() => onus.id, { onDelete: 'cascade' }),
    oltId: integer('olt_id')
      .notNull()
      .references(() => olts.id, { onDelete: 'cascade' }),
    rxPowerDbm: doublePrecision('rx_power_dbm').notNull(),
    txPowerDbm: doublePrecision('tx_power_dbm'),
    oltRxPowerDbm: doublePrecision('olt_rx_power_dbm'),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('onu_optical_samples_onu_time_idx').on(table.onuId, table.recordedAt),
    index('onu_optical_samples_olt_time_idx').on(table.oltId, table.recordedAt),
    index('onu_optical_samples_olt_onu_time_idx').on(
      table.oltId,
      table.onuId,
      table.recordedAt,
      table.id
    ),
    index('onu_optical_samples_recorded_at_idx').on(table.recordedAt)
  ]
);

export const onuStatusEvents = pgTable(
  'onu_status_events',
  {
    id: serial('id').primaryKey(),
    onuId: integer('onu_id')
      .notNull()
      .references(() => onus.id, { onDelete: 'cascade' }),
    oltId: integer('olt_id')
      .notNull()
      .references(() => olts.id, { onDelete: 'cascade' }),
    previousStatus: text('previous_status').notNull(),
    newStatus: text('new_status').notNull(),
    rawStatus: text('raw_status'),
    lastDownCause: text('last_down_cause'),
    durationSec: integer('duration_sec'),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('onu_status_events_onu_time_idx').on(table.onuId, table.occurredAt),
    index('onu_status_events_time_idx').on(table.occurredAt)
  ]
);
