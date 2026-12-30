import type { DbContext } from './client.js';

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS olts (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  brand TEXT NOT NULL,
  model_profile TEXT NOT NULL,
  host TEXT NOT NULL,
  sync_mode TEXT NOT NULL DEFAULT 'telnet_only',
  snmp_port INTEGER NOT NULL DEFAULT 161,
  snmp_version TEXT NOT NULL DEFAULT '2c',
  snmp_community_enc TEXT,
  telnet_port INTEGER NOT NULL DEFAULT 23,
  telnet_username_enc TEXT,
  telnet_password_enc TEXT,
  telnet_enable_password_enc TEXT,
  wan_ip_command_template TEXT,
  poll_interval_sec INTEGER NOT NULL DEFAULT 300,
  enable_bg_wan_ip BOOLEAN NOT NULL DEFAULT TRUE,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  last_sync_at TIMESTAMPTZ,
  last_sync_status TEXT,
  last_sync_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS onus (
  id SERIAL PRIMARY KEY,
  olt_id INTEGER NOT NULL REFERENCES olts(id) ON DELETE CASCADE,
  onu_key TEXT NOT NULL,
  frame INTEGER NOT NULL,
  slot INTEGER NOT NULL,
  port INTEGER NOT NULL,
  onu_number INTEGER NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  serial_number TEXT NOT NULL DEFAULT '',
  raw_sn_hex TEXT,
  rx_power_dbm DOUBLE PRECISION,
  tx_power_dbm DOUBLE PRECISION,
  olt_rx_power_dbm DOUBLE PRECISION,
  remote_ip TEXT,
  wan_interfaces_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'OFFLINE',
  raw_status TEXT,
  last_down_cause TEXT,
  wan_ip_updated_at TIMESTAMPTZ,
  last_seen_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS onus_olt_key_uidx ON onus (olt_id, onu_key);
CREATE INDEX IF NOT EXISTS onus_olt_status_idx ON onus (olt_id, status);
CREATE INDEX IF NOT EXISTS onus_status_idx ON onus (status);
CREATE INDEX IF NOT EXISTS onus_sn_idx ON onus (serial_number);
CREATE INDEX IF NOT EXISTS onus_remote_ip_idx ON onus (remote_ip);
CREATE INDEX IF NOT EXISTS onus_olt_pon_idx ON onus (olt_id, frame, slot, port);
CREATE INDEX IF NOT EXISTS onus_olt_rx_idx ON onus (olt_id, rx_power_dbm);
CREATE INDEX IF NOT EXISTS onus_wan_bg_idx ON onus (olt_id, status, wan_ip_updated_at, id);

CREATE TABLE IF NOT EXISTS unconfigured_onus (
  id SERIAL PRIMARY KEY,
  olt_id INTEGER NOT NULL REFERENCES olts(id) ON DELETE CASCADE,
  pon_key TEXT NOT NULL,
  serial_number TEXT NOT NULL,
  model TEXT,
  first_seen_at TIMESTAMPTZ NOT NULL,
  last_seen_at TIMESTAMPTZ NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS unconfigured_onus_olt_sn_uidx ON unconfigured_onus (olt_id, serial_number);

CREATE TABLE IF NOT EXISTS unconfigured_scans (
  olt_id INTEGER PRIMARY KEY REFERENCES olts(id) ON DELETE CASCADE,
  scanned_at TIMESTAMPTZ,
  error TEXT
);

CREATE TABLE IF NOT EXISTS sync_logs (
  id SERIAL PRIMARY KEY,
  olt_id INTEGER NOT NULL REFERENCES olts(id) ON DELETE CASCADE,
  sync_type TEXT NOT NULL,
  protocol_used TEXT NOT NULL,
  status TEXT NOT NULL,
  onu_count INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER,
  message TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ
);

ALTER TABLE sync_logs ADD COLUMN IF NOT EXISTS commands TEXT;

CREATE INDEX IF NOT EXISTS sync_logs_olt_started_idx ON sync_logs (olt_id, started_at);

CREATE TABLE IF NOT EXISTS onu_optical_samples (
  id SERIAL PRIMARY KEY,
  onu_id INTEGER NOT NULL REFERENCES onus(id) ON DELETE CASCADE,
  olt_id INTEGER NOT NULL REFERENCES olts(id) ON DELETE CASCADE,
  rx_power_dbm DOUBLE PRECISION NOT NULL,
  tx_power_dbm DOUBLE PRECISION,
  olt_rx_power_dbm DOUBLE PRECISION,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS onu_optical_samples_onu_time_idx ON onu_optical_samples (onu_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS onu_optical_samples_olt_time_idx ON onu_optical_samples (olt_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS onu_optical_samples_olt_onu_time_idx ON onu_optical_samples (olt_id, onu_id, recorded_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS onu_optical_samples_recorded_at_idx ON onu_optical_samples (recorded_at);

CREATE TABLE IF NOT EXISTS onu_status_events (
  id SERIAL PRIMARY KEY,
  onu_id INTEGER NOT NULL REFERENCES onus(id) ON DELETE CASCADE,
  olt_id INTEGER NOT NULL REFERENCES olts(id) ON DELETE CASCADE,
  previous_status TEXT NOT NULL,
  new_status TEXT NOT NULL,
  raw_status TEXT,
  last_down_cause TEXT,
  duration_sec INTEGER,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS onu_status_events_onu_time_idx ON onu_status_events (onu_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS onu_status_events_time_idx ON onu_status_events (occurred_at DESC);
`;

export async function ensureSchema(dbCtx: DbContext): Promise<void> {
  await dbCtx.execRaw(SCHEMA_SQL);
}
