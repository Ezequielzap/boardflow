import { DynamicModule, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Board, BoardSchema } from './schemas/board.schema';
import { BoardsController } from './boards.controller';
import { BoardsService } from './boards.service';
import { BoardsGateway } from './boards.gateway';

@Module({})
export class BoardsModule {
  static register(useMongo: boolean): DynamicModule {
    return {
      module: BoardsModule,
      imports: useMongo
        ? [MongooseModule.forFeature([{ name: Board.name, schema: BoardSchema }])]
        : [],
      controllers: [BoardsController],
      providers: [BoardsService, BoardsGateway],
      exports: [BoardsService],
    };
  }
}
