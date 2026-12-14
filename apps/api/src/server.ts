import { buildApp } from './app.js';
import { loadConfig } from './config.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const built = await buildApp(config);

  const shutdown = async () => {
    await built.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());

  await built.app.listen({ port: config.port, host: config.host });
  console.log(
    `NMS OLT API listening on http://${config.host}:${config.port} (db: ${built.dbCtx.driver})`
  );
}

main().catch((err) => {
  console.error('Failed to start NMS OLT API:', err);
  process.exit(1);
});
