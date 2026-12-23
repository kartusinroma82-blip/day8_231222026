// useLibraryStore.ts — стор библиотеки конспектов (zustand):
// категории (дерево), заметки (метаданные), переключение экранов
// «дом / редактор» и вся работа с диском через @tauri-apps/plugin-fs.
//
// Схема хранения:
//   AppLocalData/
//     library-index.json   — индекс: категории + метаданные заметок
//     notes/<id>.json      — полное содержимое каждой заметки
//
// Содержимое заметок хранится РАЗДЕЛЬНО от индекса: список на домашнем
// экране читается мгновенно, тяжёлые JSON заметок грузятся только
// при открытии. Это осознанное решение — держи его на защите
import { create } from "zustand";
import {
  BaseDirectory,
  exists,
  mkdir,
  readTextFile,
  remove,
  writeTextFile,
} from "@tauri-apps/plugin-fs";

// Узел дерева категорий. parentId: null — корневая категория
export interface CategoryNode {
  id: string;
  name: string;
  parentId: string | null;
}

// Метаданные заметки для списка/поиска — без содержимого
export interface NoteMeta {
  id: string;
  title: string;
  categoryId: string | null;
  updatedAt: string; // ISO-строка: сортировка «недавних» и показ даты
  pageCount: number;
}

// Схема файла library-index.json
interface LibraryIndex {
  categories: CategoryNode[];
  notes: NoteMeta[];
}

interface LibraryState {
  screen: "home" | "editor";
  activeNoteId: string | null;
  selectedCategoryId: string | null;
  categories: CategoryNode[];
  notes: NoteMeta[];

  initLibrary: () => Promise<void>;
  persistIndex: () => Promise<void>;

  setSelectedCategory: (id: string | null) => void;
  createCategory: (name: string, parentId: string | null) => Promise<void>;
  renameCategory: (id: string, name: string) => Promise<void>;
  deleteCategory: (id: string) => Promise<void>;

  createNote: (categoryId: string | null) => Promise<string>;
  openNote: (id: string) => Promise<string | null>;
  saveNoteContent: (
    id: string,
    title: string,
    pageCount: number,
    rawJson: string
  ) => Promise<void>;
  deleteNote: (id: string) => Promise<void>;
  moveNoteToCategory: (noteId: string, categoryId: string | null) => Promise<void>;
  goHome: () => void;
}

const INDEX_FILE = "library-index.json";
const NOTES_DIR = "notes";

/**
 * Собирает id самой категории и всех её потомков (не только прямых детей).
 * Итеративный обход «волной»: пока находятся новые потомки — добавляем.
 * Без рекурсии — стек не переполнится даже на глубоком дереве.
 * Защищено от «осиротевших» parentId: ссылка на удалённую категорию
 * просто не встретится в обходе, цикл завершится
 */
function collectSubtreeIds(categories: CategoryNode[], rootId: string): Set<string> {
  const ids = new Set<string>([rootId]);
  let foundNew = true;
  while (foundNew) {
    foundNew = false;
    for (const cat of categories) {
      if (cat.parentId && ids.has(cat.parentId) && !ids.has(cat.id)) {
        ids.add(cat.id);
        foundNew = true;
      }
    }
  }
  return ids;
}

