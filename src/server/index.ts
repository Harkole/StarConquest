import { createServer } from 'node:http';
import { createServerConfig } from './config.ts';
import { createHealthHandler } from './health.ts';
import { RoomManager } from './roomManager.ts';
import { attachWsTransport } from './wsTransport.ts';

const config = createServerConfig();
const roomManager = new RoomManager(config);
const healthHandler = createHealthHandler(() => roomManager.getHealthMetrics());

const httpServer = createServer(healthHandler);
const wss = attachWsTransport(httpServer, roomManager, config);

roomManager.startCleanupTimer();

httpServer.listen(config.port, config.host, () => {
  console.log(
    `[StarConquest] Headless server listening on ${config.host}:${config.port} ` +
      `(tick=${config.simTickHz}Hz, snapshot=${config.snapshotHz}Hz, maxRooms=${config.maxRooms})`,
  );
});

let shuttingDown = false;
function shutdown(signal: string): void {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  console.log(`[StarConquest] Received ${signal}, shutting down...`);
  roomManager.shutdown();
  wss.close(() => {
    httpServer.close(() => {
      process.exit(0);
    });
  });
  setTimeout(() => {
    process.exit(0);
  }, 3000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
