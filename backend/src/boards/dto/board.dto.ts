import {
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { BoardElement, SharingMode } from '../board.types';

export class CreateBoardDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  title?: string;
}

export class UpdateSharingDto {
  @IsOptional()
  @IsIn(['private', 'view', 'edit'])
  sharingMode?: SharingMode;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  title?: string;

  @IsOptional()
  @IsBoolean()
  regenerateInvite?: boolean;
}

export class SaveElementsDto {
  @IsArray()
  elements: BoardElement[];

  @IsOptional()
  canvasBg?: string | null;
}
