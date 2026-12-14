import { describe, expect, it } from 'vitest';
import {
  assertSafeOnuKey,
  classifyOltHealth,
  classifyOpticalPower,
  classifyPonPortHealth,
  createOltSchema,
  detectDuplicates,
  duplicateQuerySchema,
  extractEffectivePppoeUsername,
  normalizeHuaweiStatus,
  normalizeZteStatus,
  onuHistoryQuerySchema,
  parseOnuKey,
  shouldRecordOpticalSample,
  summarizeOnuHistory
} from '../index.js';

describe('classifyOpticalPower', () => {
  it('handles boundary thresholds accurately', () => {
    expect(classifyOpticalPower(null)).toBe('unknown');
    expect(classifyOpticalPower(undefined)).toBe('unknown');
    expect(classifyOpticalPower(-7.9)).toBe('warning');
    expect(classifyOpticalPower(-8.0)).toBe('normal');
    expect(classifyOpticalPower(-18.42)).toBe('normal');
    expect(classifyOpticalPower(-24.9)).toBe('normal');
    expect(classifyOpticalPower(-25.0)).toBe('warning');
    expect(classifyOpticalPower(-27.99)).toBe('warning');
    expect(classifyOpticalPower(-28.0)).toBe('critical');
    expect(classifyOpticalPower(-32.5)).toBe('critical');
  });
});

describe('status normalization', () => {
  it('normalizes ZTE states to ONLINE, LOS, DYING_GASP, OFFLINE', () => {
    expect(normalizeZteStatus('working')).toBe('ONLINE');
    expect(normalizeZteStatus(3)).toBe('ONLINE');
    expect(normalizeZteStatus('LOS')).toBe('LOS');
    expect(normalizeZteStatus('LOSi')).toBe('LOS');
    expect(normalizeZteStatus(1)).toBe('LOS');
    expect(normalizeZteStatus('DyingGasp')).toBe('DYING_GASP');
    expect(normalizeZteStatus(4)).toBe('DYING_GASP');
    expect(normalizeZteStatus('OffLine')).toBe('OFFLINE');
    expect(normalizeZteStatus('OffLine', 'dying-gasp')).toBe('DYING_GASP');
    expect(normalizeZteStatus(2)).toBe('OFFLINE');
    expect(normalizeZteStatus(6)).toBe('OFFLINE');
  });

  it('normalizes Huawei run state and last down cause', () => {
    expect(normalizeHuaweiStatus('online')).toBe('ONLINE');
    expect(normalizeHuaweiStatus(1)).toBe('ONLINE');
    expect(normalizeHuaweiStatus('offline', 'dying-gasp')).toBe('DYING_GASP');
    expect(normalizeHuaweiStatus('offline', 'LOSi(Loss of signal for ONTi)')).toBe('LOS');
    expect(normalizeHuaweiStatus('offline', 'LOFi')).toBe('LOS');
    expect(normalizeHuaweiStatus('offline', 'deactive')).toBe('OFFLINE');
    expect(normalizeHuaweiStatus('offline', null)).toBe('OFFLINE');
  });
});

describe('parseOnuKey & command injection protection', () => {
  it('parses valid ZTE and Huawei GPON ONU keys', () => {
    expect(parseOnuKey('1/1/1:16')).toEqual({
      frame: 1,
      slot: 1,
      port: 1,
      onuNumber: 16,
      pon: '1/1/1',
      onuKey: '1/1/1:16'
    });
    expect(assertSafeOnuKey(' 0/1/1:3 ')).toBe('0/1/1:3');
  });

  it('rejects command injection payloads and malformed keys', () => {
    expect(() => parseOnuKey('1/1/1:16; reboot')).toThrow();
    expect(() => parseOnuKey('1/1/1:16\nshow running-config')).toThrow();
    expect(() => parseOnuKey('1/1/1:16 && rm -rf')).toThrow();
    expect(() => parseOnuKey('')).toThrow();
    expect(() => parseOnuKey('gpon-onu_1/1/1:16')).toThrow();
  });

  it('validates createOltSchema safely', () => {
    const parsed = createOltSchema.parse({
      name: 'OLT-ANTAPANI-01',
      brand: 'zte',
      modelProfile: 'zte_c6xx',
      host: '10.10.10.1',
      syncMode: 'hybrid',
      snmpCommunity: 'passnetro'
    });
    expect(parsed.snmpPort).toBe(161);
    expect(parsed.telnetPort).toBe(23);

    expect(() =>
      createOltSchema.parse({
        name: 'Bad',
        brand: 'zte',
        modelProfile: 'zte_c6xx',
        host: '10.10.10.1; whoami',
        wanIpCommandTemplate: 'show gpon; reboot'
      })
    ).toThrow();
  });
});

