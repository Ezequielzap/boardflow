import { Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { BoardApiService } from '../../services/board-api.service';
import { RecentBoardEntry } from '../../models/board.model';

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './home.component.html',
  styleUrl: './home.component.css',
})
export class HomeComponent {
  readonly api = inject(BoardApiService);
  private readonly router = inject(Router);

  readonly boardTitle = signal('');
  readonly creating = signal(false);
  readonly error = signal<string | null>(null);
  readonly recentBoards = signal<RecentBoardEntry[]>(this.api.getRecentBoards());

  async createNewBoard(): Promise<void> {
    if (this.creating()) return;
    this.creating.set(true);
    this.error.set(null);

    try {
      const created = await this.api.createBoard(this.boardTitle());
      await this.router.navigate(['/board', created.boardId]);
    } catch {
      this.error.set(
        'No se pudo conectar con el servidor backend (http://localhost:3000). Verificá que esté iniciado.',
      );
    } finally {
      this.creating.set(false);
    }
  }

  openBoard(boardId: string): void {
    this.router.navigate(['/board', boardId]);
  }

  removeRecent(boardId: string, event: Event): void {
    event.stopPropagation();
    this.api.removeRecentBoard(boardId);
    this.recentBoards.set(this.api.getRecentBoards());
  }
}
