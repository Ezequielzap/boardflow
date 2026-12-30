import { Injectable, signal } from '@angular/core';
import { io, Socket } from 'socket.io-client';
import {
  BoardElement,
  BoardRole,
  PresenceUser,
  PublicBoardResponse,
  RemoteCursor,
  SharingMode,
} from '../models/board.model';

export interface BoardSocketCallbacks {
  onElementUpsert?: (element: BoardElement) => void;
  onElementDelete?: (elementId: string) => void;
  onFullSync?: (elements: BoardElement[], canvasBg?: string | null) => void;
  onCanvasBg?: (canvasBg: string | null) => void;
  onRoleChanged?: (role: BoardRole, sharingMode: SharingMode) => void;
  onRevoked?: (message: string) => void;
}

@Injectable({ providedIn: 'root' })
export class BoardSocketService {
  private socket: Socket | null = null;
  private lastCursorEmit = 0;
  private lastPreviewEmit = 0;

  readonly connected = signal(false);
  readonly participants = signal<PresenceUser[]>([]);
  readonly remoteCursors = signal<Record<string, RemoteCursor>>({});
  readonly remotePreviews = signal<Record<string, BoardElement>>({});

  connectAndJoin(
    apiBaseUrl: string,
    params: {
      boardId: string;
      ownerToken?: string;
      inviteCode?: string;
      nickname?: string;
    },
    callbacks: BoardSocketCallbacks,
  ): Promise<{ ok: boolean; board?: PublicBoardResponse; message?: string }> {
    this.disconnect();

    return new Promise((resolve) => {
      const socket = io(apiBaseUrl, {
        transports: ['websocket', 'polling'],
        withCredentials: true,
      });
      this.socket = socket;

      socket.on('connect', () => {
        this.connected.set(true);
        socket.emit('board:join', params, (response: any) => {
          resolve(response || { ok: false, message: 'No se pudo conectar a la sala.' });
        });
      });

      socket.on('disconnect', () => {
        this.connected.set(false);
      });

      socket.on('connect_error', () => {
        this.connected.set(false);
        resolve({
          ok: false,
          message: 'No se pudo conectar en tiempo real con el servidor.',
        });
      });

      socket.on('board:presence', (users: PresenceUser[]) => {
        const list = users || [];
        this.participants.set(list);
        const activeIds = new Set(list.map((u) => u.socketId));
        this.remoteCursors.update((map) => {
          const next: Record<string, RemoteCursor> = {};
          for (const [id, cursor] of Object.entries(map)) {
            if (activeIds.has(id)) next[id] = cursor;
          }
          return next;
        });
        this.remotePreviews.update((map) => {
          const next: Record<string, BoardElement> = {};
          for (const [id, el] of Object.entries(map)) {
            if (activeIds.has(id)) next[id] = el;
          }
          return next;
        });
      });

      socket.on('board:cursor', (cursor: RemoteCursor) => {
        this.remoteCursors.update((map) => ({
          ...map,
          [cursor.socketId]: cursor,
        }));
      });

      socket.on('board:cursor:leave', ({ socketId }: { socketId: string }) => {
        this.remoteCursors.update((map) => {
          const next = { ...map };
          delete next[socketId];
          return next;
        });
        this.remotePreviews.update((map) => {
          if (!map[socketId]) return map;
          const next = { ...map };
          delete next[socketId];
          return next;
        });
      });

      socket.on(
        'board:element:preview',
        ({ element, socketId }: { element: BoardElement; socketId: string }) => {
          this.remotePreviews.update((map) => ({
            ...map,
            [socketId]: element,
          }));
        },
      );

      socket.on(
        'board:element:preview-end',
        ({ socketId }: { socketId: string }) => {
          this.remotePreviews.update((map) => {
            if (!map[socketId]) return map;
            const next = { ...map };
            delete next[socketId];
            return next;
          });
        },
      );

      socket.on(
        'board:element:upsert',
        ({ element, socketId }: { element: BoardElement; socketId?: string }) => {
          if (socketId) {
            this.remotePreviews.update((map) => {
              if (!map[socketId]) return map;
              const next = { ...map };
              delete next[socketId];
              return next;
            });
          }
          callbacks.onElementUpsert?.(element);
        },
      );

      socket.on('board:element:delete', ({ elementId }: { elementId: string }) => {
        callbacks.onElementDelete?.(elementId);
      });

      socket.on(
        'board:sync',
        ({
          elements,
          canvasBg,
        }: {
          elements: BoardElement[];
          canvasBg?: string | null;
        }) => {
          callbacks.onFullSync?.(elements, canvasBg);
        },
      );

      socket.on('board:bg', ({ canvasBg }: { canvasBg: string | null }) => {
        callbacks.onCanvasBg?.(canvasBg);
      });

      socket.on(
        'board:role-changed',
        ({ role, sharingMode }: { role: BoardRole; sharingMode: SharingMode }) => {
          callbacks.onRoleChanged?.(role, sharingMode);
        },
      );

      socket.on('board:revoked', ({ message }: { message: string }) => {
        callbacks.onRevoked?.(message);
      });
    });
  }

  emitCursor(x: number, y: number): void {
    if (!this.socket?.connected) return;
    const now = performance.now();
    if (now - this.lastCursorEmit < 35) return;
    this.lastCursorEmit = now;
    this.socket.emit('board:cursor', { x, y });
  }

  emitPreview(element: BoardElement, force = false): void {
    if (!this.socket?.connected) return;
    const now = performance.now();
    if (!force && now - this.lastPreviewEmit < 32) return;
    this.lastPreviewEmit = now;
    this.socket.emit('board:element:preview', { element });
  }

  emitPreviewEnd(): void {
    if (!this.socket?.connected) return;
    this.socket.emit('board:element:preview-end');
  }

  emitUpsert(element: BoardElement): void {
    this.socket?.emit('board:element:upsert', { element });
  }

  emitDelete(elementId: string): void {
    this.socket?.emit('board:element:delete', { elementId });
  }

  emitSync(elements: BoardElement[], canvasBg?: string | null): void {
    this.socket?.emit('board:sync', { elements, canvasBg });
  }

  emitCanvasBg(canvasBg: string | null): void {
    this.socket?.emit('board:bg', { canvasBg });
  }

  disconnect(): void {
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
    this.connected.set(false);
    this.participants.set([]);
    this.remoteCursors.set({});
    this.remotePreviews.set({});
  }
}
