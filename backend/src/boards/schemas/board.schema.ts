import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes } from 'mongoose';
import { BoardElement, SharingMode } from '../board.types';

export type BoardDocument = HydratedDocument<Board>;

@Schema({ timestamps: true, collection: 'boards' })
export class Board {
  @Prop({ required: true, unique: true, index: true })
  boardId: string;

  @Prop({ required: true, default: 'Pizarra sin título' })
  title: string;

  @Prop({ required: true })
  ownerToken: string;

  @Prop({ required: true, enum: ['private', 'view', 'edit'], default: 'private' })
  sharingMode: SharingMode;

  @Prop({ required: true })
  inviteCode: string;

  @Prop({ type: String, default: null })
  canvasBg?: string | null;

  @Prop({ type: [SchemaTypes.Mixed], default: [] })
  elements: BoardElement[];

  createdAt?: Date;
  updatedAt?: Date;
}

export const BoardSchema = SchemaFactory.createForClass(Board);
