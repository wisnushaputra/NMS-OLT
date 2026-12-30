import { parseOnuKey, type ConnectionTestResult, type OnuStatus } from '@nms-olt/shared';
import type {
  DriverOnuRecord,
  DriverSingleOnuResult,
  DriverSyncResult,
  DriverUnconfiguredOnu,
  DriverWanIpResult,
  OltDriver,
  OltDriverConfig
} from '../types.js';

const SAMPLE_NAMES = [
  'Budi Santoso',
  'Sari Rahmawati',
  'Andi Wijaya',
  'Widi Haryati',
  'Rina Kusuma',
  'Dedi Kurniawan',
  'Agus Pratama',
  'Maya Putri',
  'Hendra Gunawan',
  'Dewi Lestari',
  'Fajar Nugroho',
  'Yuniarti'
];

const SAMPLE_STREETS = [
  'Jl. Terusan Kalijati 14A',
  'Komp. Antapani Blok C-12',
  'Jl. Buah Batu No. 88',
  'Perum Dago Asri Kav. 5',
  'Jl. Soekarno Hatta 210',
  'Komp. Margahayu Raya R-19'
];

function deterministicHash(seed: number): number {
  const x = Math.sin(seed * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}

export class MockOltDriver implements OltDriver {
  constructor(private readonly config: OltDriverConfig) {}

  async testConnection(): Promise<ConnectionTestResult> {
    return {
      ok: true,
      snmpOk: this.config.brand === 'zte',
      telnetOk: true,
      details: [
        `[SIMULATOR] Koneksi simulasi ${this.config.brand.toUpperCase()} (${this.config.modelProfile}) berhasil.`
      ],
      durationMs: 45
    };
  }

  async fetchInventory(): Promise<DriverSyncResult> {
    const onus: DriverOnuRecord[] = [];
    const totalPerOlt = 120;
    const isHuawei = this.config.brand === 'huawei';
    const frame = isHuawei ? 0 : 1;

    for (let idx = 0; idx < totalPerOlt; idx++) {
      const slot = Math.floor(idx / 32) + 1;
      const port = (Math.floor(idx / 8) % 4) + 1;
      const onuNumber = (idx % 8) + 1;
      const onuKey = `${frame}/${slot}/${port}:${onuNumber}`;

      const r = deterministicHash(this.config.id * 1000 + idx);
      let status: OnuStatus = 'ONLINE';
      let rawStatus = isHuawei ? 'online' : 'working';
      let lastDownCause: string | null = null;

      if (this.config.brand === 'zte' && this.config.modelProfile === 'zte_c6xx' && slot === 1 && port === 4) {
        status = 'LOS';
        rawStatus = 'LOS';
        lastDownCause = 'LOS';
      } else if (isHuawei && slot === 1 && port === 4 && onuNumber <= 5) {
        status = 'DYING_GASP';
        rawStatus = 'offline';
        lastDownCause = 'dying-gasp';
      } else if (r > 0.94) {
        status = 'LOS';
        rawStatus = isHuawei ? 'offline' : 'LOS';
        lastDownCause = isHuawei ? 'LOSi(Loss of signal for ONTi)' : 'LOS';
      } else if (r > 0.87) {
        status = 'DYING_GASP';
        rawStatus = isHuawei ? 'offline' : 'DyingGasp';
        lastDownCause = 'dying-gasp';
      } else if (r > 0.82) {
        status = 'OFFLINE';
        rawStatus = isHuawei ? 'offline' : 'OffLine';
        lastDownCause = 'deactive';
      }

      const customerName = `${SAMPLE_NAMES[idx % SAMPLE_NAMES.length]} #${idx + 1}`;
      const street = SAMPLE_STREETS[idx % SAMPLE_STREETS.length];
      const custCode = String(110152215000 + this.config.id * 1000 + idx);
      const snSuffix = (0xa1b2c000 + this.config.id * 500 + idx).toString(16).toUpperCase().padStart(8, '0');
      const serialNumber = isHuawei ? `HWTC-${snSuffix}` : `ZTEG${snSuffix}`;
      const rawSnHex = isHuawei ? `48575443${snSuffix}` : `5A544547${snSuffix}`;

      let rxPowerDbm: number | null = null;
      let txPowerDbm: number | null = null;
      let oltRxPowerDbm: number | null = null;

      if (status === 'ONLINE') {
        const attenRoll = deterministicHash(this.config.id * 700 + idx * 3);
        if (attenRoll > 0.91) {
          rxPowerDbm = Number((-28.2 - attenRoll * 2.5).toFixed(2)); // critical
        } else if (attenRoll > 0.78) {
          rxPowerDbm = Number((-25.2 - attenRoll * 2.4).toFixed(2)); // warning
        } else {
          rxPowerDbm = Number((-16.5 - attenRoll * 7.5).toFixed(2)); // normal
        }
        txPowerDbm = Number((2.05 + (idx % 5) * 0.14).toFixed(2));
        oltRxPowerDbm = Number((rxPowerDbm - 1.6).toFixed(2));
      }

      const remoteIp =
        status === 'ONLINE'
          ? `10.${250 + (this.config.id % 5)}.${slot}.${10 + idx}`
          : null;

      onus.push({
        onuKey,
        frame,
        slot,
        port,
        onuNumber,
        name: isHuawei ? `${customerName.replace(/\s+/g, '_')}_${custCode}` : customerName,
        description: isHuawei ? `${customerName.replace(/\s+/g, '_')}_${custCode}` : `${street} (${custCode})`,
        serialNumber,
        rawSnHex,
        rxPowerDbm,
        txPowerDbm,
        oltRxPowerDbm,
        remoteIp,
        wanInterfaces: remoteIp
          ? [
              {
                wanIndex: isHuawei ? 0 : 1,
                mode: isHuawei ? 'OMCI/IP0' : 'PPPoE',
                username: isHuawei ? null : `${custCode}@pass.net.id`,
                password: isHuawei ? null : custCode,
                serviceName: null,
                status: 'connected',
                cvlan: 1083,
                svlan: 0,
                currentIp: remoteIp,
                currentMask: '255.255.255.255',
                currentGateway: `10.${250 + (this.config.id % 5)}.0.1`,
                hostName: isHuawei ? null : 'omci_ipv4_pppoe_1',
                macAddress: null,
                ipHostId: 1
              }
            ]
          : [],
        status,
        rawStatus,
        lastDownCause
      });
    }

    return {
      protocolUsed: 'mock',
      onus,
      warnings: []
    };
  }

  async fetchUnconfiguredOnus(): Promise<DriverUnconfiguredOnu[]> {
    const isHuawei = this.config.brand === 'huawei';
    const frame = isHuawei ? 0 : 1;
    const suffix = (0xc0de0000 + this.config.id).toString(16).toUpperCase();
    const { onus } = await this.fetchInventory();
    const moved = onus.find((o) => o.status !== 'ONLINE');
    return [
      {
        frame,
        slot: 1,
        port: 2,
        serialNumber: isHuawei ? `HWTC-${suffix}` : `ZTEG${suffix}`,
        model: isHuawei ? 'HG8245H5' : null
      },
      // A modem already provisioned elsewhere, plugged into a different port.
      ...(moved ? [{ frame, slot: 2, port: 3, serialNumber: moved.serialNumber, model: null }] : [])
    ];
  }

  async restartOnu(): Promise<void> {
    // Nothing to restart in the simulator.
  }

  async fetchSingleOnu(onuKey: string): Promise<DriverSingleOnuResult> {
    const parsed = parseOnuKey(onuKey);
    const inv = await this.fetchInventory();
    const match = inv.onus.find((o) => o.onuKey === parsed.onuKey);
    const jitter = Number(((Math.random() - 0.5) * 0.2).toFixed(2));

    return {
      protocolUsed: 'mock',
      onu: {
        onuKey: parsed.onuKey,
        status: match?.status ?? 'ONLINE',
        rawStatus: match?.rawStatus ?? 'working',
        lastDownCause: match?.lastDownCause ?? null,
        rxPowerDbm:
          match?.rxPowerDbm !== null && match?.rxPowerDbm !== undefined
            ? Number((match.rxPowerDbm + jitter).toFixed(2))
            : null,
        txPowerDbm: match?.txPowerDbm ?? null,
        oltRxPowerDbm: match?.oltRxPowerDbm ?? null,
        remoteIp: match?.remoteIp ?? null,
        wanInterfaces: match?.wanInterfaces ?? []
      }
    };
  }

  async fetchWanIpBatch(onuKeys: string[]): Promise<Map<string, DriverWanIpResult>> {
    const inv = await this.fetchInventory();
    const map = new Map<string, DriverWanIpResult>();
    for (const key of onuKeys) {
      const match = inv.onus.find((o) => o.onuKey === key);
      map.set(key, {
        remoteIp: match?.remoteIp ?? null,
        wanInterfaces: match?.wanInterfaces ?? []
      });
    }
    return map;
  }
}
