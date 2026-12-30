import { TelnetAuthError, type DriverUnconfiguredOnu, type OltDriver } from '@nms-olt/olt-drivers';
import type { UnconfiguredOnuResponse } from '@nms-olt/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp, type BuiltApp } from '../app.js';
import { onus } from '../db/schema.js';
import { OltPriorityQueue } from '../services/olt-queue.js';
import { UnconfiguredService } from '../services/unconfigured-service.js';

let built: BuiltApp;
afterEach(() => built.close());

async function setup() {
  built = await buildApp({ pgliteDataDir: 'memory://', disableScheduler: true });
  const addOlt = (name: string, syncMode: 'hybrid' | 'snmp_only' | 'mock') =>
    built.oltRepo.create({
      name, brand: 'zte', modelProfile: 'zte_c3xx', host: '10.0.0.1', syncMode, snmpPort: 161,
      snmpVersion: '2c', telnetPort: 23, telnetUsername: 'u', telnetPassword: 'p',
      pollIntervalSec: 300, enableBgWanIp: true, enabled: true
    });
  const fetch = vi.fn<() => Promise<DriverUnconfiguredOnu[]>>();
  const service = new UnconfiguredService(
    built.dbCtx.db, built.oltRepo, new OltPriorityQueue(), built.syncService,
    () => ({ fetchUnconfiguredOnus: fetch }) as unknown as OltDriver
  );
  return { addOlt, fetch, service };
}
const modem = (serialNumber: string, port = 1): DriverUnconfiguredOnu => ({
  frame: 1, slot: 2, port, serialNumber, model: null
});

describe('UnconfiguredService', () => {
  it('lists detected modems per OLT, keeps first-seen time, and drops provisioned ones', async () => {
    const { addOlt, fetch, service } = await setup();
    const a = await addOlt('OLT-A', 'hybrid');
    fetch.mockResolvedValueOnce([modem('ZTEG00000001'), modem('ZTEG00000002')]);
    await service.scanOlt(a.id);
    const first = await service.list();
    expect(first.items.map((i) => [i.oltName, i.ponKey, i.serialNumber])).toEqual([
      ['OLT-A', '1/2/1', 'ZTEG00000001'],
      ['OLT-A', '1/2/1', 'ZTEG00000002']
    ]);

    fetch.mockResolvedValueOnce([modem('ZTEG00000002', 7)]);
    await service.scanOlt(a.id);
    const second = (await service.list()).items;
    expect(second).toHaveLength(1);
    expect(second[0]).toMatchObject({ ponKey: '1/2/7', firstSeenAt: first.items[1]!.firstSeenAt });

    fetch.mockResolvedValueOnce([]);
    await service.scanOlt(a.id);
    expect((await service.list()).items).toEqual([]);
  });

  it('points out a modem already registered elsewhere, across vendor SN formats', async () => {
    const { addOlt, fetch, service } = await setup();
    const a = await addOlt('OLT-A', 'hybrid');
    const b = await addOlt('OLT-B', 'hybrid');
    await built.dbCtx.db.insert(onus).values({
      oltId: b.id, onuKey: '0/1/0:5', frame: 0, slot: 1, port: 0, onuNumber: 5,
      name: 'BUDI', serialNumber: 'HWTC-E3454AB3', status: 'LOS'
    });
    fetch.mockResolvedValue([modem('HWTCE3454AB3')]);
    await service.scanOlt(a.id);
    expect((await service.list()).items[0]?.registeredAt).toEqual([
      { oltId: b.id, oltName: 'OLT-B', onuKey: '0/1/0:5', name: 'BUDI', status: 'LOS' }
    ]);
  });

  it('keeps the last list and shows the error when a scan fails', async () => {
    const { addOlt, fetch, service } = await setup();
    const a = await addOlt('OLT-A', 'hybrid');
    await addOlt('OLT-SNMP', 'snmp_only');
    fetch.mockResolvedValueOnce([modem('ZTEG00000001')]);
    await service.scanOlt(a.id);
    fetch.mockRejectedValueOnce(new Error('timeout'));
    await service.scanNow();
    const res = await service.list();
    expect(res.items).toHaveLength(1);
    expect(res.scans).toEqual([
      { oltId: a.id, oltName: 'OLT-A', supported: true, scannedAt: expect.any(String), error: 'timeout' },
      expect.objectContaining({ oltName: 'OLT-SNMP', supported: false, scannedAt: null })
    ]);
  });

  it('lets an operator scan again after a rejected login', async () => {
    const { addOlt, fetch, service } = await setup();
    const a = await addOlt('OLT-A', 'hybrid');
    fetch.mockRejectedValueOnce(new TelnetAuthError('ditolak')).mockResolvedValueOnce([]);
    await service.scanNow(a.id);
    expect((await service.list()).scans[0]?.error).toMatch(/ditolak/);
    await service.scanNow(a.id);
    expect((await service.list()).scans[0]?.error).toBeNull();
  });

  it('reads new modems and remote IPs on a manual sync, but not when SNMP failed', async () => {
    const { addOlt } = await setup();
    const a = await addOlt('SIM', 'mock');
    const wan = vi.spyOn(built.syncService, 'runWanIpBatch');
    const sync = () => built.app.inject({ method: 'POST', url: `/api/olts/${a.id}/sync` });
    expect((await sync()).statusCode).toBe(200);
    const list = await built.app.inject({ method: 'GET', url: '/api/unconfigured-onus' });
    expect((JSON.parse(list.body) as UnconfiguredOnuResponse).items.length).toBeGreaterThan(0);
    expect(wan).toHaveBeenCalledWith(a.id);

    wan.mockClear();
    vi.spyOn(built.syncService, 'syncOltInventory').mockResolvedValue({
      ok: false, onuCount: 0, protocolUsed: 'hybrid', durationMs: 1, message: 'timeout'
    });
    await sync();
    expect(wan).not.toHaveBeenCalled();
  });

  it('serves the list and a manual scan over HTTP', async () => {
    const { addOlt } = await setup();
    await addOlt('SIM', 'mock');
    const scan = await built.app.inject({ method: 'POST', url: '/api/unconfigured-onus/scan', payload: {} });
    expect(scan.statusCode).toBe(200);
    const body = JSON.parse(scan.body) as UnconfiguredOnuResponse;
    expect(body.items.length).toBeGreaterThan(0);
    const list = await built.app.inject({ method: 'GET', url: '/api/unconfigured-onus' });
    expect(JSON.parse(list.body)).toEqual(body);
    const bad = await built.app.inject({ method: 'POST', url: '/api/unconfigured-onus/scan', payload: { oltId: 'x' } });
    expect(bad.statusCode).toBe(400);
  });
});
