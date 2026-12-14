import { describe, expect, it } from 'vitest';
import {
  buildHuaweiOntInfoCommand,
  buildZteWanIpCommand,
  mapHuaweiLastDownCause,
  mapZteLastDownCause,
  parseHuaweiOntInfoOutput,
  parseHuaweiOntSummaryOutput,
  parseHuaweiOpticalOutput,
  parseHuaweiWanInfoOutput,
  parseZteOnuDetailOutput,
  parseZteOnuStateOutput,
  parseZteOpticalOutput,
  parseZteWanIpOutput
} from '../index.js';

const REAL_ZTE_WAN_IP_OUTPUT = `OLT-ANTAPANI-01(config)# show gpon remote-onu wan-ip gpon-onu_1/1/1:16
WAN index:             1
Mode:                  PPPoE
Authentication:        auto
Username:              32732000038@pass.net.id
Password:              32732000038
Service name:          
Status:                connected
Ping response:         enable
Traceroute response:   enable
VLAN tag mode:         tag
CVLAN:                 1083
CVLAN priority:        7
SVLAN:                 0
Current IP:            10.251.3.74
Current mask:          255.255.255.255
Current gateway:       10.251.0.1
Current primary DNS:   103.176.227.227
Current secondary DNS: 103.176.227.228
Domain name:           
Host name:             omci_ipv4_pppoe_1
MAC address:           f42d.06ae.c77a
IP host ID:            1`;

const REAL_ZTE_MULTI_WAN_OUTPUT = `
WAN index:             1
Mode:                  DHCP
Status:                disconnected
Current IP:            0.0.0.0

WAN index:             2
Mode:                  PPPoE
Username:              pelanggan02@isp.id
Password:              secret-pppoe-pass
Status:                connected
CVLAN:                 1084
Current IP:            10.251.8.22
Current mask:          255.255.255.255
Current gateway:       10.251.8.1
`;

const REAL_HUAWEI_ONT_INFO_OUTPUT = `
        display ont info 0 1 1 3
  -----------------------------------------------------------------------------
  F/S/P                   : 0/1/1
  ONT-ID                  : 3
  Control flag            : active
  Run state               : online
  Config state            : normal
  Match state             : match
  DBA type                : SR
  ONT distance(m)         : 3993
  ONT last distance(m)    : 3993
  ONT battery state       : not support
  ONT power type          : -
  Memory occupation       : 58%
  CPU occupation          : 1%
  Temperature             : 59(C)
  Authentic type          : SN-auth
  SN                      : 48575443B7998DB4 (HWTC-B7998DB4)
  Management mode         : OMCI
  Software work mode      : normal
  Isolation state         : normal
  ONT IP 0 address/mask   : 10.253.6.101/32
  Description             : Widi_haryati_110152215382
`;

