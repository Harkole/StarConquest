import type {
  MatchPresetId,
  MatchSetupConfig,
  MatchSetupInput,
} from '../config/index.ts';
import type { CommandResult } from '../sim/gameSimulation.ts';
import type { GameCommand, PlayerSlotId } from './commands.ts';
import {
  isCommandResult,
  isFiniteNumber,
  isGameCommand,
  isLobbyPeerSlotInfo,
  isMatchPresetId,
  isMatchPresetOrSetupInput,
  isMatchSetupConfig,
  isNonEmptyString,
  isPlayerSlotId,
  isRecord,
  isStateSnapshot,
  type LobbyPeerSlotInfo,
  type StateSnapshot,
} from './snapshots.ts';

export type ServerRoomErrorCode =
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'MATCH_ALREADY_STARTED'
  | 'UNAUTHORIZED'
  | 'RATE_LIMITED'
  | 'INVALID_MESSAGE';

export const SERVER_ROOM_ERROR_CODES: readonly ServerRoomErrorCode[] = [
  'ROOM_NOT_FOUND',
  'ROOM_FULL',
  'MATCH_ALREADY_STARTED',
  'UNAUTHORIZED',
  'RATE_LIMITED',
  'INVALID_MESSAGE',
];

export type ClientToServerMessage =
  | {
      readonly kind: 'create_room';
      readonly presetOrSetup?: MatchPresetId | MatchSetupInput;
      readonly roomCode?: string;
    }
  | {
      readonly kind: 'join_room';
      readonly roomCode: string;
      readonly requestedSlotId?: PlayerSlotId;
    }
  | {
      readonly kind: 'reconnect_room';
      readonly roomCode: string;
      readonly sessionToken: string;
    }
  | {
      readonly kind: 'host_set_lobby_setup';
      readonly hostToken: string;
      readonly presetOrSetup: MatchPresetId | MatchSetupInput;
    }
  | {
      readonly kind: 'host_assign_slot';
      readonly hostToken: string;
      readonly peerId: string;
      readonly slotId: PlayerSlotId;
    }
  | {
      readonly kind: 'host_unassign_slot';
      readonly hostToken: string;
      readonly slotId: PlayerSlotId;
    }
  | {
      readonly kind: 'host_launch_match';
      readonly hostToken: string;
    }
  | {
      readonly kind: 'leave_room';
    }
  | {
      readonly kind: 'player_command';
      readonly commandId: string;
      readonly command: GameCommand;
    }
  | {
      readonly kind: 'ping';
      readonly clientTimeMs: number;
    };

export type ServerToClientMessage =
  | {
      readonly kind: 'room_created';
      readonly roomCode: string;
      readonly peerId: string;
      readonly hostToken: string;
      readonly sessionToken: string;
      readonly assignedSlotId: PlayerSlotId;
    }
  | {
      readonly kind: 'room_joined';
      readonly roomCode: string;
      readonly peerId: string;
      readonly sessionToken: string;
      readonly assignedSlotId: PlayerSlotId | null;
    }
  | {
      readonly kind: 'room_reconnected';
      readonly roomCode: string;
      readonly peerId: string;
      readonly assignedSlotId: PlayerSlotId;
      readonly isHost: boolean;
      readonly matchSetup?: MatchSetupConfig;
      readonly snapshot?: StateSnapshot;
    }
  | {
      readonly kind: 'lobby_sync';
      readonly roomCode: string;
      readonly presetId: MatchPresetId;
      readonly hostPeerId: string;
      readonly slots: readonly LobbyPeerSlotInfo[];
    }
  | {
      readonly kind: 'match_start';
      readonly assignedSlotId: PlayerSlotId;
      readonly matchSetup: MatchSetupConfig;
      readonly initialSnapshot: StateSnapshot;
    }
  | {
      readonly kind: 'state_snapshot';
      readonly snapshot: StateSnapshot;
    }
  | {
      readonly kind: 'command_ack';
      readonly commandId: string;
      readonly result: CommandResult;
    }
  | {
      readonly kind: 'pong';
      readonly clientTimeMs: number;
      readonly serverTimeMs: number;
    }
  | {
      readonly kind: 'room_error';
      readonly code: ServerRoomErrorCode;
      readonly message: string;
    };

