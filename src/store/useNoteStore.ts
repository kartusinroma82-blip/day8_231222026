// useNoteStore.ts — стор активной заметки (zustand): страницы, текст,
// изображения, стикеры, штрихи и фигуры, инструменты, тема, история
// отмены холста, экспорт/импорт JSON.
//
// Архитектура: pages — массив полных страниц (источник истины),
// а content/images/stickers/strokes/shapes — «зеркало» текущей страницы,
// чтобы компоненты читали плоские поля без index-навигации.
// Любая мутация идёт через syncPage/patchCurrent: сначала правим pages,
// потом синхронизируем зеркала — рассинхрон невозможен по построению
import { create } from "zustand";

// Тема приложения: светлая, тёмная, сепия
export type ThemeMode = "light" | "dark" | "sepia";
// Активный инструмент: текст, рисование, фигуры, стикеры
export type ToolMode = "text" | "draw" | "shape" | "sticker";
// Вид фигуры: прямоугольник, круг, стрелка
export type ShapeKind = "rect" | "circle" | "arrow";

// Штрих кисти: массив точек [x1, y1, x2, y2, ...] — так его ждёт Konva Line
export interface StrokeItem {
  id: string;
  points: number[];
  color: string;
  strokeWidth: number;
}

// Фигура: положение, размеры, цвет обводки и толщина
export interface ShapeItem {
  id: string;
  kind: ShapeKind;
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  strokeWidth: number;
}

// Вставленная картинка: data-URL или путь, позиция, ширина
// (высота считается по пропорциям), слой front/back
export interface ImageItem {
  id: string;
  src: string;
  x: number;
  y: number;
  width: number;
  layer?: "front" | "back";
}

// Стикер: текст, позиция, размер, цвет фона, слой front/back.
// NOTE: layer опционален — лучше сделать обязательным, чтобы
// не нужен был fallback "front" в StickersLayer и StickerToolbar
export interface StickerItem {
  id: string;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  layer?: "front" | "back";
}

// Страница заметки: HTML редактора Tiptap + четыре слоя поверх
export interface NotePage {
  id: string;
  content: string;
  images: ImageItem[];
  stickers: StickerItem[];
  strokes: StrokeItem[];
  shapes: ShapeItem[];
}

// Фабрика пустой страницы: каждый вызов даёт НОВЫЙ id и новые
// пустые массивы — страницы не делят ссылки между собой
export function createEmptyPage(initialContent = "<p></p>"): NotePage {
  return {
    id: crypto.randomUUID(),
    content: initialContent,
    images: [],
    stickers: [],
    strokes: [],
    shapes: [],
  };
}

interface NoteState {
  title: string;
  theme: ThemeMode;
  activeTool: ToolMode;
  pages: NotePage[];
  currentPageIndex: number;

  // Зеркала текущей страницы (см. syncPage)
  content: string;
  images: ImageItem[];
  stickers: StickerItem[];
  strokes: StrokeItem[];
  shapes: ShapeItem[];

  // Настройки инструментов и тема
  activeStickerColor: string;
  brushColor: string;
  brushSize: number;
  shapeKind: ShapeKind;
  // Порядок появления штрихов и фигур — единая очередь для undo:
  // без неё undo свалил бы штрихи и фигуры в независимые стопки
  historyOrder: ("stroke" | "shape")[];

  setTitle: (title: string) => void;
  setTheme: (theme: ThemeMode) => void;
  setActiveTool: (tool: ToolMode) => void;

  addPage: () => void;
  deleteCurrentPage: () => void;
  goToPage: (index: number) => void;

  setContent: (content: string) => void;
  addImage: (img: ImageItem) => void;
  updateImage: (id: string, patch: Partial<ImageItem>) => void;
  removeImage: (id: string) => void;

  setActiveStickerColor: (color: string) => void;
  addSticker: (sticker: StickerItem) => void;
  updateSticker: (id: string, patch: Partial<StickerItem>) => void;
  removeSticker: (id: string) => void;

