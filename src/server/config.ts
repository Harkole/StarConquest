export interface ServerConfig {
  readonly port: number;
  readonly host: string;
  readonly allowedOrigins: readonly string[];
  readonly maxRooms: number;
  readonly snapshotHz: number;
  readonly simTickHz: number;
  readonly maxPayloadBytes: number;
  readonly maxCommandsPerSec: number;
  readonly idleLobbyTtlMs: number;
  readonly finishedMatchTtlMs: number;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) {
    return fallback;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseOrigins(raw: string | undefined): readonly string[] {
  if (!raw) {
    return [];
  }
  return raw
    .split(',')
    .map((entry) => entry.trim().replace(/\/+$/, ''))
    .filter((entry) => entry.length > 0);
}

export function createServerConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): ServerConfig {
  return {
    port: parsePositiveInt(env.PORT, 8080),
    host: env.HOST?.trim() || '0.0.0.0',
    allowedOrigins: parseOrigins(env.ALLOWED_ORIGINS),
    maxRooms: parsePositiveInt(env.MAX_ROOMS, 50),
    snapshotHz: parsePositiveInt(env.SNAPSHOT_HZ, 20),
    simTickHz: parsePositiveInt(env.SIM_TICK_HZ, 20),
    maxPayloadBytes: parsePositiveInt(env.MAX_PAYLOAD_BYTES, 16_384),
    maxCommandsPerSec: parsePositiveInt(env.MAX_COMMANDS_PER_SEC, 30),
    idleLobbyTtlMs: parsePositiveInt(env.IDLE_LOBBY_TTL_MS, 600_000),
    finishedMatchTtlMs: parsePositiveInt(env.FINISHED_MATCH_TTL_MS, 300_000),
  };
}