describe('ZTE parsers', () => {
  it('parses real ZTE wan-ip output including PPPoE username and password', () => {
    const parsed = parseZteWanIpOutput(REAL_ZTE_WAN_IP_OUTPUT);
    expect(parsed.remoteIp).toBe('10.251.3.74');
    expect(parsed.wanInterfaces).toHaveLength(1);
    expect(parsed.wanInterfaces[0]).toMatchObject({
      wanIndex: 1,
      mode: 'PPPoE',
      username: '32732000038@pass.net.id',
      password: '32732000038',
      serviceName: null,
      status: 'connected',
      cvlan: 1083,
      currentIp: '10.251.3.74',
      currentGateway: '10.251.0.1',
      hostName: 'omci_ipv4_pppoe_1',
      macAddress: 'f42d.06ae.c77a',
      ipHostId: 1
    });
  });

  it('picks connected WAN IP over disconnected 0.0.0.0 WAN', () => {
    const parsed = parseZteWanIpOutput(REAL_ZTE_MULTI_WAN_OUTPUT);
    expect(parsed.remoteIp).toBe('10.251.8.22');
    expect(parsed.wanInterfaces).toHaveLength(2);
    expect(parsed.wanInterfaces[0]?.currentIp).toBeNull();
    expect(parsed.wanInterfaces[1]?.username).toBe('pelanggan02@isp.id');
    expect(parsed.wanInterfaces[1]?.password).toBe('secret-pppoe-pass');
  });

  it('builds safe ZTE wan-ip commands and rejects injection', () => {
    expect(buildZteWanIpCommand(null, '1/1/1:16')).toBe(
      'show gpon remote-onu wan-ip gpon-onu_1/1/1:16'
    );
    expect(
      buildZteWanIpCommand('show gpon remote onu wan-ip gpon-onu_{pon}:{onu}', '1/2/3:4')
    ).toBe('show gpon remote onu wan-ip gpon-onu_1/2/3:4');
    expect(() => buildZteWanIpCommand(null, '1/1/1:16; reboot')).toThrow();
  });

  it('parses ZTE state, detail, and optical power outputs', () => {
    const states = parseZteOnuStateOutput(`
OnuIndex   Admin State  OMCC State   Phase State  Channel
--------------------------------------------------------------
1/1/1:16   enable       enable       working      1(GPON)
1/1/1:17   enable       disable      LOS          1(GPON)
1/1/1:18   enable       disable      DyingGasp    1(GPON)
1/1/1:19   enable       disable      OffLine      1(GPON)
`);
    expect(states.map((s) => s.status)).toEqual(['ONLINE', 'LOS', 'DYING_GASP', 'OFFLINE']);

    const detail = parseZteOnuDetailOutput(`
ONU interface:         gpon-onu_1/1/1:16
Name:                  Budi Santoso
Description:           Jl. Terusan Kalijati 14A
Serial number:         ZTEGC1234567
Phase state:           working
Offline reason:        none
`);
    expect(detail.onuKey).toBe('1/1/1:16');
    expect(detail.name).toBe('Budi Santoso');
    expect(detail.serialNumber).toBe('ZTEGC1234567');
    expect(detail.status).toBe('ONLINE');

    const optical = parseZteOpticalOutput(`
gpon-onu_1/1/1:16    -18.42(dbm)
gpon-onu_1/1/1:17    N/A
`);
    expect(optical.get('1/1/1:16')).toBe(-18.42);
    expect(optical.get('1/1/1:17')).toBeNull();

    const c6xxDetail = parseZteOnuDetailOutput(`
ONU interface:         gpon_onu-1/1/10:10
Name:                  DANI SUSANTO
Description:           32732000450@pass.net.id
Serial number:         RTEGCA9E33A8
Current state:         working
Last offline reason:   DyingGasp
`);
    expect(c6xxDetail.onuKey).toBe('1/1/10:10');
    expect(c6xxDetail.status).toBe('ONLINE');
    expect(c6xxDetail.rawStatus).toBe('working');
    expect(c6xxDetail.lastDownCause).toBe('DyingGasp');

    expect(mapZteLastDownCause('1')).toBeNull();
    expect(mapZteLastDownCause('2')).toBe('LOSi');
    expect(mapZteLastDownCause('3')).toBe('LOFi');
    expect(mapZteLastDownCause('9')).toBe('DyingGasp');
  });
});