  setBrushColor: (color: string) => void;
  setBrushSize: (size: number) => void;
  setShapeKind: (kind: ShapeKind) => void;
  addStroke: (stroke: StrokeItem) => void;
  updateLastStroke: (points: number[]) => void;
  addShape: (shape: ShapeItem) => void;
  updateLastShape: (width: number, height: number) => void;
  undoCanvas: () => void;
  clearCanvas: () => void;

  resetNote: (title?: string) => void;
  exportNoteData: () => string;
  importNoteData: (rawJson: string) => void;
}

// Первая страница нового конспекта: приветственный заголовок
const firstPage = createEmptyPage(
  "<h1>Тема лекции</h1><p>Начните печатать конспект здесь...</p>"
);

/**
 * Синхронизирует «зеркала» с выбранной страницей и зажимает индекс
 * в допустимые границы (0..len-1) — защита от выхода за массив
 * после удаления страницы
 */
function syncPage(pages: NotePage[], index: number) {
  const safeIndex = Math.max(0, Math.min(index, pages.length - 1));
  const p = pages[safeIndex];
  return {
    pages,
    currentPageIndex: safeIndex,
    content: p.content,
    images: p.images,
    stickers: p.stickers,
    strokes: p.strokes,
    shapes: p.shapes,
  };
}

/**
 * Патчит текущую страницу: копия массива pages (иммутабельность
 * для zustand) + поверхностное обновление текущего элемента.
 * Возвращает pages И сам patch — зеркала обновятся тем же set-ом
 */
function patchCurrent(s: NoteState, patch: Partial<NotePage>) {
  const nextPages = [...s.pages];
  nextPages[s.currentPageIndex] = { ...nextPages[s.currentPageIndex], ...patch };
  return { pages: nextPages, ...patch };
}

