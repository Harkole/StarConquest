import type { IncomingMessage, ServerResponse } from 'node:http';

export interface ServerHealthMetrics {
  readonly activeRooms: number;
  readonly inMatchRooms: number;
  readonly connectedPeers: number;
}

export function createHealthHandler(
  getMetrics: () => ServerHealthMetrics,
): (req: IncomingMessage, res: ServerResponse) => void {
  const startedAtMs = Date.now();

  return (req, res) => {
    const urlPath = (req.url ?? '/').split('?')[0];
    if (req.method === 'GET' && urlPath === '/healthz') {
      const metrics = getMetrics();
      const body = JSON.stringify({
        ok: true,
        uptimeSeconds: Math.floor((Date.now() - startedAtMs) / 1000),
        ...metrics,
      });
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(body);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'Not Found' }));
  };
}
