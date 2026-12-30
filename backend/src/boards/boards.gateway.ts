import {
  ConnectedSocket,
  MessageBody,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { BoardsService } from './boards.service';
import { BoardElement, BoardRole, SharingMode } from './board.types';

interface RoomParticipant {
  socketId: string;
  boardId: string;
  nickname: string;
  color: string;
  role: BoardRole;
  inviteCode?: string;
}

const CURSOR_PALETTE = [
  '#2563eb',
  '#14b8a6',
  '#f59e0b',
  '#ec4899',
  '#8b5cf6',
  '#10b981',
  '#f97316',
  '#06b6d4',
];

@WebSocketGateway({
  maxHttpBufferSize: 1e7,
  cors: {
    origin: true,
    credentials: true,
  },
})
export class BoardsGateway implements OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private readonly participants = new Map<string, RoomParticipant>();

  constructor(private readonly boardsService: BoardsService) {}

  private roomName(boardId: string): string {
    return `board:${boardId}`;
  }

  private getRoomUsers(boardId: string) {
    return Array.from(this.participants.values())
      .filter((p) => p.boardId === boardId)
      .map(({ socketId, nickname, color, role }) => ({
        socketId,
        nickname,
        color,
        role,
      }));
  }

  private broadcastPresence(boardId: string): void {
    this.server
      .to(this.roomName(boardId))
      .emit('board:presence', this.getRoomUsers(boardId));
  }

  handleDisconnect(client: Socket): void {
    const participant = this.participants.get(client.id);
    if (!participant) return;
    this.participants.delete(client.id);
    this.server
      .to(this.roomName(participant.boardId))
      .emit('board:cursor:leave', { socketId: client.id });
    this.broadcastPresence(participant.boardId);
  }

  @SubscribeMessage('board:join')
  async handleJoin(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    payload: {
      boardId: string;
      ownerToken?: string;
      inviteCode?: string;
      nickname?: string;
    },
  ) {
    try {
      const { board, role } = await this.boardsService.resolveAccess(
        payload.boardId,
        payload.ownerToken,
        payload.inviteCode,
      );

      const previous = this.participants.get(client.id);
      if (previous) {
        client.leave(this.roomName(previous.boardId));
        this.participants.delete(client.id);
        this.broadcastPresence(previous.boardId);
      }

      const color =
        CURSOR_PALETTE[
          this.getRoomUsers(board.boardId).length % CURSOR_PALETTE.length
        ];
      const nickname =
        payload.nickname?.trim().slice(0, 24) ||
        (role === 'owner' ? 'Creador' : 'Invitado');

      const participant: RoomParticipant = {
        socketId: client.id,
        boardId: board.boardId,
        nickname,
        color,
        role,
        inviteCode: payload.inviteCode,
      };

      this.participants.set(client.id, participant);
      await client.join(this.roomName(board.boardId));
      this.broadcastPresence(board.boardId);

      return {
        ok: true,
        role,
        color,
        board: this.boardsService.toPublicResponse(board, role),
      };
    } catch (error: any) {
      return {
        ok: false,
        message: error?.message || 'No tenés permiso para ingresar a esta pizarra.',
      };
    }
  }

  @SubscribeMessage('board:cursor')
  handleCursor(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { x: number; y: number },
  ): void {
    const participant = this.participants.get(client.id);
    if (!participant) return;

    client.to(this.roomName(participant.boardId)).emit('board:cursor', {
      socketId: client.id,
      nickname: participant.nickname,
      color: participant.color,
      x: payload.x,
      y: payload.y,
    });
  }

  @SubscribeMessage('board:element:preview')
  handleElementPreview(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { element: BoardElement },
  ): void {
    const participant = this.participants.get(client.id);
    if (!participant || participant.role === 'viewer') return;

    client.to(this.roomName(participant.boardId)).emit('board:element:preview', {
      element: payload.element,
      socketId: client.id,
    });
  }

  @SubscribeMessage('board:element:preview-end')
  handleElementPreviewEnd(@ConnectedSocket() client: Socket): void {
    const participant = this.participants.get(client.id);
    if (!participant) return;

    client
      .to(this.roomName(participant.boardId))
      .emit('board:element:preview-end', { socketId: client.id });
  }

  @SubscribeMessage('board:element:upsert')
  async handleElementUpsert(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { element: BoardElement },
  ) {
    const participant = this.participants.get(client.id);
    if (!participant || participant.role === 'viewer') return;

    await this.boardsService.upsertElement(participant.boardId, payload.element);
    client.to(this.roomName(participant.boardId)).emit('board:element:upsert', {
      element: payload.element,
      socketId: client.id,
    });
  }

  @SubscribeMessage('board:element:delete')
  async handleElementDelete(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { elementId: string },
  ) {
    const participant = this.participants.get(client.id);
    if (!participant || participant.role === 'viewer') return;

    await this.boardsService.deleteElement(participant.boardId, payload.elementId);
    client.to(this.roomName(participant.boardId)).emit('board:element:delete', {
      elementId: payload.elementId,
      socketId: client.id,
    });
  }

  @SubscribeMessage('board:sync')
  async handleFullSync(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { elements: BoardElement[]; canvasBg?: string | null },
  ) {
    const participant = this.participants.get(client.id);
    if (!participant || participant.role === 'viewer') return;

    await this.boardsService.replaceElements(
      participant.boardId,
      payload.elements,
      payload.canvasBg,
    );
    client.to(this.roomName(participant.boardId)).emit('board:sync', {
      elements: payload.elements,
      canvasBg: payload.canvasBg,
      socketId: client.id,
    });
  }

  @SubscribeMessage('board:bg')
  async handleCanvasBg(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { canvasBg: string | null },
  ) {
    const participant = this.participants.get(client.id);
    if (!participant || participant.role === 'viewer') return;

    await this.boardsService.setCanvasBg(participant.boardId, payload.canvasBg);
    client.to(this.roomName(participant.boardId)).emit('board:bg', {
      canvasBg: payload.canvasBg,
      socketId: client.id,
    });
  }

  notifySharingChanged(
    boardId: string,
    sharingMode: SharingMode,
    inviteCode: string,
  ): void {
    const room = this.roomName(boardId);
    for (const [socketId, participant] of this.participants.entries()) {
      if (participant.boardId !== boardId || participant.role === 'owner') {
        continue;
      }

      const socket = this.server.sockets.sockets.get(socketId);
      const revoked =
        sharingMode === 'private' || participant.inviteCode !== inviteCode;

      if (revoked) {
        socket?.emit('board:revoked', {
          message: 'El creador desactivó o revocó el acceso a esta pizarra.',
        });
        socket?.leave(room);
        this.participants.delete(socketId);
        this.server.to(room).emit('board:cursor:leave', { socketId });
      } else {
        const nextRole: BoardRole = sharingMode === 'edit' ? 'editor' : 'viewer';
        participant.role = nextRole;
        socket?.emit('board:role-changed', { role: nextRole, sharingMode });
      }
    }

    this.broadcastPresence(boardId);
  }
}
