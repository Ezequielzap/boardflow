import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { BoardsService } from './boards.service';
import { BoardsGateway } from './boards.gateway';
import {
  CreateBoardDto,
  SaveElementsDto,
  UpdateSharingDto,
} from './dto/board.dto';

@Controller('api')
export class BoardsController {
  constructor(
    private readonly boardsService: BoardsService,
    private readonly boardsGateway: BoardsGateway,
  ) {}

  @Get('health')
  health() {
    return {
      status: 'ok',
      service: 'BoardFlow API',
      storage: this.boardsService.getStorageMode(),
      timestamp: new Date().toISOString(),
    };
  }

  @Post('boards')
  createBoard(@Body() dto: CreateBoardDto) {
    return this.boardsService.createBoard(dto);
  }

  @Get('boards/:boardId')
  getBoard(
    @Param('boardId') boardId: string,
    @Headers('x-owner-token') ownerToken?: string,
    @Query('invite') inviteCode?: string,
  ) {
    return this.boardsService.getBoard(boardId, ownerToken, inviteCode);
  }

  @Patch('boards/:boardId/sharing')
  async updateSharing(
    @Param('boardId') boardId: string,
    @Headers('x-owner-token') ownerToken: string | undefined,
    @Body() dto: UpdateSharingDto,
  ) {
    const updated = await this.boardsService.updateSharing(
      boardId,
      ownerToken,
      dto,
    );
    if (updated.inviteCode) {
      this.boardsGateway.notifySharingChanged(
        boardId,
        updated.sharingMode,
        updated.inviteCode,
      );
    }
    return updated;
  }

  @Put('boards/:boardId/elements')
  saveElements(
    @Param('boardId') boardId: string,
    @Headers('x-owner-token') ownerToken: string | undefined,
    @Query('invite') inviteCode: string | undefined,
    @Body() dto: SaveElementsDto,
  ) {
    return this.boardsService.saveElementsWithAuth(
      boardId,
      ownerToken,
      inviteCode,
      dto.elements,
      dto.canvasBg,
    );
  }
}
