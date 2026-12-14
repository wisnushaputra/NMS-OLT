import type {
  DuplicateDetectionResponse,
  OltPonOverviewResponse,
  OltSummary,
  OnuHistoryResponse,
  OnuListResponse,
  OnuRecord,
  SyncLogRecord
} from '@nms-olt/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../app.js';
import { olts, onus } from '../db/schema.js';

let built: BuiltApp;

beforeAll(async () => {
  built = await buildApp({
    pgliteDataDir: 'memory://',
    disableScheduler: true
  });
});

afterAll(async () => {
  await built.close();
});

describe('NMS OLT REST API integration', () => {
  it('validates OLT creation, hides secrets in all responses, and rejects invalid host', async () => {
    const badRes = await built.app.inject({
      method: 'POST',
      url: '/api/olts',
      payload: {
        name: 'Bad OLT',
        brand: 'zte',
        modelProfile: 'zte_c6xx',
        host: '10.10.10.1; reboot'
      }
    });
    expect(badRes.statusCode).toBe(400);

    const createRes = await built.app.inject({
      method: 'POST',
      url: '/api/olts',
      payload: {
        name: 'OLT-REAL-ZTE',
        brand: 'zte',
        modelProfile: 'zte_c6xx',
        host: '10.10.10.99',
        syncMode: 'hybrid',
        snmpCommunity: 'passnetro',
        telnetUsername: 'nocuser',
        telnetPassword: 'my-telnet-password',
        telnetEnablePassword: 'my-enable-password'
      }
    });
    expect(createRes.statusCode).toBe(201);
    const createdBody = createRes.body;
    expect(createdBody).not.toContain('passnetro');
    expect(createdBody).not.toContain('my-telnet-password');
    expect(createdBody).not.toContain('my-enable-password');
    const createdJson = JSON.parse(createdBody) as { item: OltSummary };
    expect(createdJson.item.hasSnmpCommunity).toBe(true);
    expect(createdJson.item.hasTelnetPassword).toBe(true);
    expect(createdJson.item.hasTelnetEnablePassword).toBe(true);

    const listRes = await built.app.inject({ method: 'GET', url: '/api/olts' });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.body).not.toContain('passnetro');
    expect(listRes.body).not.toContain('my-telnet-password');

    // Clean up test OLT before simulator seed checks
    await built.app.inject({ method: 'DELETE', url: `/api/olts/${createdJson.item.id}` });
  });

  it('seeds mock OLTs, supports search/status/optical filters, Live Refresh, and sync logs', async () => {
    const seedRes = await built.app.inject({
      method: 'POST',
      url: '/api/olts/seed-mock'
    });
    expect(seedRes.statusCode).toBe(200);
    const seedJson = JSON.parse(seedRes.body) as { createdCount: number; syncedOnus: number };
    expect(seedJson.createdCount).toBe(3);
    expect(seedJson.syncedOnus).toBe(360);

    const allRes = await built.app.inject({
      method: 'GET',
      url: '/api/onus?page=1&pageSize=20'
    });
    expect(allRes.statusCode).toBe(200);
    const allData = JSON.parse(allRes.body) as OnuListResponse;
    expect(allData.total).toBe(360);
    expect(allData.items).toHaveLength(20);
    expect(allData.counts.total).toBe(360);
    expect(allData.counts.online).toBeGreaterThan(0);
    expect(allData.counts.los).toBeGreaterThan(0);
    expect(allData.counts.dyingGasp).toBeGreaterThan(0);
    expect(allData.counts.offline).toBeGreaterThan(0);

    const losRes = await built.app.inject({
      method: 'GET',
      url: '/api/onus?status=LOS'
    });
    const losData = JSON.parse(losRes.body) as OnuListResponse;
    expect(losData.items.length).toBeGreaterThan(0);
    expect(losData.items.every((i) => i.status === 'LOS')).toBe(true);

    const targetOnu = allData.items[0]!;
    const snSearchRes = await built.app.inject({
      method: 'GET',
      url: `/api/onus?search=${encodeURIComponent(targetOnu.serialNumber)}`
    });
    const snSearch = JSON.parse(snSearchRes.body) as OnuListResponse;
    expect(snSearch.items.some((i) => i.id === targetOnu.id)).toBe(true);

    const refreshRes = await built.app.inject({
      method: 'POST',
      url: `/api/onus/${targetOnu.id}/refresh`
    });
    expect(refreshRes.statusCode).toBe(200);
    const refreshed = JSON.parse(refreshRes.body) as { item: OnuRecord };
    expect(refreshed.item.id).toBe(targetOnu.id);

    const logsRes = await built.app.inject({ method: 'GET', url: '/api/sync-logs' });
    expect(logsRes.statusCode).toBe(200);
    const logsData = JSON.parse(logsRes.body) as { items: SyncLogRecord[] };
    expect(logsData.items.length).toBeGreaterThanOrEqual(4);

    const ponRes = await built.app.inject({ method: 'GET', url: '/api/olts/pon-status' });
    expect(ponRes.statusCode).toBe(200);
    const ponData = JSON.parse(ponRes.body) as OltPonOverviewResponse;
    expect(ponData.summary.totalOlts).toBe(3);
    expect(ponData.summary.downPons).toBeGreaterThanOrEqual(1);
    const zteC6 = ponData.olts.find((o) => o.modelProfile === 'zte_c6xx');
    const deadPon = zteC6?.pons.find((p) => p.ponKey === '1/1/4');
    expect(deadPon).toMatchObject({
      ponKey: '1/1/4',
      health: 'PON_DOWN',
      onlineCount: 0,
      losCount: 8,
      totalOnus: 8
    });

    const filteredPonRes = await built.app.inject({
      method: 'GET',
      url: '/api/olts/pon-status?ponHealth=PON_DOWN'
    });
    expect(filteredPonRes.statusCode).toBe(200);
    const filteredPon = JSON.parse(filteredPonRes.body) as OltPonOverviewResponse;
    expect(filteredPon.olts.length).toBeGreaterThanOrEqual(1);
    expect(
      filteredPon.olts.every((o) => o.pons.every((p) => p.health === 'PON_DOWN'))
    ).toBe(true);

    const hist7Res = await built.app.inject({
      method: 'GET',
      url: `/api/onus/${targetOnu.id}/history?days=7`
    });
    expect(hist7Res.statusCode).toBe(200);
    const hist7 = JSON.parse(hist7Res.body) as OnuHistoryResponse;
    expect(hist7.days).toBe(7);
    expect(hist7.opticalSamples.length).toBeGreaterThan(0);

    const hist30Res = await built.app.inject({
      method: 'GET',
      url: `/api/onus/${targetOnu.id}/history?days=30`
    });
    expect(hist30Res.statusCode).toBe(200);
    const hist30 = JSON.parse(hist30Res.body) as OnuHistoryResponse;
    expect(hist30.days).toBe(30);
    expect(hist30.opticalSamples.length).toBeGreaterThanOrEqual(hist7.opticalSamples.length);

    const badHistRes = await built.app.inject({
      method: 'GET',
      url: `/api/onus/${targetOnu.id}/history?days=99`
    });
    expect(badHistRes.statusCode).toBe(400);

    const missingHistRes = await built.app.inject({
      method: 'GET',
      url: '/api/onus/999999/history?days=7'
    });
    expect(missingHistRes.statusCode).toBe(404);
  });

  it('detects cross-OLT duplicate name, PPPoE username, and SN via GET /api/duplicates', async () => {
    const [zteOlt] = await built.dbCtx.db
      .insert(olts)
      .values({
        name: 'OLT-DUP-ZTE',
        brand: 'zte',
        host: '10.99.0.1',
        telnetPort: 23,
        telnetUsernameEnc: 'dummy-user',
        telnetPasswordEnc: 'dummy',
        modelProfile: 'auto'
      })
      .returning();

    const [huaweiOlt] = await built.dbCtx.db
      .insert(olts)
      .values({
        name: 'OLT-DUP-HUAWEI',
        brand: 'huawei',
        host: '10.99.0.2',
        telnetPort: 23,
        telnetUsernameEnc: 'dummy-user',
        telnetPasswordEnc: 'dummy',
        modelProfile: 'auto'
      })
      .returning();

    await built.dbCtx.db.insert(onus).values([
      {
        oltId: zteOlt.id,
        onuKey: '1/1/1:10',
        frame: 1,
        slot: 1,
        port: 1,
        onuNumber: 10,
        name: 'Siti Aminah',
        description: '32739990001@pass.net.id',
        serialNumber: 'ZTEGC1234567',
        rxPowerDbm: -19.2,
        remoteIp: '10.251.1.10',
        status: 'ONLINE'
      },
      {
        oltId: huaweiOlt.id,
        onuKey: '0/1/2:5',
        frame: 0,
        slot: 1,
        port: 2,
        onuNumber: 5,
        name: 'siti aminah',
        description: 'Siti Aminah',
        serialNumber: 'zteg-c1234567',
        rxPowerDbm: -20.5,
        remoteIp: '10.253.2.5',
        wanInterfacesJson: [
          {
            wanIndex: 1,
            mode: 'PPPoE',
            username: '32739990001@pass.net.id',
            password: 'secret',
            serviceName: null,
            status: 'connected',
            cvlan: 100,
            svlan: null,
            currentIp: '10.253.2.5',
            currentMask: null,
            currentGateway: null,
            hostName: null,
            macAddress: null,
            ipHostId: null
          }
        ],
        status: 'ONLINE'
      }
    ]);

    const dupRes = await built.app.inject({
      method: 'GET',
      url: '/api/duplicates'
    });
    expect(dupRes.statusCode).toBe(200);
    const dupBody = JSON.parse(dupRes.body) as DuplicateDetectionResponse;
    expect(dupBody.summary.totalGroups).toBeGreaterThanOrEqual(3);
    expect(dupBody.summary.crossOltGroups).toBeGreaterThanOrEqual(3);

    const snCrossRes = await built.app.inject({
      method: 'GET',
      url: '/api/duplicates?type=serial_number&crossOltOnly=true&search=ZTEGC1234567'
    });
    expect(snCrossRes.statusCode).toBe(200);
    const snCross = JSON.parse(snCrossRes.body) as DuplicateDetectionResponse;
    expect(snCross.groups).toHaveLength(1);
    expect(snCross.groups[0].normalizedValue).toBe('ZTEGC1234567');
    expect(snCross.groups[0].crossOlt).toBe(true);
    expect(snCross.groups[0].items.map((i) => i.oltName)).toEqual([
      'OLT-DUP-HUAWEI',
      'OLT-DUP-ZTE'
    ]);

    const pagedRes = await built.app.inject({
      method: 'GET',
      url: '/api/duplicates?page=1&pageSize=1'
    });
    expect(pagedRes.statusCode).toBe(200);
    const pagedBody = JSON.parse(pagedRes.body) as DuplicateDetectionResponse;
    expect(pagedBody.page).toBe(1);
    expect(pagedBody.pageSize).toBe(1);
    expect(pagedBody.groups).toHaveLength(1);
    expect(pagedBody.totalFilteredGroups).toBeGreaterThanOrEqual(3);
    expect(pagedBody.totalPages).toBeGreaterThanOrEqual(3);

    const healthRes = await built.app.inject({
      method: 'GET',
      url: '/api/health'
    });
    expect(healthRes.statusCode).toBe(200);
    const health = JSON.parse(healthRes.body) as {
      ok: boolean;
      syncConcurrency: number;
      totalOlts: number;
      totalOnus: number;
    };
    expect(health.ok).toBe(true);
    expect(health.syncConcurrency).toBeGreaterThanOrEqual(1);
    expect(health.totalOlts).toBeGreaterThanOrEqual(2);
    expect(health.totalOnus).toBeGreaterThanOrEqual(2);
  });
});
