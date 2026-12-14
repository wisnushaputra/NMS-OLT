import snmp from 'net-snmp';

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

export class SnmpClient {
  private readonly session: snmp.Session;

  constructor(options: SnmpClientOptions) {
    this.session = snmp.createSession(options.host, options.community, {
      port: options.port ?? 161,
      retries: options.retries ?? 1,
      timeout: options.timeoutMs ?? 5000,
      version: snmp.Version2c
    });
  }

  async getSysDescr(): Promise<string> {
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

  async subtreeWalk(baseOid: string, maxRepetitions = 20): Promise<SnmpVarbind[]> {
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