export const useNoteStore = create<NoteState>((set, get) => ({
  title: "Новый конспект",
  theme: "light",
  activeTool: "text",
  pages: [firstPage],
  currentPageIndex: 0,
  content: firstPage.content,
  images: [],
  stickers: [],
  strokes: [],
  shapes: [],

  activeStickerColor: "#fef08a",
  brushColor: "#2563eb",
  brushSize: 3,
  shapeKind: "rect",
  historyOrder: [],

  // --- Заголовок и тема ---

  setTitle: (title) => set({ title }),

  // Тема применяется сразу и к стору, и к <html data-theme>:
  // CSS-переменные светлая/тёмная/сепия переключаются в стилях.
  // Побочный эффект DOM в сторе — осознанный компромисс, чтобы
  // тема менялась из любого места одним вызовом
  setTheme: (theme) => {
    document.documentElement.setAttribute("data-theme", theme);
    set({ theme });
  },

  setActiveTool: (activeTool) => set({ activeTool }),

  // --- Страницы ---

  // Новая страница вставляется ПОСЛЕ текущей и сразу становится активной.
  // historyOrder сбрасывается: undo-стек был про прошлую страницу
  addPage: () =>
    set((s) => {
      const nextPages = [...s.pages];
      const insertAt = s.currentPageIndex + 1;
      nextPages.splice(insertAt, 0, createEmptyPage("<p></p>"));
      return { ...syncPage(nextPages, insertAt), historyOrder: [] };
    }),

  // Удаление текущей страницы. Защита «последнюю не снести» здесь,
  // в сторе — PageNavigator дополнительно скрывает кнопку.
  // Остаток syncPage(nextPages, currentPageIndex - 1): после удаления
  // активной страницы логично оказаться на предыдущей, а на первой —
  // зажаться к нулю
  deleteCurrentPage: () =>
    set((s) => {
      if (s.pages.length <= 1) return s;
      const nextPages = s.pages.filter((_, i) => i !== s.currentPageIndex);
      return {
        ...syncPage(nextPages, Math.max(0, s.currentPageIndex - 1)),
        historyOrder: [],
      };
    }),

  // Переход на страницу по индексу: вне границ — стейт не меняется
  goToPage: (index) =>
    set((s) =>
      index < 0 || index >= s.pages.length
        ? s
        : { ...syncPage(s.pages, index), historyOrder: [] }
    ),

  // --- Текст и картинки текущей страницы ---

  // Контент приходит из onUpdate редактора Tiptap (HTML-строка).
  // NOTE: вызывается на каждый ввод — patchCurrent создаёт копию
  // массива pages каждый раз; для заметок это дёшево, но знать стоит
  setContent: (content) => set((s) => patchCurrent(s, { content })),

  // { layer: "front", ...img }: layer ПОДСТАВЛЯЕТСЯ ДО spread,
  // поэтому явный layer из img (если пришёл) выигрывает —
  // а undefined-поле в img его не затирает
  addImage: (img) =>
    set((s) =>
      patchCurrent(s, { images: [...s.images, { layer: "front", ...img }] })
    ),
  updateImage: (id, patch) =>
    set((s) =>
      patchCurrent(s, {
        images: s.images.map((item) =>
          item.id === id ? { ...item, ...patch } : item
        ),
      })
    ),
  removeImage: (id) =>
    set((s) =>
      patchCurrent(s, {
        images: s.images.filter((item) => item.id !== id),
      })
    ),

  // --- Стикеры ---

  setActiveStickerColor: (activeStickerColor) => set({ activeStickerColor }),

  // Аналогично addImage: явный "front" только если sticker.layer не задан.
  // Это закрывает случай StickerToolbar без layer — стикер не получит
  // undefined даже без правки тулбара
  addSticker: (sticker) =>
    set((s) =>
      patchCurrent(s, {
        stickers: [...s.stickers, { layer: "front", ...sticker }],
      })
    ),
  updateSticker: (id, patch) =>
    set((s) =>
      patchCurrent(s, {
        stickers: s.stickers.map((item) =>
          item.id === id ? { ...item, ...patch } : item
        ),
      })
    ),
  removeSticker: (id) =>
    set((s) =>
      patchCurrent(s, {
        stickers: s.stickers.filter((item) => item.id !== id),
      })
    ),

  // --- Кисть и фигуры ---

  setBrushColor: (brushColor) => set({ brushColor }),
  setBrushSize: (brushSize) => set({ brushSize }),
  setShapeKind: (shapeKind) => set({ shapeKind }),

  // Завершённый штрих попадает в историю отмены
  addStroke: (stroke) =>
    set((s) => ({
      ...patchCurrent(s, { strokes: [...s.strokes, stroke] }),
      historyOrder: [...s.historyOrder, "stroke"],
    })),

  // Обновление ПОСЛЕДНЕГО штриха во время рисования (mousemove).
  // ВАЖНО: в historyOrder НЕ пишем — рисование это одна операция undo.
  // Защита от пустого массива: рисование стартует только после
  // addStroke, но страховка не помешает. Обновляем копию массива
  // и копию последнего элемента — ссылки не мутируем
  updateLastStroke: (points) =>
    set((s) => {
      if (s.strokes.length === 0) return s;
      const next = [...s.strokes];
      next[next.length - 1] = { ...next[next.length - 1], points };
      return patchCurrent(s, { strokes: next });
    }),

  // Завершённая фигура попадает в историю отмены
  addShape: (shape) =>
    set((s) => ({
      ...patchCurrent(s, { shapes: [...s.shapes, shape] }),
      historyOrder: [...s.historyOrder, "shape"],
    })),

  // Растягивание фигуры во время рисования: аналог updateLastStroke —
  // в историю не пишем, undo сносит фигуру целиком
  updateLastShape: (width, height) =>
    set((s) => {
      if (s.shapes.length === 0) return s;
      const next = [...s.shapes];
      next[next.length - 1] = { ...next[next.length - 1], width, height };
      return patchCurrent(s, { shapes: next });
    }),

  // Undo холста: сносит последний элемент по единой очереди
  // historyOrder. Так undo отменяет штрихи и фигуры в ТОМ ЖЕ
  // порядке, в котором они появлялись, — независимо от типа
  undoCanvas: () =>
    set((s) => {
      if (s.historyOrder.length === 0) return s;
      const last = s.historyOrder[s.historyOrder.length - 1];
      const strokes = last === "stroke" ? s.strokes.slice(0, -1) : s.strokes;
      const shapes = last === "shape" ? s.shapes.slice(0, -1) : s.shapes;
      return {
        ...patchCurrent(s, { strokes, shapes }),
        historyOrder: s.historyOrder.slice(0, -1),
      };
    }),

  // Полная очистка холста текущей страницы. История НЕ хранит
  // прежний массив — undo после clear не вернёт рисунок.
  // Осознанный трейдофф: либо это, либо полноценный undo-стек снапшотов
  clearCanvas: () =>
    set((s) => ({
      ...patchCurrent(s, { strokes: [], shapes: [] }),
      historyOrder: [],
    })),

  // Сброс заметки: одна свежая страница, текст-инструмент, чистая история.
  // Активная тема НЕ трогается — тема глобальная, а не заметки
  resetNote: (title = "Новый конспект") => {
    const fresh = createEmptyPage("<h1>Тема лекции</h1><p></p>");
    set({
      title,
      activeTool: "text",
      ...syncPage([fresh], 0),
      historyOrder: [],
    });
  },

  // Экспорт: полный снапшот с версией формата. version: 2 —
  // новое многостраничное; importNoteData умеет читать и версию 1
  // (плоский формат с content/images/... без pages) — обратная совместимость
  exportNoteData: () => {
    const s = get();
    return JSON.stringify(
      {
        version: 2,
        updatedAt: new Date().toISOString(),
        title: s.title,
        theme: s.theme,
        pages: s.pages,
      },
      null,
      2
    );
  },

  // Импорт: JSON.parse может БРОСИТЬ на кривом файле — вызывающий код
  // (диалог экспорта/импорта) обязан ловить это в try/catch и показывать
  // «файл повреждён», иначе упадёт весь поток. Валидация мягкая:
  // каждое поле проверяется на Array.isArray, мусорные поля отбрасываются,
  // недостающие заменяются пустыми — файл не сможет уронить приложение
  importNoteData: (rawJson) => {
    const data = JSON.parse(rawJson);

    // Тема из файла; неизвестное значение откатывается на light
    const nextTheme: ThemeMode = data.theme || "light";
    document.documentElement.setAttribute("data-theme", nextTheme);

    // Формат v2: массив pages. Формат v1: плоские поля — собираем
    // ОДНУ страницу из них. В v1-ветке data.content и массивы берём
    // с проверками — старый экспорт частично повреждённый всё равно
    // откроется тем, что читается
    const loadedPages: NotePage[] =
      Array.isArray(data.pages) && data.pages.length > 0
        ? data.pages
        : [
            {
              id: crypto.randomUUID(),
              content: data.content || "",
              images: Array.isArray(data.images) ? data.images : [],
              stickers: Array.isArray(data.stickers) ? data.stickers : [],
              strokes: Array.isArray(data.strokes) ? data.strokes : [],
              shapes: Array.isArray(data.shapes) ? data.shapes : [],
            },
          ];

    // Активный инструмент сбрасываем в текст: в файле мог сохраниться
    // «стикер» — а открываться заметка должна в обычном режиме
    set({
      title: data.title || "Без названия",
      theme: nextTheme,
      activeTool: "text",
      ...syncPage(loadedPages, 0),
      historyOrder: [],
    });
  },
}));