describe('PON port & OLT health classifiers', () => {
  it('classifies PON_DOWN with LOS vs DyingGasp vs Offline cause', () => {
    expect(
      classifyPonPortHealth({
        totalOnus: 8,
        onlineCount: 0,
        losCount: 8,
        dyingGaspCount: 0,
        offlineCount: 0,
        criticalOpticalCount: 0
      })
    ).toEqual({
      health: 'PON_DOWN',
      downIndication: 'Indikasi putus fiber / SFP PON (mayoritas LOS)'
    });

    expect(
      classifyPonPortHealth({
        totalOnus: 6,
        onlineCount: 0,
        losCount: 1,
        dyingGaspCount: 5,
        offlineCount: 0,
        criticalOpticalCount: 0
      })
    ).toEqual({
      health: 'PON_DOWN',
      downIndication: 'Indikasi listrik area padam (mayoritas DyingGasp)'
    });

    expect(
      classifyPonPortHealth({
        totalOnus: 4,
        onlineCount: 0,
        losCount: 0,
        dyingGaspCount: 0,
        offlineCount: 4,
        criticalOpticalCount: 0
      })
    ).toEqual({
      health: 'PON_DOWN',
      downIndication: 'Seluruh ONU offline'
    });
  });

  it('classifies DEGRADED and HEALTHY PON ports accurately', () => {
    expect(
      classifyPonPortHealth({
        totalOnus: 8,
        onlineCount: 3,
        losCount: 1,
        dyingGaspCount: 4,
        offlineCount: 0,
        criticalOpticalCount: 0
      }).health
    ).toBe('DEGRADED');

    expect(
      classifyPonPortHealth({
        totalOnus: 16,
        onlineCount: 13,
        losCount: 3,
        dyingGaspCount: 0,
        offlineCount: 0,
        criticalOpticalCount: 0
      })
    ).toEqual({
      health: 'DEGRADED',
      downIndication: 'Gangguan massal pada PON port'
    });

    expect(
      classifyPonPortHealth({
        totalOnus: 16,
        onlineCount: 16,
        losCount: 0,
        dyingGaspCount: 0,
        offlineCount: 0,
        criticalOpticalCount: 3
      })
    ).toEqual({
      health: 'DEGRADED',
      downIndication: 'Redaman kritis pada beberapa ONU'
    });

    expect(
      classifyPonPortHealth({
        totalOnus: 8,
        onlineCount: 7,
        losCount: 1,
        dyingGaspCount: 0,
        offlineCount: 0,
        criticalOpticalCount: 1
      })
    ).toEqual({
      health: 'HEALTHY',
      downIndication: null
    });
  });

  it('classifies OLT overall health status', () => {
    expect(
      classifyOltHealth({
        lastSyncStatus: 'failed',
        totalPons: 4,
        downPons: 0,
        degradedPons: 0,
        totalOnus: 100,
        onlineCount: 95
      })
    ).toBe('DOWN');

    expect(
      classifyOltHealth({
        lastSyncStatus: null,
        totalPons: 0,
        downPons: 0,
        degradedPons: 0,
        totalOnus: 0,
        onlineCount: 0
      })
    ).toBe('UNKNOWN');

    expect(
      classifyOltHealth({
        lastSyncStatus: 'success',
        totalPons: 4,
        downPons: 1,
        degradedPons: 0,
        totalOnus: 32,
        onlineCount: 24
      })
    ).toBe('DEGRADED');

    expect(
      classifyOltHealth({
        lastSyncStatus: 'success',
        totalPons: 4,
        downPons: 0,
        degradedPons: 0,
        totalOnus: 32,
        onlineCount: 30
      })
    ).toBe('HEALTHY');
  });
});

