import { HuaweiDriver } from './drivers/huawei-driver.js';
import { MockOltDriver } from './drivers/mock-driver.js';
import { ZteDriver } from './drivers/zte-driver.js';
import type { OltDriver, OltDriverConfig } from './types.js';

export * from './types.js';
export * from './command-trace.js';
export * from './parsers/zte-parser.js';
export * from './parsers/huawei-parser.js';
export * from './telnet/telnet-client.js';
export * from './snmp/snmp-client.js';
export * from './drivers/zte-driver.js';
export * from './drivers/huawei-driver.js';
export * from './drivers/mock-driver.js';

export function createOltDriver(config: OltDriverConfig): OltDriver {
  if (config.syncMode === 'mock') {
    return new MockOltDriver(config);
  }
  if (config.brand === 'zte') {
    return new ZteDriver(config);
  }
  return new HuaweiDriver(config);
}