function isServerRoomErrorCode(value: unknown): value is ServerRoomErrorCode {
  return (
    typeof value === 'string' &&
    (SERVER_ROOM_ERROR_CODES as readonly string[]).includes(value)
  );
}

export function parseClientToServerMessage(
  raw: unknown,
): ClientToServerMessage | null {
  if (!isRecord(raw)) {
    return null;
  }

  switch (raw.kind) {
    case 'create_room': {
      if (
        raw.presetOrSetup !== undefined &&
        !isMatchPresetOrSetupInput(raw.presetOrSetup)
      ) {
        return null;
      }
      if (raw.roomCode !== undefined && !isNonEmptyString(raw.roomCode)) {
        return null;
      }
      return {
        kind: 'create_room',
        ...(raw.presetOrSetup !== undefined
          ? { presetOrSetup: raw.presetOrSetup }
          : {}),
        ...(raw.roomCode !== undefined ? { roomCode: raw.roomCode } : {}),
      };
    }

    case 'join_room': {
      if (
        !isNonEmptyString(raw.roomCode) ||
        (raw.requestedSlotId !== undefined && !isPlayerSlotId(raw.requestedSlotId))
      ) {
        return null;
      }
      return {
        kind: 'join_room',
        roomCode: raw.roomCode,
        ...(raw.requestedSlotId !== undefined
          ? { requestedSlotId: raw.requestedSlotId }
          : {}),
      };
    }

    case 'reconnect_room': {
      if (!isNonEmptyString(raw.roomCode) || !isNonEmptyString(raw.sessionToken)) {
        return null;
      }
      return {
        kind: 'reconnect_room',
        roomCode: raw.roomCode,
        sessionToken: raw.sessionToken,
      };
    }

    case 'host_set_lobby_setup': {
      if (
        !isNonEmptyString(raw.hostToken) ||
        !isMatchPresetOrSetupInput(raw.presetOrSetup)
      ) {
        return null;
      }
      return {
        kind: 'host_set_lobby_setup',
        hostToken: raw.hostToken,
        presetOrSetup: raw.presetOrSetup,
      };
    }

    case 'host_assign_slot': {
      if (
        !isNonEmptyString(raw.hostToken) ||
        !isNonEmptyString(raw.peerId) ||
        !isPlayerSlotId(raw.slotId)
      ) {
        return null;
      }
      return {
        kind: 'host_assign_slot',
        hostToken: raw.hostToken,
        peerId: raw.peerId,
        slotId: raw.slotId,
      };
    }

    case 'host_unassign_slot': {
      if (!isNonEmptyString(raw.hostToken) || !isPlayerSlotId(raw.slotId)) {
        return null;
      }
      return {
        kind: 'host_unassign_slot',
        hostToken: raw.hostToken,
        slotId: raw.slotId,
      };
    }

    case 'host_launch_match': {
      if (!isNonEmptyString(raw.hostToken)) {
        return null;
      }
      return {
        kind: 'host_launch_match',
        hostToken: raw.hostToken,
      };
    }

    case 'leave_room':
      return { kind: 'leave_room' };

    case 'player_command': {
      if (!isNonEmptyString(raw.commandId) || !isGameCommand(raw.command)) {
        return null;
      }
      return {
        kind: 'player_command',
        commandId: raw.commandId,
        command: raw.command,
      };
    }

    case 'ping': {
      if (!isFiniteNumber(raw.clientTimeMs)) {
        return null;
      }
      return {
        kind: 'ping',
        clientTimeMs: raw.clientTimeMs,
      };
    }

    default:
      return null;
  }
}

