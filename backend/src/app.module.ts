import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { BoardsModule } from './boards/boards.module';

const mongoUri = process.env.MONGODB_URI?.trim();
const useMongo = Boolean(mongoUri);

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ...(useMongo ? [MongooseModule.forRoot(mongoUri!)] : []),
    BoardsModule.register(useMongo),
  ],
})
export class AppModule {}
