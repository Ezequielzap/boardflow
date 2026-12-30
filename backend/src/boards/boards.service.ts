import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { randomBytes } from 'crypto';
import {
  BoardElement,
  BoardRecord,
  BoardRole,
  PublicBoardResponse,
} from './board.types';
import { Board, BoardDocument } from './schemas/board.schema';
import { CreateBoardDto, UpdateSharingDto } from './dto/board.dto';

@Injectable()
export class BoardsService {
  private readonly logger = new Logger(BoardsService.name);
  private readonly memoryStore = new Map<string, BoardRecord>();

  constructor(
    @Optional()
    @InjectModel(Board.name)
    private readonly boardModel?: Model<BoardDocument>,
  ) {
    if (this.boardModel) {
      this.logger.log('Persistencia activa: MongoDB Atlas (Mongoose)');
    } else {
      this.logger.warn(
        'Persistencia en memoria local activa (definí MONGODB_URI en backend/.env para usar MongoDB Atlas)',
      );
    }
  }

  getStorageMode(): 'mongodb' | 'memory' {
    return this.boardModel ? 'mongodb' : 'memory';
  }

  private generateId(bytes: number): string {
    return randomBytes(bytes).toString('base64url');
  }

  async createBoard(dto: CreateBoardDto): Promise<
    PublicBoardResponse & { ownerToken: string }
  > {
    const now = new Date();
    const record: BoardRecord = {
      boardId: this.generateId(7),
      title: dto.title?.trim() || 'Pizarra sin título',
      ownerToken: randomBytes(18).toString('hex'),
      sharingMode: 'private',
      inviteCode: this.generateId(8),
      canvasBg: null,
      elements: [],
      createdAt: now,
      updatedAt: now,
    };

    if (this.boardModel) {
      const created = await this.boardModel.create(record);
      return {
        boardId: created.boardId,
        title: created.title,
        sharingMode: created.sharingMode,
        role: 'owner',
        inviteCode: created.inviteCode,
        ownerToken: created.ownerToken,
        canvasBg: created.canvasBg ?? null,
        elements: created.elements ?? [],
        updatedAt: created.updatedAt ?? now,
      };
    }

    this.memoryStore.set(record.boardId, record);
    return {
      boardId: record.boardId,
      title: record.title,
      sharingMode: record.sharingMode,
      role: 'owner',
      inviteCode: record.inviteCode,
      ownerToken: record.ownerToken,
      canvasBg: record.canvasBg ?? null,
      elements: record.elements,
      updatedAt: record.updatedAt,
    };
  }

  async findRawBoard(boardId: string): Promise<BoardRecord | null> {
    if (this.boardModel) {
      const doc = await this.boardModel.findOne({ boardId }).lean().exec();
      if (!doc) return null;
      return {
        boardId: doc.boardId,
        title: doc.title,
        ownerToken: doc.ownerToken,
        sharingMode: doc.sharingMode,
        inviteCode: doc.inviteCode,
        canvasBg: doc.canvasBg ?? null,
        elements: (doc.elements as BoardElement[]) ?? [],
        createdAt: doc.createdAt ?? new Date(),
        updatedAt: doc.updatedAt ?? new Date(),
      };
    }
    return this.memoryStore.get(boardId) ?? null;
  }

  async resolveAccess(
    boardId: string,
    ownerToken?: string,
    inviteCode?: string,
  ): Promise<{ board: BoardRecord; role: BoardRole }> {
    const board = await this.findRawBoard(boardId);
    if (!board) {
      throw new NotFoundException('La pizarra no existe o fue eliminada.');
    }

    if (ownerToken && ownerToken === board.ownerToken) {
      return { board, role: 'owner' };
    }

    if (board.sharingMode === 'private') {
      throw new ForbiddenException(
        'Esta pizarra es privada. El creador debe habilitar el enlace de invitación para ingresar.',
      );
    }

    if (!inviteCode || inviteCode !== board.inviteCode) {
      throw new ForbiddenException(
        'El enlace de invitación no es válido o fue revocado por el creador.',
      );
    }

    return {
      board,
      role: board.sharingMode === 'edit' ? 'editor' : 'viewer',
    };
  }

  toPublicResponse(board: BoardRecord, role: BoardRole): PublicBoardResponse {
    return {
      boardId: board.boardId,
      title: board.title,
      sharingMode: board.sharingMode,
      role,
      inviteCode: role === 'owner' ? board.inviteCode : undefined,
      canvasBg: board.canvasBg ?? null,
      elements: board.elements,
      updatedAt: board.updatedAt,
    };
  }

