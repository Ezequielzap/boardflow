export type SharingMode = 'private' | 'view' | 'edit';
export type BoardRole = 'owner' | 'editor' | 'viewer';
export type ThemeMode = 'dark' | 'light';

export type ToolType =
  | 'select'
  | 'hand'
  | 'pen'
  | 'eraser'
  | 'bucket'
  | 'line'
  | 'arrow'
  | 'rect'
  | 'ellipse'
  | 'text'
  | 'sticky';

export type ElementType =
  | 'stroke'
  | 'eraser'
  | 'line'
  | 'arrow'
  | 'rect'
  | 'ellipse'
  | 'text'
  | 'sticky'
  | 'image';

export interface CanvasPoint {
  x: number;
  y: number;
}

export interface BoardElement {
  id: string;
  type: ElementType;
  color: string;
  fillColor?: string;
  strokeWidth: number;
  points?: CanvasPoint[];
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  text?: string;
  fontSize?: number;
  fontFamily?: string;
  fontBold?: boolean;
  fontItalic?: boolean;
  fontUnderline?: boolean;
  textOpaque?: boolean;
  textBgColor?: string;
  imageData?: string;
  updatedBy?: string;
}

export interface PublicBoardResponse {
  boardId: string;
  title: string;
  sharingMode: SharingMode;
  role: BoardRole;
  inviteCode?: string;
  canvasBg?: string | null;
  elements: BoardElement[];
  updatedAt: string;
}

export interface CreateBoardResponse extends PublicBoardResponse {
  ownerToken: string;
}

export interface RecentBoardEntry {
  boardId: string;
  title: string;
  updatedAt: string;
}

export interface PresenceUser {
  socketId: string;
  nickname: string;
  color: string;
  role: BoardRole;
}

export interface RemoteCursor {
  socketId: string;
  nickname: string;
  color: string;
  x: number;
  y: number;
}