describe('Huawei parsers', () => {
  it('parses real Huawei display ont info output and strips /32 CIDR', () => {
    const parsed = parseHuaweiOntInfoOutput(REAL_HUAWEI_ONT_INFO_OUTPUT);
    expect(parsed).toMatchObject({
      onuKey: '0/1/1:3',
      frame: 0,
      slot: 1,
      port: 1,
      onuNumber: 3,
      runState: 'online',
      status: 'ONLINE',
      serialNumber: 'HWTC-B7998DB4',
      rawSnHex: '48575443B7998DB4',
      remoteIp: '10.253.6.101',
      description: 'Widi_haryati_110152215382',
      name: 'Widi_haryati_110152215382'
    });
  });

  it('handles missing IP (-), DyingGasp, LOS, and Offline in Huawei ont info', () => {
    const dying = parseHuaweiOntInfoOutput(`
  F/S/P                   : 0/1/1
  ONT-ID                  : 9
  Run state               : offline
  Last down cause         : dying-gasp
  SN                      : 48575443AABBCCDD (HWTC-AABBCCDD)
  ONT IP 0 address/mask   : -
  Description             : Pelanggan_Dying
`);
    expect(dying.status).toBe('DYING_GASP');
    expect(dying.remoteIp).toBeNull();

    const los = parseHuaweiOntInfoOutput(`
  F/S/P                   : 0/1/1
  ONT-ID                  : 10
  Run state               : offline
  Last down cause         : LOSi(Loss of signal for ONTi)
  SN                      : 4857544311223344 (HWTC-11223344)
  ONT IP 0 address/mask   : -
  Description             : Pelanggan_LOS
`);
    expect(los.status).toBe('LOS');
  });

  it('parses Huawei summary & optical-info outputs and builds safe commands', () => {
    expect(buildHuaweiOntInfoCommand(null, '0/1/1:3')).toBe('display ont info 0 1 1 3');
    expect(() => buildHuaweiOntInfoCommand(null, '0/1/1:3; display')).toThrow();

    const summary = parseHuaweiOntSummaryOutput(`
  -----------------------------------------------------------------------------
  F/S/P   ONT  Run      Last      Config   Match     Protect   Last down cause
          ID   state    up time   state    state     side
  -----------------------------------------------------------------------------
  0/1/1    3   online   normal    match    -         -
  0/1/1    4   offline  normal    match    dying-gasp
  -----------------------------------------------------------------------------
  F/S/P   ONT  SN                Type      Distance  Rx/Tx power  Description
          ID                               (m)       (dBm)
  -----------------------------------------------------------------------------
  0/1/1    3   48575443B7998DB4  HG8245H5  3993      -19.24/2.10  Widi_haryati_110152215382
  0/1/1    4   4857544399887766  HG8245H5  1200      -/-          Toko_Maju
`);
    expect(summary).toHaveLength(2);
    expect(summary[0]).toMatchObject({
      onuKey: '0/1/1:3',
      status: 'ONLINE',
      serialNumber: 'HWTC-B7998DB4',
      rxPowerDbm: -19.24,
      txPowerDbm: 2.1,
      description: 'Widi_haryati_110152215382'
    });
    expect(summary[1]).toMatchObject({
      onuKey: '0/1/1:4',
      status: 'DYING_GASP',
      rxPowerDbm: null
    });

    const opt = parseHuaweiOpticalOutput(`
  Rx optical power(dBm)                  : -21.35
  Tx optical power(dBm)                  : 2.41
  OLT Rx ONT optical power(dBm)          : -23.10
`);
    expect(opt).toEqual({
      rxPowerDbm: -21.35,
      txPowerDbm: 2.41,
      oltRxPowerDbm: -23.1
    });

    expect(mapHuaweiLastDownCause('-1')).toBeNull();
    expect(mapHuaweiLastDownCause('13')).toBe('dying-gasp');
    expect(mapHuaweiLastDownCause('2')).toBe('LOSi');

    const badOut = parseHuaweiOntInfoOutput('% Unknown command');
    expect(badOut.parsedValid).toBe(false);
    expect(badOut.remoteIp).toBeNull();

    const wanInfo = parseHuaweiWanInfoOutput(`
  Index                    : 1
  Manage VLAN              : 1083
  Connection type          : PPPoE
  User name                : 110152215382@pass.net.id
  Password                 : pass110152
  IPv4 address             : 10.253.6.101
  IPv4 mask                : 255.255.255.255
  IPv4 gateway             : 10.253.0.1
  Link status              : Connected
  MAC address              : 4857-5443-0001
`);
    expect(wanInfo).toHaveLength(1);
    expect(wanInfo[0]).toMatchObject({
      wanIndex: 1,
      mode: 'PPPoE',
      username: '110152215382@pass.net.id',
      password: 'pass110152',
      cvlan: 1083,
      currentIp: '10.253.6.101',
      status: 'connected'
    });
  });
});
