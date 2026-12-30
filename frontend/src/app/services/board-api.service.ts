import { Injectable, inject, signal } from '@angular/core';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import {
  BoardElement,
  CreateBoardResponse,
  PublicBoardResponse,
  RecentBoardEntry,
  SharingMode,
  ThemeMode,
} from '../models/board.model';

const OWNER_TOKENS_KEY = 'boardflow_owner_tokens';
const RECENT_BOARDS_KEY = 'boardflow_recent_boards';
const THEME_KEY = 'boardflow_theme';
const NICKNAME_KEY = 'boardflow_nickname';

@Injectable({ providedIn: 'root' })
export class BoardApiService {
  private readonly http = inject(HttpClient);
  readonly apiBaseUrl = this.resolveApiBaseUrl();
  readonly theme = signal<ThemeMode>(this.loadTheme());

  constructor() {
    this.applyTheme(this.theme());
  }

  private resolveApiBaseUrl(): string {
    if (typeof window !== 'undefined') {
      const host = window.location.hostname;
      if (host === 'localhost' || host === '127.0.0.1') {
        return 'http://localhost:3000';
      }
    }
    return 'https://boardflow-5f62.onrender.com';
  }

  private loadTheme(): ThemeMode {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {}
    return 'dark';
  }

  toggleTheme(): void {
    const next: ThemeMode = this.theme() === 'dark' ? 'light' : 'dark';
    this.theme.set(next);
    this.applyTheme(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {}
  }

  private applyTheme(mode: ThemeMode): void {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', mode);
    }
  }

  getOwnerToken(boardId: string): string | undefined {
    try {
      const map = JSON.parse(localStorage.getItem(OWNER_TOKENS_KEY) || '{}');
      return map[boardId];
    } catch {
      return undefined;
    }
  }

  saveOwnerToken(boardId: string, token: string): void {
    try {
      const map = JSON.parse(localStorage.getItem(OWNER_TOKENS_KEY) || '{}');
      map[boardId] = token;
      localStorage.setItem(OWNER_TOKENS_KEY, JSON.stringify(map));
    } catch {}
  }

  getRecentBoards(): RecentBoardEntry[] {
    try {
      const list = JSON.parse(localStorage.getItem(RECENT_BOARDS_KEY) || '[]');
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  upsertRecentBoard(boardId: string, title: string): void {
    try {
      const current = this.getRecentBoards().filter((b) => b.boardId !== boardId);
      const next: RecentBoardEntry[] = [
        { boardId, title, updatedAt: new Date().toISOString() },
        ...current,
      ].slice(0, 8);
      localStorage.setItem(RECENT_BOARDS_KEY, JSON.stringify(next));
    } catch {}
  }

  removeRecentBoard(boardId: string): void {
    try {
      const next = this.getRecentBoards().filter((b) => b.boardId !== boardId);
      localStorage.setItem(RECENT_BOARDS_KEY, JSON.stringify(next));
    } catch {}
  }

  async createBoard(title?: string): Promise<CreateBoardResponse> {
    const res = await firstValueFrom(
      this.http.post<CreateBoardResponse>(`${this.apiBaseUrl}/api/boards`, {
        title: title?.trim() || undefined,
      }),
    );
    this.saveOwnerToken(res.boardId, res.ownerToken);
    this.upsertRecentBoard(res.boardId, res.title);
    return res;
  }

  async getBoard(boardId: string, inviteCode?: string): Promise<PublicBoardResponse> {
    let headers = new HttpHeaders();
    const ownerToken = this.getOwnerToken(boardId);
    if (ownerToken) {
      headers = headers.set('x-owner-token', ownerToken);
    }

    let params = new HttpParams();
    if (inviteCode) {
      params = params.set('invite', inviteCode);
    }

    const res = await firstValueFrom(
      this.http.get<PublicBoardResponse>(`${this.apiBaseUrl}/api/boards/${boardId}`, {
        headers,
        params,
      }),
    );
    if (res.role === 'owner') {
      this.upsertRecentBoard(res.boardId, res.title);
    }
    return res;
  }

  async updateSharing(
    boardId: string,
    payload: {
      sharingMode?: SharingMode;
      title?: string;
      regenerateInvite?: boolean;
    },
  ): Promise<PublicBoardResponse> {
    const ownerToken = this.getOwnerToken(boardId) || '';
    const headers = new HttpHeaders().set('x-owner-token', ownerToken);
    const res = await firstValueFrom(
      this.http.patch<PublicBoardResponse>(
        `${this.apiBaseUrl}/api/boards/${boardId}/sharing`,
        payload,
        { headers },
      ),
    );
    this.upsertRecentBoard(res.boardId, res.title);
    return res;
  }

  getSavedNickname(): string {
    try {
      return localStorage.getItem(NICKNAME_KEY) || '';
    } catch {
      return '';
    }
  }

  saveNickname(name: string): void {
    try {
      localStorage.setItem(NICKNAME_KEY, name.trim());
    } catch {}
  }

  async saveElements(
    boardId: string,
    elements: BoardElement[],
    inviteCode?: string,
    canvasBg?: string | null,
  ): Promise<void> {
    let headers = new HttpHeaders();
    const ownerToken = this.getOwnerToken(boardId);
    if (ownerToken) {
      headers = headers.set('x-owner-token', ownerToken);
    }
    let params = new HttpParams();
    if (inviteCode) {
      params = params.set('invite', inviteCode);
    }

    await firstValueFrom(
      this.http.put(
        `${this.apiBaseUrl}/api/boards/${boardId}/elements`,
        { elements, canvasBg },
        { headers, params },
      ),
    );
  }
}