  async getBoard(
    boardId: string,
    ownerToken?: string,
    inviteCode?: string,
  ): Promise<PublicBoardResponse> {
    const { board, role } = await this.resolveAccess(
      boardId,
      ownerToken,
      inviteCode,
    );
    return this.toPublicResponse(board, role);
  }

  async updateSharing(
    boardId: string,
    ownerToken: string | undefined,
    dto: UpdateSharingDto,
  ): Promise<PublicBoardResponse> {
    const { board, role } = await this.resolveAccess(boardId, ownerToken);
    if (role !== 'owner') {
      throw new ForbiddenException(
        'Solo el creador puede modificar los permisos de invitación.',
      );
    }

    const updatedTitle =
      dto.title !== undefined && dto.title.trim().length > 0
        ? dto.title.trim()
        : board.title;
    const updatedMode = dto.sharingMode ?? board.sharingMode;
    const updatedInvite = dto.regenerateInvite
      ? this.generateId(8)
      : board.inviteCode;
    const now = new Date();

    if (this.boardModel) {
      const updated = await this.boardModel
        .findOneAndUpdate(
          { boardId },
          {
            $set: {
              title: updatedTitle,
              sharingMode: updatedMode,
              inviteCode: updatedInvite,
              updatedAt: now,
            },
          },
          { new: true },
        )
        .lean()
        .exec();

      if (!updated) {
        throw new NotFoundException('La pizarra no existe.');
      }

      return this.toPublicResponse(
        {
          boardId: updated.boardId,
          title: updated.title,
          ownerToken: updated.ownerToken,
          sharingMode: updated.sharingMode,
          inviteCode: updated.inviteCode,
          elements: (updated.elements as BoardElement[]) ?? [],
          createdAt: updated.createdAt ?? now,
          updatedAt: updated.updatedAt ?? now,
        },
        'owner',
      );
    }

    const nextRecord: BoardRecord = {
      ...board,
      title: updatedTitle,
      sharingMode: updatedMode,
      inviteCode: updatedInvite,
      updatedAt: now,
    };
    this.memoryStore.set(boardId, nextRecord);
    return this.toPublicResponse(nextRecord, 'owner');
  }

  async replaceElements(
    boardId: string,
    elements: BoardElement[],
    canvasBg?: string | null,
  ): Promise<void> {
    const now = new Date();
    const updateData: Record<string, any> = { elements, updatedAt: now };
    if (canvasBg !== undefined) {
      updateData.canvasBg = canvasBg;
    }

    if (this.boardModel) {
      await this.boardModel.updateOne({ boardId }, { $set: updateData }).exec();
      return;
    }

    const board = this.memoryStore.get(boardId);
    if (board) {
      board.elements = elements;
      if (canvasBg !== undefined) {
        board.canvasBg = canvasBg;
      }
      board.updatedAt = now;
    }
  }

  async setCanvasBg(boardId: string, canvasBg: string | null): Promise<void> {
    const now = new Date();
    if (this.boardModel) {
      await this.boardModel
        .updateOne({ boardId }, { $set: { canvasBg, updatedAt: now } })
        .exec();
      return;
    }
    const board = this.memoryStore.get(boardId);
    if (board) {
      board.canvasBg = canvasBg;
      board.updatedAt = now;
    }
  }

  async saveElementsWithAuth(
    boardId: string,
    ownerToken: string | undefined,
    inviteCode: string | undefined,
    elements: BoardElement[],
    canvasBg?: string | null,
  ): Promise<{ saved: number; updatedAt: Date }> {
    const { role } = await this.resolveAccess(boardId, ownerToken, inviteCode);
    if (role === 'viewer') {
      throw new ForbiddenException(
        'Tenés permiso de solo lectura en esta pizarra.',
      );
    }
    await this.replaceElements(boardId, elements, canvasBg);
    return { saved: elements.length, updatedAt: new Date() };
  }

  async upsertElement(boardId: string, element: BoardElement): Promise<void> {
    const board = await this.findRawBoard(boardId);
    if (!board) return;
    const idx = board.elements.findIndex((item) => item.id === element.id);
    const next = [...board.elements];
    if (idx >= 0) {
      next[idx] = element;
    } else {
      next.push(element);
    }
    await this.replaceElements(boardId, next);
  }

  async deleteElement(boardId: string, elementId: string): Promise<void> {
    const board = await this.findRawBoard(boardId);
    if (!board) return;
    const next = board.elements.filter((item) => item.id !== elementId);
    await this.replaceElements(boardId, next);
  }
}
