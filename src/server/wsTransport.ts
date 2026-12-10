import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket, type RawData } from 'ws';
import {
  parseClientToServerMessage,
  type ServerToClientMessage,
} from '../shared/protocol/serverMessages.ts';
import type { ServerConfig } from './config.ts';
import type { PeerConnection, RoomManager } from './roomManager.ts';

function isOriginAllowed(
  originHeader: string | undefined,
  allowedOrigins: readonly string[],
): boolean {
  if (allowedOrigins.length === 0) {
    return true;
  }
  if (!originHeader) {
    return false;
  }
  const normalized = originHeader.trim().replace(/\/+$/, '');
  return allowedOrigins.includes(normalized);
}

function rawDataToString(data: RawData): string {
  if (typeof data === 'string') {
    return data;
  }
  if (Buffer.isBuffer(data)) {
    return data.toString('utf8');
  }
  if (Array.isArray(data)) {
    return Buffer.concat(data).toString('utf8');
  }
  return Buffer.from(data).toString('utf8');
}

export function attachWsTransport(
  httpServer: HttpServer,
  roomManager: RoomManager,
  config: ServerConfig,
): WebSocketServer {
  const wss = new WebSocketServer({
    server: httpServer,
    maxPayload: config.maxPayloadBytes,
    verifyClient: (info, done) => {
      if (!isOriginAllowed(info.origin, config.allowedOrigins)) {
        done(false, 403, 'Origin not allowed');
        return;
      }
      done(true);
    },
  });

  wss.on('connection', (ws) => {
    const commandTimestamps: number[] = [];

    const connection: PeerConnection = {
      send: (message: ServerToClientMessage) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(message));
        }
      },
      close: (code?: number, reason?: string) => {
        if (
          ws.readyState === WebSocket.OPEN ||
          ws.readyState === WebSocket.CONNECTING
        ) {
          ws.close(code, reason);
        }
      },
    };

    ws.on('message', (data) => {
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawDataToString(data));
      } catch {
        connection.send({
          kind: 'room_error',
          code: 'INVALID_MESSAGE',
          message: 'Malformed JSON payload.',
        });
        return;
      }

      const msg = parseClientToServerMessage(parsedJson);
      if (!msg) {
        connection.send({
          kind: 'room_error',
          code: 'INVALID_MESSAGE',
          message: 'Invalid or unsupported protocol message.',
        });
        return;
      }

      if (msg.kind === 'player_command') {
        const now = Date.now();
        while (commandTimestamps.length > 0 && now - commandTimestamps[0]! > 1000) {
          commandTimestamps.shift();
        }
        if (commandTimestamps.length >= config.maxCommandsPerSec) {
          connection.send({
            kind: 'room_error',
            code: 'RATE_LIMITED',
            message: 'Command rate limit exceeded.',
          });
          return;
        }
        commandTimestamps.push(now);
      }

      roomManager.handleMessage(connection, msg);
    });

    ws.on('close', () => {
      roomManager.handleDisconnect(connection);
    });

    ws.on('error', () => {
      roomManager.handleDisconnect(connection);
    });
  });

  return wss;
}