describe('ONU history smart sampling & summarization', () => {
  it('records optical sample only on first, hourly, >=1.5 dBm delta, or force', () => {
    const t0 = new Date('2026-12-15T00:00:00Z');
    const t10m = new Date('2026-12-15T00:10:00Z');
    const t61m = new Date('2026-12-15T01:01:00Z');

    expect(
      shouldRecordOpticalSample({
        rxPowerDbm: null,
        lastSampleRx: -19.0,
        lastSampleAt: t0,
        now: t61m
      })
    ).toBe(false);

    expect(
      shouldRecordOpticalSample({
        rxPowerDbm: -19.0,
        lastSampleRx: null,
        lastSampleAt: null,
        now: t0
      })
    ).toBe(true);

    expect(
      shouldRecordOpticalSample({
        rxPowerDbm: -19.2,
        lastSampleRx: -19.0,
        lastSampleAt: t0,
        now: t10m
      })
    ).toBe(false);

    expect(
      shouldRecordOpticalSample({
        rxPowerDbm: -20.6,
        lastSampleRx: -19.0,
        lastSampleAt: t0,
        now: t10m
      })
    ).toBe(true);

    expect(
      shouldRecordOpticalSample({
        rxPowerDbm: -19.0,
        lastSampleRx: -19.0,
        lastSampleAt: t0,
        now: t61m
      })
    ).toBe(true);

    expect(
      shouldRecordOpticalSample({
        rxPowerDbm: -19.0,
        lastSampleRx: -19.0,
        lastSampleAt: t0,
        now: t10m,
        force: true
      })
    ).toBe(true);
  });

  it('summarizes STABLE, DEGRADING, FLAPPING, and NO_DATA diagnoses accurately', () => {
    expect(
      summarizeOnuHistory({ days: 7, opticalSamples: [], statusEvents: [] }).diagnosis
    ).toBe('NO_DATA');

    const stable = summarizeOnuHistory({
      days: 7,
      opticalSamples: [{ rxPowerDbm: -19.0 }, { rxPowerDbm: -19.3 }, { rxPowerDbm: -19.1 }],
      statusEvents: [{ newStatus: 'DYING_GASP' }, { newStatus: 'ONLINE' }]
    });
    expect(stable.diagnosis).toBe('STABLE');
    expect(stable.downCount).toBe(1);
    expect(stable.dyingGaspCount).toBe(1);

    const degrading = summarizeOnuHistory({
      days: 7,
      opticalSamples: [{ rxPowerDbm: -19.5 }, { rxPowerDbm: -22.8 }],
      statusEvents: []
    });
    expect(degrading.diagnosis).toBe('DEGRADING');
    expect(degrading.trendDbm).toBe(-3.3);

    const flapping = summarizeOnuHistory({
      days: 7,
      opticalSamples: [{ rxPowerDbm: -20.0 }, { rxPowerDbm: -20.1 }],
      statusEvents: [
        { newStatus: 'LOS' },
        { newStatus: 'ONLINE' },
        { newStatus: 'LOS' },
        { newStatus: 'ONLINE' },
        { newStatus: 'DYING_GASP' }
      ]
    });
    expect(flapping.diagnosis).toBe('FLAPPING');
    expect(flapping.downCount).toBe(3);
  });

  it('validates onuHistoryQuerySchema days strictly', () => {
    expect(onuHistoryQuerySchema.parse({}).days).toBe(7);
    expect(onuHistoryQuerySchema.parse({ days: '30' }).days).toBe(30);
    expect(() => onuHistoryQuerySchema.parse({ days: '99' })).toThrow();
  });
});