export function parseServerToClientMessage(
  raw: unknown,
): ServerToClientMessage | null {
  if (!isRecord(raw)) {
    return null;
  }

  switch (raw.kind) {
    case 'room_created': {
      if (
        !isNonEmptyString(raw.roomCode) ||
        !isNonEmptyString(raw.peerId) ||
        !isNonEmptyString(raw.hostToken) ||
        !isNonEmptyString(raw.sessionToken) ||
        !isPlayerSlotId(raw.assignedSlotId)
      ) {
        return null;
      }
      return {
        kind: 'room_created',
        roomCode: raw.roomCode,
        peerId: raw.peerId,
        hostToken: raw.hostToken,
        sessionToken: raw.sessionToken,
        assignedSlotId: raw.assignedSlotId,
      };
    }

    case 'room_joined': {
      if (
        !isNonEmptyString(raw.roomCode) ||
        !isNonEmptyString(raw.peerId) ||
        !isNonEmptyString(raw.sessionToken) ||
        (raw.assignedSlotId !== null && !isPlayerSlotId(raw.assignedSlotId))
      ) {
        return null;
      }
      return {
        kind: 'room_joined',
        roomCode: raw.roomCode,
        peerId: raw.peerId,
        sessionToken: raw.sessionToken,
        assignedSlotId: raw.assignedSlotId,
      };
    }

    case 'room_reconnected': {
      if (
        !isNonEmptyString(raw.roomCode) ||
        !isNonEmptyString(raw.peerId) ||
        !isPlayerSlotId(raw.assignedSlotId) ||
        typeof raw.isHost !== 'boolean' ||
        (raw.matchSetup !== undefined && !isMatchSetupConfig(raw.matchSetup)) ||
        (raw.snapshot !== undefined && !isStateSnapshot(raw.snapshot))
      ) {
        return null;
      }
      return {
        kind: 'room_reconnected',
        roomCode: raw.roomCode,
        peerId: raw.peerId,
        assignedSlotId: raw.assignedSlotId,
        isHost: raw.isHost,
        ...(raw.matchSetup !== undefined ? { matchSetup: raw.matchSetup } : {}),
        ...(raw.snapshot !== undefined ? { snapshot: raw.snapshot } : {}),
      };
    }

    case 'lobby_sync': {
      if (
        !isNonEmptyString(raw.roomCode) ||
        !isMatchPresetId(raw.presetId) ||
        !isNonEmptyString(raw.hostPeerId) ||
        !Array.isArray(raw.slots) ||
        !raw.slots.every(isLobbyPeerSlotInfo)
      ) {
        return null;
      }
      return {
        kind: 'lobby_sync',
        roomCode: raw.roomCode,
        presetId: raw.presetId,
        hostPeerId: raw.hostPeerId,
        slots: raw.slots,
      };
    }

    case 'match_start': {
      if (
        !isPlayerSlotId(raw.assignedSlotId) ||
        !isMatchSetupConfig(raw.matchSetup) ||
        !isStateSnapshot(raw.initialSnapshot)
      ) {
        return null;
      }
      return {
        kind: 'match_start',
        assignedSlotId: raw.assignedSlotId,
        matchSetup: raw.matchSetup,
        initialSnapshot: raw.initialSnapshot,
      };
    }

    case 'state_snapshot': {
      if (!isStateSnapshot(raw.snapshot)) {
        return null;
      }
      return {
        kind: 'state_snapshot',
        snapshot: raw.snapshot,
      };
    }

    case 'command_ack': {
      if (!isNonEmptyString(raw.commandId) || !isCommandResult(raw.result)) {
        return null;
      }
      return {
        kind: 'command_ack',
        commandId: raw.commandId,
        result: raw.result,
      };
    }

    case 'pong': {
      if (!isFiniteNumber(raw.clientTimeMs) || !isFiniteNumber(raw.serverTimeMs)) {
        return null;
      }
      return {
        kind: 'pong',
        clientTimeMs: raw.clientTimeMs,
        serverTimeMs: raw.serverTimeMs,
      };
    }

    case 'room_error': {
      if (!isServerRoomErrorCode(raw.code) || typeof raw.message !== 'string') {
        return null;
      }
      return {
        kind: 'room_error',
        code: raw.code,
        message: raw.message,
      };
    }

    default:
      return null;
  }
}