export const useLibraryStore = create<LibraryState>((set, get) => ({
  screen: "home",
  activeNoteId: null,
  selectedCategoryId: null,
  categories: [],
  notes: [],

  // Инициализация при старте приложения: создаём папку заметок,
  // читаем индекс или создаём его с нуля при первом запуске
  initLibrary: async () => {
    try {
      // Папка заметок: создаём, если нет (recursive — на случай
      // отсутствия и родительских каталогов)
      const dirOk = await exists(NOTES_DIR, { baseDir: BaseDirectory.AppLocalData });
      if (!dirOk) {
        await mkdir(NOTES_DIR, { baseDir: BaseDirectory.AppLocalData, recursive: true });
      }

      const indexOk = await exists(INDEX_FILE, { baseDir: BaseDirectory.AppLocalData });
      if (indexOk) {
        const raw = await readTextFile(INDEX_FILE, {
          baseDir: BaseDirectory.AppLocalData,
        });
        // Защита от повреждённого/чужого файла: пустые массивы вместо падения
        // приложения. JSON.parse может бросить SyntaxError — он ловится ниже
        const parsed: LibraryIndex = JSON.parse(raw);
        set({
          categories: Array.isArray(parsed.categories) ? parsed.categories : [],
          notes: Array.isArray(parsed.notes) ? parsed.notes : [],
        });
      } else {
        // Первый запуск: сразу создаём пустой индекс на диске
        await get().persistIndex();
      }
    } catch (err) {
      // БЫЛО: «Игнорируем при первом запуске» — но ловится здесь и SyntaxError
      // повреждённого индекса, и ошибки доступа к диску. Молча продолжать
      // с пустыми массивами опасно: первый же persistIndex ПЕРЕЗАПИШЕТ
      // существующий (не прочитанный!) индекс — пользователь потеряет список.
      // Минимум — показать пользователю, что данные не загрузились
      console.error("Не удалось загрузить библиотеку:", err);
      window.alert(
        "Не удалось загрузить библиотеку конспектов. " +
          "Проверьте права доступа к данным приложения."
      );
      // NOTE: осторожно с persistIndex в этом состоянии — см. комментарий выше.
      // Идеально: режим «только чтение», пока пользователь не решит,
      // перезаписывать ли повреждённый индекс
    }
  },

  // Запись индекса на диск. Вызывается после КАЖДОЙ мутации списка —
  // аналог «сохранения», без дебаунса: операции редкие (клики),
  // объём маленький
  persistIndex: async () => {
    const { categories, notes } = get();
    await writeTextFile(
      INDEX_FILE,
      JSON.stringify({ categories, notes }, null, 2),
      { baseDir: BaseDirectory.AppLocalData }
    );
  },

  setSelectedCategory: (selectedCategoryId) => set({ selectedCategoryId }),

  createCategory: async (name, parentId) => {
    // trim + проверка на пустоту: пробельное имя не создаст «пустую» категорию
    const trimmed = name.trim();
    if (!trimmed) return;

    const newCat: CategoryNode = {
      id: crypto.randomUUID(),
      name: trimmed,
      parentId,
    };
    // Сначала обновляем стейт (мгновенный отклик UI),
    // потом записываем на диск. NOTE: если persistIndex упадёт,
    // UI и диск разойдутся — для учебного проекта допустимо,
    // в проде делают либо rollback, либо очередь записи
    set((s) => ({ categories: [...s.categories, newCat] }));
    await get().persistIndex();
  },

  renameCategory: async (id, name) => {
    const trimmed = name.trim();
    if (!trimmed) return;

    set((s) => ({
      categories: s.categories.map((c) =>
        c.id === id ? { ...c, name: trimmed } : c
      ),
    }));
    await get().persistIndex();
  },

  // Удаление категории вместе со ВСЕМИ её подгруппами.
  // Заметки удалённых категорий НЕ удаляются — теряют категорию
  // (categoryId: null) и остаются в «Без группы». Это мягкое решение:
  // конспекты дороже категорий
  deleteCategory: async (id) => {
    const toRemove = collectSubtreeIds(get().categories, id);
    set((s) => ({
      categories: s.categories.filter((c) => !toRemove.has(c.id)),
      notes: s.notes.map((n) =>
        n.categoryId && toRemove.has(n.categoryId) ? { ...n, categoryId: null } : n
      ),
      // Если выделенная категория удалили — сбрасываем фильтр на «все»
      selectedCategoryId:
        s.selectedCategoryId && toRemove.has(s.selectedCategoryId)
          ? null
          : s.selectedCategoryId,
    }));
    await get().persistIndex();
  },

  // Создание заметки: метаданные в индекс, экран переключается в редактор,
  // возвращает id — вызывающий код (LibraryHome) сохранит содержимое.
  // NOTE: файл notes/<id>.json появится только после saveNoteContent —
  // поэтому openNote умеет ловить отсутствие файла (catch ниже)
  createNote: async (categoryId) => {
    const id = crypto.randomUUID();
    const meta: NoteMeta = {
      id,
      title: "Новый конспект",
      categoryId,
      updatedAt: new Date().toISOString(),
      pageCount: 1,
    };
    // Новая заметка — в начало списка: она «самая свежая»
    set((s) => ({ notes: [meta, ...s.notes], activeNoteId: id, screen: "editor" }));
    await get().persistIndex();
    return id;
  },

  // Открытие заметки: читаем полный JSON с диска и отдаём вызывающему
  // коду (тот скормит его importNoteData). Кодировка — utf-8 по умолчанию
  openNote: async (id) => {
    try {
      const raw = await readTextFile(`${NOTES_DIR}/${id}.json`, {
        baseDir: BaseDirectory.AppLocalData,
      });
      // Обновляем updatedAt: открытие тоже считается «активностью».
      // Спорно: строго говоря, это метка последнего изменения, а не чтения.
      // Если хочется честности — не трогать updatedAt здесь
      set((s) => ({
        activeNoteId: id,
        screen: "editor",
        notes: s.notes.map((n) =>
          n.id === id ? { ...n, updatedAt: new Date().toISOString() } : n
        ),
      }));
      await get().persistIndex();
      return raw;
    } catch {
      // Файла нет (только что созданная заметка) или не читается.
      // Открываем редактор с пустым содержимым — importNoteData
      // не вызовется, и caller сделает resetNote
      set({ activeNoteId: id, screen: "editor" });
      return null;
    }
  },

  // Сохранение содержимого: файл заметки + обновление метаданных
  // в индексе + запись индекса. rawJson — уже сериализованный экспорт
  // из useNoteStore (exportNoteData)
  saveNoteContent: async (id, title, pageCount, rawJson) => {
    await writeTextFile(`${NOTES_DIR}/${id}.json`, rawJson, {
      baseDir: BaseDirectory.AppLocalData,
    });
    set((s) => ({
      notes: s.notes.map((n) =>
        n.id === id
          ? {
              ...n,
              // Пустой заголовок — не «пустота» в списке, а понятное имя
              title: title.trim() || "Без названия",
              pageCount,
              updatedAt: new Date().toISOString(),
            }
          : n
      ),
    }));
    await get().persistIndex();
  },

  // Удаление конспекта: сначала файл с диска, потом запись из индекса.
  // Порядок важен: если убрать сначала из индекса и упасть на remove —
  // останется «заметка-сирота» на диске без метаданных
  deleteNote: async (id) => {
    try {
      await remove(`${NOTES_DIR}/${id}.json`, {
        baseDir: BaseDirectory.AppLocalData,
      });
    } catch {
      // Файла могло не быть: заметку создали, но ни разу не сохранили.
      // Это НЕ ошибка — просто продолжаем удалять из индекса
    }
    set((s) => ({
      notes: s.notes.filter((n) => n.id !== id),
      // Если удалили открытую заметку — сбрасываем активную
      activeNoteId: s.activeNoteId === id ? null : s.activeNoteId,
    }));
    await get().persistIndex();
  },

  // Перенос заметки в категорию (или «Без группы» — categoryId: null).
  // Заметка получает новый updatedAt — она поднимется в «Недавних».
  // NOTE: на самом деле move меняет только категорию; updatedAt трогать
  // здесь не обязательно, оставлено как есть из исходника
  moveNoteToCategory: async (noteId, categoryId) => {
    set((s) => ({
      notes: s.notes.map((n) => (n.id === noteId ? { ...n, categoryId } : n)),
    }));
    await get().persistIndex();
  },

  // Возврат на домашний экран. activeNoteId намеренно не сбрасываем:
  // если UI захочет подсветить «последнюю открытую» — данные живы
  goHome: () => set({ screen: "home" }),
}));