describe('detectDuplicates', () => {
  it('extracts PPPoE username from WAN interfaces first and falls back to email-like description', () => {
    expect(
      extractEffectivePppoeUsername(
        [
          {
            wanIndex: 1,
            mode: 'PPPoE',
            username: '32732000038@pass.net.id',
            password: 'secret',
            serviceName: null,
            status: 'connected',
            cvlan: 1083,
            svlan: null,
            currentIp: '10.251.3.74',
            currentMask: null,
            currentGateway: null,
            hostName: null,
            macAddress: null,
            ipHostId: null
          }
        ],
        'Budi Santoso'
      )
    ).toBe('32732000038@pass.net.id');

    expect(extractEffectivePppoeUsername([], '32732000450@pass.net.id')).toBe(
      '32732000450@pass.net.id'
    );
    expect(extractEffectivePppoeUsername([], 'DANI SUSANTO')).toBeNull();
  });

  it('detects cross-OLT duplicate SN, PPPoE username, and Name while ignoring placeholders', () => {
    const members = [
      {
        id: 1,
        oltId: 10,
        oltName: 'OLT-ZTE-1',
        oltBrand: 'zte' as const,
        onuKey: '1/1/1:1',
        name: 'Budi   Santoso',
        description: null,
        serialNumber: 'HWTC-B7998DB4',
        pppoeUsername: '32732000038@pass.net.id',
        remoteIp: '10.251.3.74',
        rxPowerDbm: -18.5,
        status: 'ONLINE' as const
      },
      {
        id: 2,
        oltId: 20,
        oltName: 'OLT-HUAWEI-1',
        oltBrand: 'huawei' as const,
        onuKey: '0/1/1:3',
        name: 'budi santoso',
        description: null,
        serialNumber: 'hwtcb7998db4',
        pppoeUsername: '32732000038@PASS.NET.ID',
        remoteIp: '10.253.6.101',
        rxPowerDbm: -20.1,
        status: 'ONLINE' as const
      },
      {
        id: 3,
        oltId: 10,
        oltName: 'OLT-ZTE-1',
        oltBrand: 'zte' as const,
        onuKey: '1/1/1:2',
        name: 'ONU-1/1/1:2',
        description: null,
        serialNumber: '--',
        pppoeUsername: null,
        remoteIp: null,
        rxPowerDbm: null,
        status: 'LOS' as const
      },
      {
        id: 4,
        oltId: 20,
        oltName: 'OLT-HUAWEI-1',
        oltBrand: 'huawei' as const,
        onuKey: '0/1/1:4',
        name: 'ONT-0/1/1:4',
        description: null,
        serialNumber: '-',
        pppoeUsername: 'n/a',
        remoteIp: null,
        rxPowerDbm: null,
        status: 'OFFLINE' as const
      }
    ];

    const full = detectDuplicates(members);
    expect(full.summary.totalGroups).toBe(3);
    expect(full.summary.crossOltGroups).toBe(3);
    expect(full.summary.totalAffectedOnus).toBe(2);
    expect(full.summary.byField).toEqual({
      serial_number: 1,
      pppoe_username: 1,
      name: 1
    });

    const snOnly = detectDuplicates(members, { type: 'serial_number' });
    expect(snOnly.summary.totalGroups).toBe(3);
    expect(snOnly.groups).toHaveLength(1);
    expect(snOnly.groups[0].normalizedValue).toBe('HWTCB7998DB4');
    expect(snOnly.groups[0].crossOlt).toBe(true);

    const parsed = duplicateQuerySchema.parse({
      type: 'pppoe_username',
      crossOltOnly: 'true',
      search: '32732000038'
    });
    expect(parsed.crossOltOnly).toBe(true);
    expect(parsed.page).toBe(1);
    expect(parsed.pageSize).toBe(25);
    expect(detectDuplicates(members, parsed).groups).toHaveLength(1);

    const page1 = detectDuplicates(members, { page: 1, pageSize: 2 });
    expect(page1.page).toBe(1);
    expect(page1.pageSize).toBe(2);
    expect(page1.totalFilteredGroups).toBe(3);
    expect(page1.totalPages).toBe(2);
    expect(page1.groups).toHaveLength(2);
    expect(page1.summary.totalGroups).toBe(3);

    const page2 = detectDuplicates(members, { page: 2, pageSize: 2 });
    expect(page2.page).toBe(2);
    expect(page2.groups).toHaveLength(1);
    expect(page2.summary.totalGroups).toBe(3);

    const clamped = detectDuplicates(members, { page: 99, pageSize: 2 });
    expect(clamped.page).toBe(2);
    expect(clamped.groups).toHaveLength(1);
  });
});
