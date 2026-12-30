import { z } from 'zod';
import { SYNC_TYPES } from './types.js';

export const ONU_KEY_REGEX = /^(\d{1,2})\/(\d{1,2})\/(\d{1,2}):(\d{1,3})$/;

export interface ParsedOnuKey {
  frame: number;
  slot: number;
  port: number;
  onuNumber: number;
  pon: string;
  onuKey: string;
}

export function parseOnuKey(onuKey: string): ParsedOnuKey {
  const trimmed = onuKey.trim();
  const match = ONU_KEY_REGEX.exec(trimmed);
  if (!match) {
    throw new Error(`Invalid ONU key format: "${onuKey}". Expected frame/slot/port:onu`);
  }

  const frame = Number(match[1]);
  const slot = Number(match[2]);
  const port = Number(match[3]);
  const onuNumber = Number(match[4]);

  return {
    frame,
    slot,
    port,
    onuNumber,
    pon: `${frame}/${slot}/${port}`,
    onuKey: `${frame}/${slot}/${port}:${onuNumber}`
  };
}

export function assertSafeOnuKey(onuKey: string): string {
  return parseOnuKey(onuKey).onuKey;
}

const brandEnum = z.enum(['zte', 'huawei']);
const profileEnum = z.enum(['zte_c6xx', 'zte_c3xx', 'huawei_ma5800', 'huawei_ma5600']);
const syncModeEnum = z.enum(['hybrid', 'telnet_only', 'snmp_only', 'mock']);
const statusEnum = z.enum(['ONLINE', 'LOS', 'DYING_GASP', 'OFFLINE']);
const opticalHealthEnum = z.enum(['normal', 'warning', 'critical', 'unknown']);

export const createOltSchema = z.object({
  name: z.string().trim().min(2, 'Nama OLT minimal 2 karakter').max(80),
  brand: brandEnum,
  modelProfile: profileEnum,
  host: z
    .string()
    .trim()
    .min(3, 'IP atau hostname OLT wajib diisi')
    .max(255)
    .regex(/^[a-zA-Z0-9._:-]+$/, 'Hostname/IP mengandung karakter tidak valid'),
  syncMode: syncModeEnum.default('telnet_only'),
  snmpPort: z.coerce.number().int().min(1).max(65535).default(161),
  snmpVersion: z.enum(['2c']).default('2c'),
  snmpCommunity: z.string().trim().max(128).optional().nullable(),
  telnetPort: z.coerce.number().int().min(1).max(65535).default(23),
  telnetUsername: z.string().trim().max(128).optional().nullable(),
  telnetPassword: z.string().max(128).optional().nullable(),
  telnetEnablePassword: z.string().max(128).optional().nullable(),
  wanIpCommandTemplate: z
    .string()
    .trim()
    .max(200)
    .regex(/^[a-zA-Z0-9_\-/:. {}]*$/, 'Template perintah mengandung karakter terlarang')
    .optional()
    .nullable(),
  pollIntervalSec: z.coerce.number().int().min(30).max(86400).default(300),
  enableBgWanIp: z.boolean().default(true),
  enabled: z.boolean().default(true)
});

export const updateOltSchema = createOltSchema.partial();

export const onuQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  oltId: z.coerce.number().int().positive().optional(),
  brand: brandEnum.optional(),
  status: statusEnum.optional(),
  opticalHealth: opticalHealthEnum.optional(),
  sortBy: z.enum(['updatedAt', 'name', 'onuKey', 'rxPowerDbm', 'status']).default('onuKey'),
  sortDir: z.enum(['asc', 'desc']).default('asc'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(10).max(200).default(50)
});

export const syncLogQuerySchema = z.object({
  oltId: z.coerce.number().int().positive().optional(),
  syncType: z.enum(SYNC_TYPES).optional(),
  status: z.enum(['failed']).optional(),
  /** Text to find in the description or in the commands. */
  search: z.string().trim().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50)
});

/** The key the operator confirmed, so a stale page can never restart a different modem. */
export const onuRestartSchema = z.object({
  onuKey: z.string().min(1)
});

export const unconfiguredScanSchema = z.object({
  oltId: z.number().int().positive().optional()
});

export const ponStatusQuerySchema = z.object({
  oltId: z.coerce.number().int().positive().optional(),
  brand: brandEnum.optional(),
  ponHealth: z.enum(['PON_DOWN', 'DEGRADED', 'HEALTHY']).optional()
});

export const onuHistoryQuerySchema = z.object({
  days: z.coerce
    .number()
    .int()
    .refine((v): v is 7 | 14 | 30 => v === 7 || v === 14 || v === 30, {
      message: 'Rentang hari harus 7, 14, atau 30'
    })
    .default(7)
});

export const duplicateQuerySchema = z.object({
  type: z.enum(['name', 'pppoe_username', 'serial_number']).optional(),
  search: z.string().trim().max(120).optional(),
  crossOltOnly: z
    .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
    .optional()
    .transform((v) => v === true || v === 'true' || v === '1'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25)
});

export type CreateOltInput = z.infer<typeof createOltSchema>;
export type UpdateOltInput = z.infer<typeof updateOltSchema>;
export type OnuQueryInput = z.infer<typeof onuQuerySchema>;
