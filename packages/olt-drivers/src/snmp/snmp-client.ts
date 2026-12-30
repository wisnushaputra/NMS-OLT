import snmp from 'net-snmp';
import { recordCommand } from '../command-trace.js';
import { HUAWEI_GPON_OIDS } from '../parsers/huawei-parser.js';
import { ZTE_C3XX_OIDS, ZTE_C6XX_OIDS } from '../parsers/zte-parser.js';

const OID_NAMES = new Map<string, string>(
  [HUAWEI_GPON_OIDS, ZTE_C3XX_OIDS, ZTE_C6XX_OIDS].flatMap((oids) =>
    Object.entries(oids).map(([name, oid]): [string, string] => [oid, name])
  )
);

const describeOid = (oid: string): string =>
  OID_NAMES.has(oid) ? `${oid} (${OID_NAMES.get(oid)})` : oid;

export interface SnmpVarbind {
  oid: string;
  value: Buffer | string | number;
}

export interface SnmpClientOptions {
  host: string;
  port?: number;
  community: string;
  timeoutMs?: number;
  retries?: number;
}

/**
 * Reads one optical column for the given `ifIndex.onu` indexes, a few requests at a time.
 * The OLT spends this time waiting on each ONU, so parallel requests help here (measured on a C320:
 * ~90-170 ms per ONU sequentially, ~28 ms with 4 in flight), unlike walks of plain OLT tables.
 * Some models append a trailing instance number to the index (C320: `ifIndex.onu.1`) and others do
 * not (MA5800: `ifIndex.onu`), so the suffix is taken from the first row of the column.
 * Stops at the first failed request and returns what was read so far.
 */
export async function readOpticalByIndex(
  snmpClient: SnmpClient,
  baseOid: string,
  indexes: string[],
  { batchSize = 5, concurrency = 4 } = {}
): Promise<{ values: Map<string, SnmpVarbind['value']>; error: Error | null }> {
  const values = new Map<string, SnmpVarbind['value']>();
  let error: Error | null = null;
  let cursor = 0;
  if (indexes.length === 0) return { values, error };

  let suffix = '';
  try {
    const [first] = await snmpClient.getNext([baseOid]);
    if (!first?.oid.startsWith(`${baseOid}.`)) return { values, error };
    const extra = first.oid.slice(baseOid.length + 1).split('.').slice(2);
    suffix = extra.map((part) => `.${part}`).join('');
  } catch (err) {
    return { values, error: err as Error };
  }

  const worker = async () => {
    while (!error && cursor < indexes.length) {
      const batch = indexes.slice(cursor, cursor + batchSize);
      cursor += batchSize;
      try {
        const indexByOid = new Map(batch.map((idx) => [`${baseOid}.${idx}${suffix}`, idx]));
        for (const vb of await snmpClient.get([...indexByOid.keys()])) {
          const index = indexByOid.get(vb.oid);
          if (index) values.set(index, vb.value);
        }
      } catch (err) {
        error = err as Error;
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  // One line for the column: a full sync reads hundreds of small batches.
  recordCommand(`SNMP GET ${describeOid(baseOid)} untuk ${Math.min(cursor, indexes.length)} ONU`);
  return { values, error };
}

export class SnmpClient {
  private readonly session: snmp.Session;

  constructor(options: SnmpClientOptions) {
    this.session = snmp.createSession(options.host, options.community, {
      port: options.port ?? 161,
      retries: options.retries ?? 3,
      timeout: options.timeoutMs ?? 5000,
      version: snmp.Version2c
    });
    // net-snmp emits 'error' for undecodable datagrams; without a listener that crashes the process.
    // The affected request is still retried and eventually rejects with a timeout.
    this.session.on('error', () => undefined);
  }

  async getSysDescr(): Promise<string> {
    recordCommand('SNMP GET 1.3.6.1.2.1.1.1.0 (sysDescr)');
    return new Promise((resolve, reject) => {
      this.session.get(['1.3.6.1.2.1.1.1.0'], (error, varbinds) => {
        if (error) {
          reject(error);
          return;
        }
        const vb = varbinds?.[0];
        if (!vb || snmp.isVarbindError(vb)) {
          reject(new Error('SNMP sysDescr unavailable'));
          return;
        }
        resolve(Buffer.isBuffer(vb.value) ? vb.value.toString('utf8') : String(vb.value ?? ''));
      });
    });
  }

  /** Values for exactly these OIDs; missing instances are left out. */
  async get(oids: string[]): Promise<SnmpVarbind[]> {
    return this.request('get', oids);
  }

  async getNext(oids: string[]): Promise<SnmpVarbind[]> {
    recordCommand(`SNMP GETNEXT ${oids.map(describeOid).join(', ')}`);
    return this.request('getNext', oids);
  }

  private request(method: 'get' | 'getNext', oids: string[]): Promise<SnmpVarbind[]> {
    return new Promise((resolve, reject) => {
      this.session[method](oids, (error, varbinds) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(
          varbinds
            .filter((vb) => !snmp.isVarbindError(vb))
            .map((vb) => ({ oid: vb.oid, value: vb.value as Buffer | string | number }))
        );
      });
    });
  }

  async subtreeWalk(baseOid: string, maxRepetitions = 20): Promise<SnmpVarbind[]> {
    recordCommand(`SNMP WALK ${describeOid(baseOid)}`);
    return new Promise((resolve, reject) => {
      const results: SnmpVarbind[] = [];
      this.session.subtree(
        baseOid,
        maxRepetitions,
        (varbinds) => {
          for (const vb of varbinds) {
            if (!snmp.isVarbindError(vb)) {
              results.push({
                oid: vb.oid,
                value: vb.value as Buffer | string | number
              });
            }
          }
        },
        (error) => {
          if (error) {
            reject(error);
            return;
          }
          resolve(results);
        }
      );
    });
  }

  close(): void {
    try {
      this.session.close();
    } catch {
      // Ignore close errors
    }
  }
}

/**
 * Status is mandatory: continuing without it would mark every ONU OFFLINE and discard its live data.
 */
export async function walkOnuStatus(
  snmpClient: SnmpClient,
  oid: string,
  inventoryCount: number
): Promise<SnmpVarbind[]> {
  const rows = await snmpClient.subtreeWalk(oid).catch((err) => {
    throw new Error(`Status ONU gagal dibaca via SNMP: ${(err as Error).message}`);
  });
  if (rows.length === 0 && inventoryCount > 0) {
    throw new Error('Status ONU tidak tersedia via SNMP (periksa profil model OLT)');
  }
  return rows;
}
