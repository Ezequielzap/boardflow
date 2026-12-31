import {
  AfterViewInit,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { BoardApiService } from '../../services/board-api.service';
import { BoardSocketService } from '../../services/board-socket.service';
import {
  BoardElement,
  BoardRole,
  CanvasPoint,
  SharingMode,
  ToolType,
} from '../../models/board.model';
import {
  Bounds,
  ResizeHandle,
  drawElement,
  drawMarqueeBox,
  drawSelectionBox,
  exportBoardToPng,
  getElementBounds,
  hitTestElement,
  hitTestResizeHandle,
  rectsIntersect,
  resizeElementToBounds,
  resolveCanvasBackground,
  resolveInkColor,
  translateElement,
} from '../../services/canvas-renderer';

interface InlineEditorState {
  elementId: string | null;
  type: 'text' | 'sticky' | 'rect' | 'ellipse';
  worldX: number;
  worldY: number;
  screenX: number;
  screenY: number;
  screenW?: number;
  screenH?: number;
  text: string;
  color: string;
  fillColor?: string;
}

interface HistorySnapshot {
  elements: BoardElement[];
  canvasBg: string | null;
}

@Component({
  selector: 'app-board',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './board.component.html',
  styleUrl: './board.component.css',
})
export class BoardComponent implements OnInit, AfterViewInit, OnDestroy {
  readonly api = inject(BoardApiService);
  readonly socket = inject(BoardSocketService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  @ViewChild('boardCanvas') canvasRef?: ElementRef<HTMLCanvasElement>;
  @ViewChild('inlineTextarea') inlineTextareaRef?: ElementRef<HTMLTextAreaElement>;
  @ViewChild('imageInput') imageInputRef?: ElementRef<HTMLInputElement>;

  // Board metadata & state
  readonly boardId = signal('');
  readonly inviteCodeParam = signal<string | undefined>(undefined);
  readonly title = signal('Pizarra sin título');
  readonly role = signal<BoardRole>('owner');
  readonly sharingMode = signal<SharingMode>('private');
  readonly inviteCode = signal<string | undefined>(undefined);

  readonly loading = signal(true);
  readonly accessError = signal<string | null>(null);
  readonly saveStatus = signal<'saved' | 'saving' | 'error'>('saved');

  // Guest nickname modal
  readonly needsNickname = signal(false);
  readonly guestNickname = signal('');

  // Paint-style tool state
  readonly activeTool = signal<ToolType>('pen');
  readonly activeColor = signal<string>('auto');
  readonly activeStickyColor = signal<string>('#fde047');
  readonly strokeWidth = signal<number>(5);
  readonly canvasBg = signal<string | null>(null);

  // Contextual Text Bar state (Paint-inspired)
  readonly textFontFamily = signal<string>('Calibri');
  readonly textFontSize = signal<number>(28);
  readonly textBold = signal<boolean>(false);
  readonly textItalic = signal<boolean>(false);
  readonly textUnderline = signal<boolean>(false);
  readonly textOpaque = signal<boolean>(false);

  readonly popularFonts = [
    'Arial',
    'Calibri',
    'Segoe UI',
    'Times New Roman',
    'Georgia',
    'Verdana',
    'Trebuchet MS',
    'Courier New',
    'Comic Sans MS',
    'Impact',
  ];

  readonly fontSizePresets = [12, 16, 20, 24, 28, 36, 48, 64, 96, 120, 150];

  // Navbar popovers ('color' | 'size' | 'users' | null)
  readonly openPopover = signal<'color' | 'size' | 'users' | null>(null);

  readonly elements = signal<BoardElement[]>([]);
  readonly selectedIds = signal<string[]>([]);
  readonly hoveringElement = signal(false);
  readonly hoveredHandle = signal<ResizeHandle | null>(null);

  // Clipboard (Copy / Paste)
  readonly clipboard = signal<BoardElement[]>([]);
  private pasteCount = 0;

  // Undo / Redo stacks
  private undoStack: HistorySnapshot[] = [];
  private redoStack: HistorySnapshot[] = [];
  readonly canUndo = signal(false);
  readonly canRedo = signal(false);

  // Viewport (Zoom & Pan)
  readonly zoom = signal<number>(1);
  readonly panX = signal<number>(0);
  readonly panY = signal<number>(0);

  // Invite modal
  readonly inviteModalOpen = signal(false);
  readonly linkCopied = signal(false);
  readonly updatingSharing = signal(false);

  // Inline text / sticky editor
  readonly inlineEditor = signal<InlineEditorState | null>(null);

  // Vibrant, high-saturation Paint palette (squares!)
  readonly inkColors = [
    { value: 'auto', label: 'Automático (Blanco/Negro)' },
    { value: '#000000', label: 'Negro puro' },
    { value: '#ffffff', label: 'Blanco puro' },
    { value: '#ff0000', label: 'Rojo intenso' },
    { value: '#ff6b00', label: 'Naranja fuerte' },
    { value: '#ffd500', label: 'Amarillo vivo' },
    { value: '#00c853', label: 'Verde intenso' },
    { value: '#00b8d4', label: 'Cian vibrante' },
    { value: '#0052ff', label: 'Azul eléctrico' },
    { value: '#7c00ff', label: 'Violeta fuerte' },
    { value: '#ff0099', label: 'Magenta' },
    { value: '#8b4513', label: 'Marrón' },
  ];

  readonly stickyColors = [
    '#fde047',
    '#4ade80',
    '#60a5fa',
    '#f472b6',
    '#fb923c',
  ];

  readonly strokeSizes = [
    { value: 2, label: 'Fino (2 px)' },
    { value: 6, label: 'Normal (6 px)' },
    { value: 16, label: 'Grueso (16 px)' },
    { value: 40, label: 'Ancho (40 px)' },
    { value: 90, label: 'Gigante (90 px)' },
    { value: 150, label: 'Máximo (150 px)' },
  ];

  readonly canEdit = computed(() => this.role() !== 'viewer');
  readonly hasSelection = computed(() => this.selectedIds().length > 0);
  readonly hasClipboard = computed(() => this.clipboard().length > 0);

  readonly showTextToolbar = computed(() => {
    if (!this.canEdit()) return false;
    if (this.activeTool() === 'text') return true;
    const editorType = this.inlineEditor()?.type;
    if (editorType === 'text' || editorType === 'rect' || editorType === 'ellipse') {
      return true;
    }
    const ids = this.selectedIds();
    if (ids.length > 0) {
      const selected = this.elements().filter((e) => ids.includes(e.id));
      return (
        selected.length > 0 &&
        selected.every(
          (e) =>
            e.type === 'text' ||
            ((e.type === 'rect' || e.type === 'ellipse') && Boolean(e.text?.trim())),
        )
      );
    }
    return false;
  });

  readonly inviteUrl = computed(() => {
    if (typeof window === 'undefined' || !this.inviteCode()) return '';
    return `${window.location.origin}/board/${this.boardId()}?invite=${this.inviteCode()}`;
  });

  readonly currentColorPreview = computed(() => {
    if (this.activeTool() === 'sticky') return this.activeStickyColor();
    return resolveInkColor(this.activeColor(), this.api.theme());
  });

  readonly visibleRemoteCursors = computed(() => {
    const map = this.socket.remoteCursors();
    const z = this.zoom();
    const px = this.panX();
    const py = this.panY();
    return Object.values(map).map((c) => ({
      ...c,
      screenX: c.x * z + px,
      screenY: c.y * z + py,
    }));
  });

  // Offscreen layer for real brush eraser
  private layerCanvas: HTMLCanvasElement | null = null;

  // Interaction runtime vars
  private isPointerDown = false;
  private isPanning = false;
  private spacePressed = false;
  private activeElement: BoardElement | null = null;

  // Multi-drag, marquee & resize state
  private draggingSelection = false;
  private marqueeStart: CanvasPoint | null = null;
  private marqueeBox: Bounds | null = null;
  private activeResizeHandle: ResizeHandle | null = null;
  private resizeOriginalEl: BoardElement | null = null;
  private resizeOriginalBounds: Bounds | null = null;

  private lastWorldPoint: CanvasPoint = { x: 0, y: 0 };
  private lastScreenPoint: CanvasPoint = { x: 0, y: 0 };
  private interactionChanged = false;
  private lastLiveEmit = 0;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    effect(() => {
      this.api.theme();
      this.elements();
      this.socket.remotePreviews();
      this.canvasBg();
      this.selectedIds();
      this.zoom();
      this.panX();
      this.panY();
      this.renderCanvas();
    });
  }

  async ngOnInit(): Promise<void> {
    const id = this.route.snapshot.paramMap.get('boardId') || '';
    const invite = this.route.snapshot.queryParamMap.get('invite') || undefined;
    this.boardId.set(id);
    this.inviteCodeParam.set(invite);
    this.guestNickname.set(this.api.getSavedNickname());

    await this.loadBoard();
  }

  ngAfterViewInit(): void {
    this.resizeCanvas();
  }

  ngOnDestroy(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
    }
    this.socket.disconnect();
  }

  private async loadBoard(): Promise<void> {
    this.loading.set(true);
    this.accessError.set(null);

    try {
      const data = await this.api.getBoard(this.boardId(), this.inviteCodeParam());
      this.title.set(data.title);
      this.role.set(data.role);
      this.sharingMode.set(data.sharingMode);
      this.inviteCode.set(data.inviteCode);
      this.canvasBg.set(data.canvasBg ?? null);
      this.elements.set(data.elements || []);
      if (data.role === 'viewer') {
        this.activeTool.set('hand');
      }

      if (data.role === 'owner') {
        await this.connectRealtime(this.api.getSavedNickname() || 'Creador');
      } else {
        this.needsNickname.set(true);
      }

      setTimeout(() => this.resizeCanvas(), 0);
    } catch (err: any) {
      const msg =
        err?.error?.message ||
        'No se pudo abrir esta pizarra. Verificá que el enlace sea válido o que el servidor esté activo.';
      this.accessError.set(msg);
    } finally {
      this.loading.set(false);
    }
  }

  async confirmGuestNickname(): Promise<void> {
    const clean = this.guestNickname().trim() || 'Invitado';
    this.guestNickname.set(clean);
    this.api.saveNickname(clean);
    this.needsNickname.set(false);
    await this.connectRealtime(clean);
  }

  private async connectRealtime(nickname: string): Promise<void> {
    const res = await this.socket.connectAndJoin(
      this.api.apiBaseUrl,
      {
        boardId: this.boardId(),
        ownerToken: this.api.getOwnerToken(this.boardId()),
        inviteCode: this.inviteCodeParam(),
        nickname,
      },
      {
        onElementUpsert: (incoming) => {
          this.elements.update((list) => {
            const idx = list.findIndex((e) => e.id === incoming.id);
            if (idx >= 0) {
              const copy = [...list];
              copy[idx] = incoming;
              return copy;
            }
            return [...list, incoming];
          });
        },
        onElementDelete: (elementId) => {
          this.elements.update((list) => list.filter((e) => e.id !== elementId));
          this.selectedIds.update((ids) => ids.filter((id) => id !== elementId));
        },
        onFullSync: (elements, canvasBg) => {
          this.elements.set(elements);
          if (canvasBg !== undefined) {
            this.canvasBg.set(canvasBg);
          }
        },
        onCanvasBg: (bg) => {
          this.canvasBg.set(bg);
        },
        onRoleChanged: (nextRole, nextMode) => {
          this.role.set(nextRole);
          this.sharingMode.set(nextMode);
          if (nextRole === 'viewer') {
            this.activeTool.set('hand');
            this.selectedIds.set([]);
          }
        },
        onRevoked: (message) => {
          this.socket.disconnect();
          this.accessError.set(message);
        },
      },
    );

    if (res.ok && res.board) {
      this.elements.set(res.board.elements || []);
      this.canvasBg.set(res.board.canvasBg ?? null);
    }
  }

  goHome(): void {
    this.router.navigate(['/']);
  }

  togglePopover(name: 'color' | 'size' | 'users', event: Event): void {
    event.stopPropagation();
    this.openPopover.update((cur) => (cur === name ? null : name));
  }

  closePopovers(): void {
    if (this.openPopover()) {
      this.openPopover.set(null);
    }
  }

  @HostListener('window:resize')
  resizeCanvas(): void {
    const canvas = this.canvasRef?.nativeElement;
    if (!canvas) return;
    const parent = canvas.parentElement;
    if (!parent) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = parent.getBoundingClientRect();
    canvas.width = Math.floor(rect.width * dpr);
    canvas.height = Math.floor(rect.height * dpr);

    if (!this.layerCanvas) {
      this.layerCanvas = document.createElement('canvas');
    }
    this.layerCanvas.width = canvas.width;
    this.layerCanvas.height = canvas.height;

    this.renderCanvas();
  }

  @HostListener('window:keydown', ['$event'])
  handleKeyDown(event: KeyboardEvent): void {
    const tag = (event.target as HTMLElement)?.tagName;
    const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

    if (event.code === 'Space' && !isTyping) {
      this.spacePressed = true;
      event.preventDefault();
      return;
    }

    if (isTyping) {
      if (event.key === 'Escape' && this.inlineEditor()) {
        this.commitInlineEditor();
      }
      return;
    }

    if (event.key === 'Escape') {
      this.closePopovers();
      this.selectedIds.set([]);
      return;
    }

    const ctrl = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();

    if (ctrl && key === 'z') {
      event.preventDefault();
      if (event.shiftKey) {
        this.redo();
      } else {
        this.undo();
      }
      return;
    }

    if (ctrl && key === 'y') {
      event.preventDefault();
      this.redo();
      return;
    }

    if (ctrl && key === 'c' && this.hasSelection()) {
      event.preventDefault();
      this.copySelection();
      return;
    }

    if (ctrl && key === 'v' && this.hasClipboard() && this.canEdit()) {
      event.preventDefault();
      this.pasteClipboard();
      return;
    }

    if (
      (event.key === 'Delete' || event.key === 'Backspace') &&
      this.hasSelection() &&
      this.canEdit()
    ) {
      event.preventDefault();
      this.deleteSelected();
      return;
    }

    if (!this.canEdit() || ctrl) return;
    const shortcuts: Record<string, ToolType> = {
      v: 'select',
      h: 'hand',
      p: 'pen',
      e: 'eraser',
      b: 'bucket',
      l: 'line',
      a: 'arrow',
      r: 'rect',
      o: 'ellipse',
      t: 'text',
      s: 'sticky',
    };
    if (shortcuts[key]) {
      this.selectTool(shortcuts[key]);
    }
  }

  @HostListener('window:keyup', ['$event'])
  handleKeyUp(event: KeyboardEvent): void {
    if (event.code === 'Space') {
      this.spacePressed = false;
    }
  }

  selectTool(tool: ToolType): void {
    if (!this.canEdit() && tool !== 'hand') return;
    this.closePopovers();
    if (this.inlineEditor()) {
      this.commitInlineEditor();
    }
    this.activeTool.set(tool);
    if (tool !== 'select') {
      this.selectedIds.set([]);
    }
  }

  pickColor(color: string): void {
    if (this.activeTool() === 'sticky') {
      this.activeStickyColor.set(color);
    } else {
      this.activeColor.set(color);
      // Also update color of selected text/shapes if any
      const ids = this.selectedIds();
      if (ids.length > 0 && this.activeTool() === 'select') {
        this.pushHistorySnapshot();
        this.elements.update((list) =>
          list.map((el) => {
            if (!ids.includes(el.id)) return el;
            const updated = { ...el, color };
            this.socket.emitUpsert(updated);
            return updated;
          }),
        );
        this.scheduleSave();
      }
    }
    this.openPopover.set(null);
  }

  updateStrokeWidth(value: number, recordHistory = true): void {
    const clamped = Math.min(150, Math.max(1, Number(value) || 4));
    this.strokeWidth.set(clamped);

    const ids = this.selectedIds();
    if (ids.length === 0 || !this.canEdit()) return;

    const strokeTypes = new Set(['stroke', 'line', 'arrow', 'rect', 'ellipse']);
    const hasResizableStroke = this.elements().some(
      (e) => ids.includes(e.id) && strokeTypes.has(e.type),
    );
    if (!hasResizableStroke) return;

    if (recordHistory) {
      this.pushHistorySnapshot();
    }
    this.elements.update((list) =>
      list.map((el) => {
        if (!ids.includes(el.id) || !strokeTypes.has(el.type)) return el;
        const updated = { ...el, strokeWidth: clamped };
        this.socket.emitUpsert(updated);
        return updated;
      }),
    );
    this.scheduleSave();
  }

  onStrokeSliderStart(): void {
    if (this.selectedIds().length > 0 && this.canEdit()) {
      this.pushHistorySnapshot();
    }
  }

  // Contextual Text Bar updates (apply to new text AND selected text / shapes with text!)
  updateTextOption(
    patch: Partial<{
      fontFamily: string;
      fontSize: number;
      fontBold: boolean;
      fontItalic: boolean;
      fontUnderline: boolean;
      textOpaque: boolean;
    }>,
  ): void {
    if (patch.fontFamily !== undefined) this.textFontFamily.set(patch.fontFamily);
    if (patch.fontSize !== undefined) {
      const clamped = Math.min(150, Math.max(8, Number(patch.fontSize) || 24));
      this.textFontSize.set(clamped);
    }
    if (patch.fontBold !== undefined) this.textBold.set(patch.fontBold);
    if (patch.fontItalic !== undefined) this.textItalic.set(patch.fontItalic);
    if (patch.fontUnderline !== undefined) {
      this.textUnderline.set(patch.fontUnderline);
    }
    if (patch.textOpaque !== undefined) this.textOpaque.set(patch.textOpaque);

    // Apply live to currently selected text elements or shapes with text
    const ids = this.selectedIds();
    if (ids.length > 0) {
      const hasEditableText = this.elements().some(
        (e) =>
          ids.includes(e.id) &&
          (e.type === 'text' ||
            ((e.type === 'rect' || e.type === 'ellipse') && Boolean(e.text?.trim()))),
      );
      if (hasEditableText) {
        this.pushHistorySnapshot();
        this.elements.update((list) =>
          list.map((el) => {
            if (!ids.includes(el.id)) return el;
            if (
              el.type !== 'text' &&
              !((el.type === 'rect' || el.type === 'ellipse') && Boolean(el.text?.trim()))
            ) {
              return el;
            }
            const updated: BoardElement = {
              ...el,
              fontFamily: this.textFontFamily(),
              fontSize: this.textFontSize(),
              fontBold: this.textBold(),
              fontItalic: this.textItalic(),
              fontUnderline: this.textUnderline(),
              ...(el.type === 'text' ? { textOpaque: this.textOpaque() } : {}),
            };
            this.socket.emitUpsert(updated);
            return updated;
          }),
        );
        this.scheduleSave();
      }
    }
  }

  private syncTextBarFromElement(el: BoardElement): void {
    if (
      el.type === 'stroke' ||
      el.type === 'line' ||
      el.type === 'arrow' ||
      el.type === 'rect' ||
      el.type === 'ellipse'
    ) {
      if (el.strokeWidth) this.strokeWidth.set(el.strokeWidth);
    }
    if (
      el.type !== 'text' &&
      !((el.type === 'rect' || el.type === 'ellipse') && el.text)
    ) {
      return;
    }
    this.textFontFamily.set(el.fontFamily || 'Calibri');
    this.textFontSize.set(el.fontSize || (el.type === 'text' ? 28 : 18));
    this.textBold.set(Boolean(el.fontBold));
    this.textItalic.set(Boolean(el.fontItalic));
    this.textUnderline.set(Boolean(el.fontUnderline));
    if (el.type === 'text') {
      this.textOpaque.set(Boolean(el.textOpaque));
    }
  }

  resetCanvasBackground(): void {
    if (!this.canEdit()) return;
    this.pushHistorySnapshot();
    this.canvasBg.set(null);
    this.socket.emitCanvasBg(null);
    this.scheduleSave();
    this.openPopover.set(null);
  }

  // COPY & PASTE (works for single or multi-selected elements, including text!)
  copySelection(): void {
    const ids = this.selectedIds();
    if (ids.length === 0) return;
    const picked = this.elements().filter((e) => ids.includes(e.id));
    if (picked.length === 0) return;
    this.clipboard.set(structuredClone(picked));
    this.pasteCount = 0;
  }

  pasteClipboard(): void {
    const items = this.clipboard();
    if (items.length === 0 || !this.canEdit()) return;

    this.pasteCount++;
    const offset = 28 * this.pasteCount;
    const cloned = items.map((item) => {
      const moved = translateElement(structuredClone(item), offset, offset);
      return { ...moved, id: this.generateElementId() };
    });

    this.pushHistorySnapshot();
    this.elements.update((list) => [...list, ...cloned]);
    this.selectedIds.set(cloned.map((c) => c.id));
    this.activeTool.set('select');
    for (const el of cloned) {
      this.socket.emitUpsert(el);
    }
    this.scheduleSave();
  }

  private screenToWorld(clientX: number, clientY: number): CanvasPoint {
    const canvas = this.canvasRef?.nativeElement;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left - this.panX()) / this.zoom(),
      y: (clientY - rect.top - this.panY()) / this.zoom(),
    };
  }

  private worldToScreen(worldX: number, worldY: number): CanvasPoint {
    return {
      x: worldX * this.zoom() + this.panX(),
      y: worldY * this.zoom() + this.panY(),
    };
  }

  onPointerDown(event: PointerEvent): void {
    if (event.button !== 0 && event.button !== 1) return;
    this.closePopovers();

    const canvas = this.canvasRef?.nativeElement;
    if (!canvas) return;

    if (this.inlineEditor()) {
      this.commitInlineEditor();
      return;
    }

    canvas.setPointerCapture(event.pointerId);
    this.isPointerDown = true;
    this.lastScreenPoint = { x: event.clientX, y: event.clientY };

    const world = this.screenToWorld(event.clientX, event.clientY);
    this.lastWorldPoint = world;

    if (
      this.activeTool() === 'hand' ||
      event.button === 1 ||
      this.spacePressed ||
      !this.canEdit()
    ) {
      this.isPanning = true;
      return;
    }

    const tool = this.activeTool();

    // SELECT, RESIZE, CTRL+CLICK MULTI-SELECT & MARQUEE DRAG BOX
    if (tool === 'select') {
      // 1. Check resize handles if exactly 1 element is selected
      const currentIds = this.selectedIds();
      if (currentIds.length === 1 && !event.ctrlKey && !event.metaKey) {
        const single = this.elements().find((e) => e.id === currentIds[0]);
        if (single) {
          const handle = hitTestResizeHandle(single, world.x, world.y, this.zoom());
          if (handle) {
            this.activeResizeHandle = handle;
            this.resizeOriginalEl = structuredClone(single);
            this.resizeOriginalBounds = getElementBounds(single);
            this.interactionChanged = false;
            this.pushHistorySnapshot();
            this.bringElementsToFront([single.id]);
            return;
          }
        }
      }

      // 2. Check element hit
      const hit = this.findTopElementAt(world.x, world.y);
      if (hit) {
        if (event.ctrlKey || event.metaKey) {
          // Ctrl+Click toggles membership in multi-selection
          this.selectedIds.update((ids) =>
            ids.includes(hit.id)
              ? ids.filter((id) => id !== hit.id)
              : [...ids, hit.id],
          );
          this.isPointerDown = false;
          return;
        }

        if (!currentIds.includes(hit.id)) {
          this.selectedIds.set([hit.id]);
          this.syncTextBarFromElement(hit);
        }

        this.draggingSelection = true;
        this.interactionChanged = false;
        this.pushHistorySnapshot();
        this.bringElementsToFront(this.selectedIds());
        return;
      }

      // 3. Clicked empty background -> start marquee box selection!
      if (!event.ctrlKey && !event.metaKey) {
        this.selectedIds.set([]);
      }
      this.marqueeStart = world;
      this.marqueeBox = {
        minX: world.x,
        minY: world.y,
        maxX: world.x,
        maxY: world.y,
      };
      this.renderCanvas();
      return;
    }

    // PAINT BUCKET
    if (tool === 'bucket') {
      this.applyBucketFill(world.x, world.y);
      this.isPointerDown = false;
      return;
    }

    if (tool === 'text') {
      const screen = this.worldToScreen(world.x, world.y);
      this.inlineEditor.set({
        elementId: null,
        type: 'text',
        worldX: world.x,
        worldY: world.y,
        screenX: screen.x,
        screenY: screen.y,
        text: '',
        color: this.activeColor(),
      });
      this.isPointerDown = false;
      setTimeout(() => this.inlineTextareaRef?.nativeElement.focus(), 0);
      return;
    }

    if (tool === 'sticky') {
      const stickyW = 190;
      const stickyH = 155;
      const worldX = world.x - stickyW / 2;
      const worldY = world.y - stickyH / 2;
      const screen = this.worldToScreen(worldX, worldY);
      this.inlineEditor.set({
        elementId: null,
        type: 'sticky',
        worldX,
        worldY,
        screenX: screen.x,
        screenY: screen.y,
        text: '',
        color: '#0f172a',
        fillColor: this.activeStickyColor(),
      });
      this.isPointerDown = false;
      setTimeout(() => this.inlineTextareaRef?.nativeElement.focus(), 0);
      return;
    }

    // Drawing tools: pen, real brush eraser, line, arrow, rect, ellipse
    const id = this.generateElementId();
    if (tool === 'pen') {
      this.activeElement = {
        id,
        type: 'stroke',
        color: this.activeColor(),
        strokeWidth: this.strokeWidth(),
        points: [world],
      };
    } else if (tool === 'eraser') {
      this.activeElement = {
        id,
        type: 'eraser',
        color: 'eraser',
        strokeWidth: this.strokeWidth(),
        points: [world],
      };
    } else if (tool === 'line' || tool === 'arrow') {
      this.activeElement = {
        id,
        type: tool,
        color: this.activeColor(),
        strokeWidth: this.strokeWidth(),
        x1: world.x,
        y1: world.y,
        x2: world.x,
        y2: world.y,
      };
    } else if (tool === 'rect' || tool === 'ellipse') {
      this.activeElement = {
        id,
        type: tool,
        color: this.activeColor(),
        strokeWidth: this.strokeWidth(),
        x: world.x,
        y: world.y,
        width: 0,
        height: 0,
      };
    }

    if (this.activeElement) {
      this.socket.emitPreview(this.activeElement, true);
    }
    this.renderCanvas();
  }

  onPointerMove(event: PointerEvent): void {
    const world = this.screenToWorld(event.clientX, event.clientY);

    if (this.socket.connected()) {
      this.socket.emitCursor(world.x, world.y);
    }

    if (!this.isPointerDown) {
      if (this.activeTool() === 'select' && this.canEdit()) {
        const ids = this.selectedIds();
        if (ids.length === 1) {
          const single = this.elements().find((e) => e.id === ids[0]);
          const handle = single
            ? hitTestResizeHandle(single, world.x, world.y, this.zoom())
            : null;
          this.hoveredHandle.set(handle);
          if (handle) {
            this.hoveringElement.set(false);
            return;
          }
        } else {
          this.hoveredHandle.set(null);
        }
        this.hoveringElement.set(Boolean(this.findTopElementAt(world.x, world.y)));
      } else {
        if (this.hoveringElement()) this.hoveringElement.set(false);
        if (this.hoveredHandle()) this.hoveredHandle.set(null);
      }
      return;
    }

    if (this.isPanning) {
      const dx = event.clientX - this.lastScreenPoint.x;
      const dy = event.clientY - this.lastScreenPoint.y;
      this.panX.update((v) => v + dx);
      this.panY.update((v) => v + dy);
      this.lastScreenPoint = { x: event.clientX, y: event.clientY };
      return;
    }

    // RESIZING SELECTED OBJECT
    if (
      this.activeResizeHandle &&
      this.resizeOriginalEl &&
      this.resizeOriginalBounds
    ) {
      const nextBounds = this.computeResizedBounds(
        this.resizeOriginalBounds,
        this.activeResizeHandle,
        world,
      );
      const resized = resizeElementToBounds(
        this.resizeOriginalEl,
        this.resizeOriginalBounds,
        nextBounds,
      );
      this.interactionChanged = true;
      this.elements.update((list) =>
        list.map((e) => (e.id === resized.id ? resized : e)),
      );
      if (resized.type === 'text' && resized.fontSize) {
        this.textFontSize.set(resized.fontSize);
      }
      if (performance.now() - this.lastLiveEmit > 45) {
        this.lastLiveEmit = performance.now();
        this.socket.emitUpsert(resized);
      }
      return;
    }

    // DRAGGING 1 OR MULTIPLE SELECTED OBJECTS TOGETHER
    if (this.draggingSelection) {
      const dx = world.x - this.lastWorldPoint.x;
      const dy = world.y - this.lastWorldPoint.y;
      if (Math.abs(dx) > 0.1 || Math.abs(dy) > 0.1) {
        this.interactionChanged = true;
        const ids = this.selectedIds();
        const movedBatch: BoardElement[] = [];
        this.elements.update((list) =>
          list.map((el) => {
            if (ids.includes(el.id)) {
              const moved = translateElement(el, dx, dy);
              movedBatch.push(moved);
              return moved;
            }
            return el;
          }),
        );
        if (performance.now() - this.lastLiveEmit > 50) {
          this.lastLiveEmit = performance.now();
          for (const m of movedBatch) this.socket.emitUpsert(m);
        }
      }
      this.lastWorldPoint = world;
      return;
    }

    // MARQUEE DRAG SELECTION RECTANGLE
    if (this.marqueeStart) {
      this.marqueeBox = {
        minX: Math.min(this.marqueeStart.x, world.x),
        minY: Math.min(this.marqueeStart.y, world.y),
        maxX: Math.max(this.marqueeStart.x, world.x),
        maxY: Math.max(this.marqueeStart.y, world.y),
      };
      this.renderCanvas();
      return;
    }

    if (!this.activeElement) return;

    if (
      this.activeElement.type === 'stroke' ||
      this.activeElement.type === 'eraser'
    ) {
      this.activeElement.points = [...(this.activeElement.points || []), world];
    } else if (
      this.activeElement.type === 'line' ||
      this.activeElement.type === 'arrow'
    ) {
      this.activeElement.x2 = world.x;
      this.activeElement.y2 = world.y;
    } else if (
      this.activeElement.type === 'rect' ||
      this.activeElement.type === 'ellipse'
    ) {
      this.activeElement.width = world.x - (this.activeElement.x ?? 0);
      this.activeElement.height = world.y - (this.activeElement.y ?? 0);
    }

    this.socket.emitPreview(this.activeElement);
    this.renderCanvas();
  }

  onPointerUp(event: PointerEvent): void {
    if (!this.isPointerDown) return;
    const canvas = this.canvasRef?.nativeElement;
    if (canvas?.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }

    this.isPointerDown = false;

    if (this.isPanning) {
      this.isPanning = false;
      return;
    }

    // Finish Resize
    if (this.activeResizeHandle && this.resizeOriginalEl) {
      this.activeResizeHandle = null;
      this.resizeOriginalEl = null;
      this.resizeOriginalBounds = null;
      if (this.interactionChanged) {
        this.socket.emitSync(this.elements(), this.canvasBg());
        this.scheduleSave();
      } else {
        const prev = this.undoStack.pop();
        if (prev) this.elements.set(prev.elements);
        this.syncHistoryFlags();
      }
      return;
    }

    // Finish Dragging Selection
    if (this.draggingSelection) {
      this.draggingSelection = false;
      if (this.interactionChanged) {
        this.socket.emitSync(this.elements(), this.canvasBg());
        this.scheduleSave();
      } else {
        const prev = this.undoStack.pop();
        if (prev) this.elements.set(prev.elements);
        this.syncHistoryFlags();
      }
      return;
    }

    // Finish Marquee Box Selection
    if (this.marqueeStart && this.marqueeBox) {
      const box = this.marqueeBox;
      this.marqueeStart = null;
      this.marqueeBox = null;

      if (box.maxX - box.minX > 4 || box.maxY - box.minY > 4) {
        const matched = this.elements()
          .filter(
            (el) => el.type !== 'eraser' && rectsIntersect(getElementBounds(el), box),
          )
          .map((el) => el.id);
        this.selectedIds.set(matched);
      }
      this.renderCanvas();
      return;
    }

    // Finish Drawing Element
    if (this.activeElement) {
      const finished = this.activeElement;
      this.activeElement = null;

      if (
        (finished.type === 'rect' || finished.type === 'ellipse') &&
        Math.abs(finished.width || 0) < 4 &&
        Math.abs(finished.height || 0) < 4
      ) {
        this.socket.emitPreviewEnd();
        this.renderCanvas();
        return;
      }

      this.pushHistorySnapshot();
      this.elements.update((list) => [...list, finished]);
      this.socket.emitUpsert(finished);
      this.scheduleSave();
    }
  }

  private computeResizedBounds(
    orig: Bounds,
    handle: ResizeHandle,
    cursor: CanvasPoint,
  ): Bounds {
    let minX = orig.minX;
    let minY = orig.minY;
    let maxX = orig.maxX;
    let maxY = orig.maxY;

    if (handle.includes('w')) minX = Math.min(cursor.x, orig.maxX - 12);
    if (handle.includes('e')) maxX = Math.max(cursor.x, orig.minX + 12);
    if (handle.includes('n')) minY = Math.min(cursor.y, orig.maxY - 12);
    if (handle.includes('s')) maxY = Math.max(cursor.y, orig.minY + 12);

    return { minX, minY, maxX, maxY };
  }

  private applyBucketFill(worldX: number, worldY: number): void {
    const fillColor = resolveInkColor(this.activeColor(), this.api.theme());
    const hit = this.findTopElementAt(worldX, worldY);

    if (hit && (hit.type === 'rect' || hit.type === 'ellipse' || hit.type === 'sticky')) {
      this.pushHistorySnapshot();
      const updated: BoardElement = { ...hit, fillColor };
      this.elements.update((list) =>
        list.map((el) => (el.id === hit.id ? updated : el)),
      );
      this.socket.emitUpsert(updated);
      this.scheduleSave();
      return;
    }

    this.pushHistorySnapshot();
    this.canvasBg.set(fillColor);
    this.socket.emitCanvasBg(fillColor);
    this.scheduleSave();
  }

  onDoubleClick(event: MouseEvent): void {
    if (!this.canEdit()) return;
    const world = this.screenToWorld(event.clientX, event.clientY);
    const hit = this.findTopElementAt(world.x, world.y);
    if (
      !hit ||
      (hit.type !== 'text' &&
        hit.type !== 'sticky' &&
        hit.type !== 'rect' &&
        hit.type !== 'ellipse')
    ) {
      return;
    }

    if (hit.type === 'text' || hit.type === 'rect' || hit.type === 'ellipse') {
      this.syncTextBarFromElement(hit);
    }

    const bounds = getElementBounds(hit);
    const screen = this.worldToScreen(bounds.minX, bounds.minY);
    const isShape = hit.type === 'rect' || hit.type === 'ellipse';
    this.inlineEditor.set({
      elementId: hit.id,
      type: hit.type,
      worldX: bounds.minX,
      worldY: bounds.minY,
      screenX: screen.x,
      screenY: screen.y,
      screenW: isShape ? Math.max(80, (bounds.maxX - bounds.minX) * this.zoom()) : undefined,
      screenH: isShape ? Math.max(46, (bounds.maxY - bounds.minY) * this.zoom()) : undefined,
      text: hit.text || '',
      color: hit.color,
      fillColor: hit.fillColor,
    });
    setTimeout(() => this.inlineTextareaRef?.nativeElement.focus(), 0);
  }

  onWheel(event: WheelEvent): void {
    event.preventDefault();
    const canvas = this.canvasRef?.nativeElement;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const mouseX = event.clientX - rect.left;
    const mouseY = event.clientY - rect.top;

    const factor = event.deltaY < 0 ? 1.1 : 0.9;
    const nextZoom = Math.min(3, Math.max(0.3, this.zoom() * factor));
    const ratio = nextZoom / this.zoom();

    this.panX.set(mouseX - (mouseX - this.panX()) * ratio);
    this.panY.set(mouseY - (mouseY - this.panY()) * ratio);
    this.zoom.set(nextZoom);
  }

  zoomBy(delta: number): void {
    const nextZoom = Math.min(3, Math.max(0.3, +(this.zoom() + delta).toFixed(2)));
    this.zoom.set(nextZoom);
  }

  resetZoom(): void {
    this.zoom.set(1);
    this.panX.set(0);
    this.panY.set(0);
  }

  commitInlineEditor(): void {
    const editor = this.inlineEditor();
    if (!editor) return;
    this.inlineEditor.set(null);

    const text = editor.text.trim();
    if (!text && !editor.elementId) return;

    this.pushHistorySnapshot();

    if (editor.elementId) {
      const isShape = editor.type === 'rect' || editor.type === 'ellipse';
      if (!text && !isShape) {
        this.elements.update((list) => list.filter((e) => e.id !== editor.elementId));
        this.socket.emitDelete(editor.elementId);
      } else {
        let updated: BoardElement | null = null;
        this.elements.update((list) =>
          list.map((e) => {
            if (e.id === editor.elementId) {
              updated =
                e.type === 'text' || e.type === 'rect' || e.type === 'ellipse'
                  ? {
                      ...e,
                      text,
                      fontFamily: this.textFontFamily(),
                      fontSize: this.textFontSize(),
                      fontBold: this.textBold(),
                      fontItalic: this.textItalic(),
                      fontUnderline: this.textUnderline(),
                      ...(e.type === 'text' ? { textOpaque: this.textOpaque() } : {}),
                    }
                  : { ...e, text };
              return updated;
            }
            return e;
          }),
        );
        if (updated) this.socket.emitUpsert(updated);
      }
    } else if (editor.type === 'text') {
      const el: BoardElement = {
        id: this.generateElementId(),
        type: 'text',
        color: editor.color,
        strokeWidth: 2,
        x: editor.worldX,
        y: editor.worldY,
        text,
        fontFamily: this.textFontFamily(),
        fontSize: this.textFontSize(),
        fontBold: this.textBold(),
        fontItalic: this.textItalic(),
        fontUnderline: this.textUnderline(),
        textOpaque: this.textOpaque(),
      };
      this.elements.update((list) => [...list, el]);
      this.socket.emitUpsert(el);
    } else {
      const el: BoardElement = {
        id: this.generateElementId(),
        type: 'sticky',
        color: '#0f172a',
        fillColor: editor.fillColor || '#fde047',
        strokeWidth: 1,
        x: editor.worldX,
        y: editor.worldY,
        width: 190,
        height: 155,
        text,
        fontSize: 15,
      };
      this.elements.update((list) => [...list, el]);
      this.socket.emitUpsert(el);
    }

    this.scheduleSave();
  }

  private bringElementsToFront(ids: string[]): void {
    if (ids.length === 0) return;
    this.elements.update((list) => {
      const rest = list.filter((el) => !ids.includes(el.id));
      const picked = list.filter((el) => ids.includes(el.id));
      return [...rest, ...picked];
    });
  }

  private findTopElementAt(x: number, y: number): BoardElement | null {
    const list = this.elements();
    const tol = 10 / this.zoom();
    for (let i = list.length - 1; i >= 0; i--) {
      if (hitTestElement(list[i], x, y, tol)) {
        return list[i];
      }
    }
    return null;
  }

  deleteSelected(): void {
    const ids = this.selectedIds();
    if (ids.length === 0 || !this.canEdit()) return;
    this.pushHistorySnapshot();
    this.elements.update((list) => list.filter((e) => !ids.includes(e.id)));
    this.selectedIds.set([]);
    for (const id of ids) {
      this.socket.emitDelete(id);
    }
    this.scheduleSave();
  }

  clearBoard(): void {
    if (!this.canEdit() || (this.elements().length === 0 && !this.canvasBg())) {
      return;
    }
    if (!confirm('¿Querés borrar todo el contenido de la pizarra?')) return;
    this.pushHistorySnapshot();
    this.elements.set([]);
    this.canvasBg.set(null);
    this.selectedIds.set([]);
    this.socket.emitSync([], null);
    this.scheduleSave();
  }

  private pushHistorySnapshot(): void {
    this.undoStack.push({
      elements: structuredClone(this.elements()),
      canvasBg: this.canvasBg(),
    });
    if (this.undoStack.length > 50) {
      this.undoStack.shift();
    }
    this.redoStack = [];
    this.syncHistoryFlags();
  }

  undo(): void {
    if (!this.canEdit() || this.undoStack.length === 0) return;
    this.redoStack.push({
      elements: structuredClone(this.elements()),
      canvasBg: this.canvasBg(),
    });
    const prev = this.undoStack.pop()!;
    this.elements.set(prev.elements);
    this.canvasBg.set(prev.canvasBg);
    this.selectedIds.set([]);
    this.syncHistoryFlags();
    this.socket.emitSync(prev.elements, prev.canvasBg);
    this.scheduleSave();
  }

  redo(): void {
    if (!this.canEdit() || this.redoStack.length === 0) return;
    this.undoStack.push({
      elements: structuredClone(this.elements()),
      canvasBg: this.canvasBg(),
    });
    const next = this.redoStack.pop()!;
    this.elements.set(next.elements);
    this.canvasBg.set(next.canvasBg);
    this.selectedIds.set([]);
    this.syncHistoryFlags();
    this.socket.emitSync(next.elements, next.canvasBg);
    this.scheduleSave();
  }

  private syncHistoryFlags(): void {
    this.canUndo.set(this.undoStack.length > 0);
    this.canRedo.set(this.redoStack.length > 0);
  }

  private scheduleSave(): void {
    if (!this.canEdit()) return;
    this.saveStatus.set('saving');
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(async () => {
      try {
        await this.api.saveElements(
          this.boardId(),
          this.elements(),
          this.inviteCodeParam(),
          this.canvasBg(),
        );
        this.saveStatus.set('saved');
      } catch {
        this.saveStatus.set('error');
      }
    }, 450);
  }

  async saveTitle(): Promise<void> {
    if (this.role() !== 'owner') return;
    const clean = this.title().trim() || 'Pizarra sin título';
    this.title.set(clean);
    try {
      await this.api.updateSharing(this.boardId(), { title: clean });
    } catch {}
  }

  exportPng(): void {
    exportBoardToPng(
      this.elements(),
      this.api.theme(),
      this.title(),
      this.canvasBg(),
    );
  }

  // Sharing / Invite modal controls
  openInviteModal(): void {
    this.closePopovers();
    this.linkCopied.set(false);
    this.inviteModalOpen.set(true);
    if (this.role() === 'owner' && this.sharingMode() === 'private') {
      void this.changeSharingMode('edit');
    }
  }

  closeInviteModal(): void {
    this.inviteModalOpen.set(false);
  }

  onToggleCanView(checked: boolean): void {
    if (!checked) {
      void this.changeSharingMode('private');
    } else if (this.sharingMode() === 'private') {
      void this.changeSharingMode('view');
    }
  }

  onToggleCanDraw(checked: boolean): void {
    if (checked) {
      void this.changeSharingMode('edit');
    } else if (this.sharingMode() === 'edit') {
      void this.changeSharingMode('view');
    }
  }

  triggerImageUpload(): void {
    if (!this.canEdit()) return;
    this.closePopovers();
    this.imageInputRef?.nativeElement.click();
  }

  onImageFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || !file.type.startsWith('image/')) return;

    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = reader.result as string;
      const img = new Image();
      img.onload = () => {
        // Compress/cap large images cleanly for fast DB & Socket.IO sync
        const maxDim = 1200;
        let tw = img.naturalWidth;
        let th = img.naturalHeight;
        if (tw > maxDim || th > maxDim) {
          const ratio = Math.min(maxDim / tw, maxDim / th);
          tw = Math.round(tw * ratio);
          th = Math.round(th * ratio);
        }

        const off = document.createElement('canvas');
        off.width = tw;
        off.height = th;
        const octx = off.getContext('2d');
        if (!octx) return;
        octx.drawImage(img, 0, 0, tw, th);

        const isPng = file.type === 'image/png';
        const compressed = isPng
          ? off.toDataURL('image/png')
          : off.toDataURL('image/jpeg', 0.86);

        // Display at comfortable initial size centered on screen
        const displayMax = 380;
        let dw = tw;
        let dh = th;
        if (dw > displayMax || dh > displayMax) {
          const r = Math.min(displayMax / dw, displayMax / dh);
          dw = Math.round(dw * r);
          dh = Math.round(dh * r);
        }

        const canvas = this.canvasRef?.nativeElement;
        const rect = canvas?.getBoundingClientRect();
        const centerScreenX = rect ? rect.width / 2 : 500;
        const centerScreenY = rect ? rect.height / 2 : 300;
        const centerWorld = {
          x: (centerScreenX - this.panX()) / this.zoom(),
          y: (centerScreenY - this.panY()) / this.zoom(),
        };

        const el: BoardElement = {
          id: this.generateElementId(),
          type: 'image',
          color: 'auto',
          strokeWidth: 1,
          x: centerWorld.x - dw / 2,
          y: centerWorld.y - dh / 2,
          width: dw,
          height: dh,
          imageData: compressed,
        };

        this.pushHistorySnapshot();
        this.elements.update((list) => [...list, el]);
        this.selectedIds.set([el.id]);
        this.activeTool.set('select');
        this.socket.emitUpsert(el);
        this.scheduleSave();
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  }

  async changeSharingMode(mode: SharingMode): Promise<void> {
    if (this.role() !== 'owner' || this.updatingSharing()) return;
    this.updatingSharing.set(true);
    try {
      const updated = await this.api.updateSharing(this.boardId(), {
        sharingMode: mode,
      });
      this.sharingMode.set(updated.sharingMode);
      this.inviteCode.set(updated.inviteCode);
    } finally {
      this.updatingSharing.set(false);
    }
  }

  async regenerateInviteLink(): Promise<void> {
    if (this.role() !== 'owner' || this.updatingSharing()) return;
    this.updatingSharing.set(true);
    try {
      const updated = await this.api.updateSharing(this.boardId(), {
        regenerateInvite: true,
      });
      this.inviteCode.set(updated.inviteCode);
      this.linkCopied.set(false);
    } finally {
      this.updatingSharing.set(false);
    }
  }

  async copyInviteLink(): Promise<void> {
    const url = this.inviteUrl();
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      this.linkCopied.set(true);
      setTimeout(() => this.linkCopied.set(false), 2200);
    } catch {}
  }

  private renderCanvas(): void {
    const canvas = this.canvasRef?.nativeElement;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!this.layerCanvas) {
      this.layerCanvas = document.createElement('canvas');
    }
    if (
      this.layerCanvas.width !== canvas.width ||
      this.layerCanvas.height !== canvas.height
    ) {
      this.layerCanvas.width = canvas.width;
      this.layerCanvas.height = canvas.height;
    }

    const lctx = this.layerCanvas.getContext('2d');
    if (!lctx) return;

    const dpr = window.devicePixelRatio || 1;
    const theme = this.api.theme();

    lctx.save();
    lctx.setTransform(1, 0, 0, 1, 0, 0);
    lctx.clearRect(0, 0, this.layerCanvas.width, this.layerCanvas.height);
    lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    lctx.translate(this.panX(), this.panY());
    lctx.scale(this.zoom(), this.zoom());

    const list = this.elements();
    const redraw = () => this.renderCanvas();
    for (const el of list) {
      drawElement(lctx, el, theme, redraw);
    }
    for (const preview of Object.values(this.socket.remotePreviews())) {
      drawElement(lctx, preview, theme, redraw);
    }
    if (this.activeElement) {
      drawElement(lctx, this.activeElement, theme, redraw);
    }
    lctx.restore();

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = resolveCanvasBackground(this.canvasBg(), theme);
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(this.layerCanvas, 0, 0);

    // Draw selection frames (with 8 resize handles when 1 object selected) + marquee box
    const ids = this.selectedIds();
    if (ids.length > 0 || this.marqueeBox) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.translate(this.panX(), this.panY());
      ctx.scale(this.zoom(), this.zoom());

      const showHandles = ids.length === 1;
      for (const el of list) {
        if (ids.includes(el.id)) {
          drawSelectionBox(ctx, el, this.zoom(), showHandles);
        }
      }

      if (this.marqueeBox) {
        drawMarqueeBox(ctx, this.marqueeBox, this.zoom());
      }
    }

    ctx.restore();
  }

  private generateElementId(): string {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  canvasCursor(): string {
    if (this.isPanning) return 'grabbing';
    if (this.spacePressed || this.activeTool() === 'hand' || !this.canEdit()) {
      return 'grab';
    }
    if (this.activeTool() === 'select') {
      const handle = this.activeResizeHandle || this.hoveredHandle();
      if (handle === 'nw' || handle === 'se') return 'nwse-resize';
      if (handle === 'ne' || handle === 'sw') return 'nesw-resize';
      if (handle === 'n' || handle === 's') return 'ns-resize';
      if (handle === 'e' || handle === 'w') return 'ew-resize';
      if (this.draggingSelection) return 'grabbing';
      return this.hoveringElement() ? 'move' : 'default';
    }
    if (this.activeTool() === 'text') return 'text';
    if (this.activeTool() === 'bucket') return 'cell';
    return 'crosshair';
  }
}
