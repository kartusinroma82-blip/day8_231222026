// CategorySidebar.tsx — левая панель: дерево категорий, переключение тем,
// виджет синхронизации с Яндекс.Диском.
import { useState } from "react";
import { type ReactNode } from "react"; // ВАЖНО: React.ReactNode без импорта
// не компилируется в модульном файле — tsc упадёт на билде
import {
  Folder, FolderPlus, Plus, Trash2, Pencil,
  ChevronRight, ChevronDown, Layers, Sun, Moon, BookOpen, Check, X,
} from "lucide-react";
import { useLibraryStore, CategoryNode } from "../store/useLibraryStore";
import { useNoteStore, ThemeMode } from "../store/useNoteStore";
import { YandexSyncWidget } from "./YandexSyncWidget";

// Переключатели темы вынесены из компонента: массив статичен,
// пересоздавать его с JSX на каждом рендере незачем
const THEMES: { id: ThemeMode; label: string; icon: ReactNode }[] = [
  { id: "light", label: "Светлая", icon: <Sun size={15} /> },
  { id: "sepia", label: "Сепия", icon: <BookOpen size={15} /> },
  { id: "dark", label: "Тёмная", icon: <Moon size={15} /> },
];

export function CategorySidebar() {
  const {
    categories, notes, selectedCategoryId, setSelectedCategory,
    createCategory, renameCategory, deleteCategory,
  } = useLibraryStore();

  const { theme, setTheme } = useNoteStore();

  // Какие ветки дерева развёрнуты: id категории -> развернуто?
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  // Сентинелы поля "addingParentId" (ТРИ состояния — не перепутать!):
  //   undefined — форма создания закрыта
  //   null      — форма создания на КОРНЕВОМ уровне (по кнопке «+ Группа»)
  //   "id"      — форма создания внутри категории с этим id (подгруппа)
  // Сравнение addingParentId !== parentId в renderTree опирается на то,
  // что null !== null-родителя — будьте внимательны при правках
  const [addingParentId, setAddingParentId] = useState<string | null | undefined>(undefined);
  const [newCatName, setNewCatName] = useState("");
  // Какая категория сейчас в режиме переименования (id или null)
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editCatName, setEditCatName] = useState("");

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // Создание категории: parentId === null — корневая
  const handleCreate = async (parentId: string | null) => {
    if (!newCatName.trim()) {
      // Пустое имя — просто закрываем форму, ничего не создаем
      setAddingParentId(undefined);
      return;
    }
    await createCategory(newCatName, parentId);
    // Если создавали подгруппу — родителя сразу разворачиваем,
    // чтобы новая категория была видна
    if (parentId) setExpandedIds((prev) => ({ ...prev, [parentId]: true }));
    setNewCatName("");
    setAddingParentId(undefined);
  };

  const handleRename = async (id: string) => {
    if (editCatName.trim()) {
      await renameCategory(id, editCatName);
    }
    setEditingCatId(null);
  };

  // Рекурсивный рендер дерева. parentId === null — корневой уровень.
  // О(n²) из-за filter/some на каждом узле — при десятках категорий незаметно;
  // если вырастут сотни, кэшируй карту «parentId -> дети»
  const renderTree = (parentId: string | null, depth = 0) => {
    const children = categories.filter((c) => c.parentId === parentId);
    if (children.length === 0 && addingParentId !== parentId) return null;

    return (
      <div className="flex flex-col gap-0.5">
        {children.map((cat: CategoryNode) => {
          // Есть ли потомки: решает, показывать ли стрелку-«раскрывашку»
          const hasChildren = categories.some((c) => c.parentId === cat.id);
          const isExpanded = !!expandedIds[cat.id];
          const isSelected = selectedCategoryId === cat.id;

          return (
            <div key={cat.id}>
              {/* Строка категории. Кликабельный div — минимальный шаг к
                  доступности: role="button" + tabIndex дают фокус с клавиатуры;
                  в идеале заменить на <button> целиком */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => setSelectedCategory(cat.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") setSelectedCategory(cat.id);
                }}
                style={{
                  paddingLeft: `${depth * 14 + 8}px`, // отступ = глубина вложенности
                  backgroundColor: isSelected ? "var(--accent)" : "transparent",
                  color: isSelected ? "#ffffff" : "var(--text-main)",
                }}
                className="group flex items-center justify-between pr-2 py-1.5 rounded-lg text-xs font-medium cursor-pointer hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
              >
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  {/* Стрелка раскрытия. stopPropagation, чтобы клик по стрелке
                      НЕ выбирал категорию (не срабатывал onClick строки).
                      У листьев кнопка прозрачна и некликабельна (opacity-0) */}
                  <button
                    type="button"
                    aria-label={isExpanded ? "Свернуть" : "Развернуть"}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleExpand(cat.id);
                    }}
                    className={`p-0.5 rounded hover:bg-black/10 ${
                      hasChildren ? "opacity-80" : "opacity-0 pointer-events-none"
                    }`}
                  >
                    {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  </button>

                  <Folder size={14} className="shrink-0 opacity-80" />

                  {/* Инлайн-переименование: Enter — сохранить, Escape — отмена */}
                  {editingCatId === cat.id ? (
                    <div
                      onClick={(e) => e.stopPropagation()} // клик не должен выбирать категорию
                      className="flex items-center gap-1 flex-1"
                    >
                      <input
                        autoFocus
                        type="text"
                        value={editCatName}
                        onChange={(e) => setEditCatName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleRename(cat.id);
                          if (e.key === "Escape") setEditingCatId(null);
                        }}
                        // Было bg-white text-gray-900 — белое пятно в тёмной теме.
                        // Теперь цвета из дизайн-системы
                        style={{
                          backgroundColor: "var(--bg-toolbar)",
                          color: "var(--text-main)",
                          borderColor: "var(--accent)",
                        }}
                        className="w-full px-1.5 py-0.5 rounded border text-xs outline-none"
                      />
                      <button
                        type="button"
                        aria-label="Сохранить название"
                        onClick={() => handleRename(cat.id)}
                        className="p-0.5 hover:opacity-80 cursor-pointer"
                      >
                        <Check size={13} />
                      </button>
                    </div>
                  ) : (
                    <span className="truncate">{cat.name}</span>
                  )}
                </div>

                {/* Кнопки действий: видны при наведении на строку (group-hover) */}
                {editingCatId !== cat.id && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="opacity-0 group-hover:opacity-100 flex items-center gap-0.5 transition-opacity"
                  >
                    <button
                      type="button"
                      title="Добавить подгруппу"
                      aria-label="Добавить подгруппу"
                      onClick={() => {
                        setAddingParentId(cat.id);
                        setNewCatName("");
                        // Автоматически разворачиваем категорию,
                        // чтобы форма была видна
                        setExpandedIds((prev) => ({ ...prev, [cat.id]: true }));
                      }}
                      className="p-1 rounded hover:bg-black/15 cursor-pointer"
                    >
                      <FolderPlus size={13} />
                    </button>
                    <button
                      type="button"
                      title="Переименовать"
                      aria-label="Переименовать"
                      onClick={() => {
                        setEditingCatId(cat.id);
                        setEditCatName(cat.name); // подставляем текущее имя
                      }}
                      className="p-1 rounded hover:bg-black/15 cursor-pointer"
                    >
                      <Pencil size={12} />
                    </button>
                    <button
                      type="button"
                      title="Удалить категорию и подгруппы"
                      aria-label="Удалить категорию и подгруппы"
                      // ВАЖНО: деструктивное действие без подтверждения.
                      // Кнопки крошечные и появляются при hover — случайный
                      // клик сносит категорию с подгруппами. confirm() —
                      // минимальная защита
                      onClick={() => {
                        if (window.confirm(`Удалить «${cat.name}» и все подгруппы?`)) {
                          deleteCategory(cat.id);
                        }
                      }}
                      className="p-1 rounded hover:bg-red-500 hover:text-white cursor-pointer"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                )}
              </div>

              {/* Рекурсия: раскрываем ветку, если она развёрнута,
                  ИЛИ если в ней открыта форма создания подгруппы */}
              {(isExpanded || addingParentId === cat.id) && renderTree(cat.id, depth + 1)}
            </div>
          );
        })}

        {/* Форма создания: показывается, если addingParentId совпадает
            с ТЕКУЩИМ parentId (в т.ч. null на корневом уровне) */}
        {addingParentId === parentId && (
          <div
            // Отступ формы чуть глубже строк, чтобы было видно «куда попадёт»
            style={{ paddingLeft: `${depth * 14 + 22}px` }}
            className="flex items-center gap-1 pr-2 py-1"
          >
            <input
              autoFocus
              type="text"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleCreate(parentId);
                if (e.key === "Escape") setAddingParentId(undefined);
              }}
              placeholder="Название группы..."
              style={{ borderColor: "var(--accent)", color: "var(--text-main)" }}
              className="w-full px-2 py-1 rounded border bg-transparent text-xs outline-none"
            />
            <button
              type="button"
              aria-label="Создать"
              onClick={() => handleCreate(parentId)}
              className="p-1 text-emerald-500 hover:opacity-80 cursor-pointer"
            >
              <Check size={14} />
            </button>
            <button
              type="button"
              aria-label="Отменить"
              onClick={() => setAddingParentId(undefined)}
              className="p-1 text-red-500 hover:opacity-80 cursor-pointer"
            >
              <X size={14} />
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    // Фиксированная ширина, не сжимается (shrink-0), вертикальный флекс:
    // контент сверху, блок темы/синка прибит к низу через justify-between
    <aside
      style={{
        backgroundColor: "var(--bg-toolbar)",
        borderColor: "var(--border-color)",
      }}
      className="w-72 border-r flex flex-col justify-between p-4 shrink-0 select-none"
    >
      <div className="flex flex-col gap-3 overflow-y-auto pr-1">
        <div className="flex items-center justify-between px-1">
          <span className="font-bold text-base tracking-tight">Smart Notes</span>
          {/* Кнопка создания корневой категории: null = «на корень» */}
          <button
            type="button"
            onClick={() => {
              setAddingParentId(null);
              setNewCatName("");
            }}
            style={{ color: "var(--accent)" }}
            className="flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <Plus size={14} />
            <span>Группа</span>
          </button>
        </div>

        {/* «Все конспекты»: selectedCategoryId === null означает корень.
            Счётчик показывает общее число заметок */}
        <button
          type="button"
          onClick={() => setSelectedCategory(null)}
          style={{
            backgroundColor: selectedCategoryId === null ? "var(--accent)" : "transparent",
            color: selectedCategoryId === null ? "#ffffff" : "var(--text-main)",
          }}
          className="flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium cursor-pointer transition-colors"
        >
          <span className="flex items-center gap-2">
            <Layers size={15} />
            <span>Все конспекты</span>
          </span>
          <span className="opacity-75">{notes.length}</span>
        </button>

        <div className="mt-1">
          <div
            style={{ color: "var(--text-muted)" }}
            className="px-2 text-[11px] font-semibold uppercase tracking-wider mb-1"
          >
            Категории и подгруппы
          </div>
          {renderTree(null, 0)}
          {/* Пустое состояние: прячем, пока открыт инпут создания на корне */}
          {categories.length === 0 && addingParentId === undefined && (
            <div
              style={{ color: "var(--text-muted)" }}
              className="px-2 py-3 text-xs opacity-75"
            >
              Нажмите «+ Группа», чтобы создать первую категорию.
            </div>
          )}
        </div>
      </div>

      {/* Нижний блок: синхронизация + выбор темы */}
      <div
        style={{ borderColor: "var(--border-color)" }}
        className="pt-3 border-t flex flex-col gap-3"
      >
        <YandexSyncWidget />

        <div className="flex items-center justify-between">
          <span style={{ color: "var(--text-muted)" }} className="text-xs">
            Тема
          </span>
          <div
            style={{ borderColor: "var(--border-color)" }}
            className="flex items-center gap-1 p-1 rounded-lg border"
          >
            {THEMES.map((t) => {
              const active = theme === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTheme(t.id)}
                  title={t.label}
                  aria-label={t.label}
                  aria-pressed={active}
                  style={{
                    backgroundColor: active ? "var(--accent)" : "transparent",
                    color: active ? "#ffffff" : "var(--text-muted)",
                  }}
                  className="p-1.5 rounded-md cursor-pointer"
                >
                  {t.icon}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </aside>
  );
}
