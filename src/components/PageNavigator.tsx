// PageNavigator.tsx — плавающая плашка навигации по страницам заметки:
// назад/вперёд, счётчик, добавление страницы после текущей,
// удаление текущей. Показывается только в режиме текста
import {
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  Trash2,
} from "lucide-react";
import { useNoteStore } from "../store/useNoteStore";

export function PageNavigator() {
  const {
    pages,
    currentPageIndex,
    activeTool,
    goToPage,
    addPage,
    deleteCurrentPage,
  } = useNoteStore();

  // Ранний выход без хуков выше — безопасно: в компоненте нет ни
  // useState, ни useEffect, нарушать правила хуков нечем
  if (activeTool !== "text") return null;

  const total = pages.length;
  const current = currentPageIndex + 1; // для показа: 1-based индекс

  return (
    // Фиксированная плашка внизу по центру — рядом с CanvasToolbar,
    // но они не пересекаются: рисование и текст — разные режимы
    <div
      style={{
        backgroundColor: "var(--bg-toolbar)",
        borderColor: "var(--border-color)",
        color: "var(--text-main)",
      }}
      className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 px-3 py-1.5 rounded-2xl border shadow-lg text-xs font-medium select-none"
    >
      {/* Назад: блокировка на первой странице (index 0) */}
      <button
        type="button"
        disabled={currentPageIndex === 0}
        onClick={() => goToPage(currentPageIndex - 1)}
        title="Предыдущая страница"
        aria-label="Предыдущая страница"
        className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30 cursor-pointer disabled:cursor-default"
      >
        <ChevronLeft size={16} />
      </button>

      {/* Счётчик страниц. min-w-24 фиксирует ширину, чтобы плашка
          не «дёргалась» при переходе 1 из 9 -> 10 из 10 */}
      <span className="px-2 min-w-24 text-center">
        Страница <strong>{current}</strong> из <strong>{total}</strong>
      </span>

      {/* Вперёд: блокировка на последней странице (index >= total - 1) */}
      <button
        type="button"
        disabled={currentPageIndex >= total - 1}
        onClick={() => goToPage(currentPageIndex + 1)}
        title="Следующая страница"
        aria-label="Следующая страница"
        className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30 cursor-pointer disabled:cursor-default"
      >
        <ChevronRight size={16} />
      </button>

      <div
        style={{ backgroundColor: "var(--border-color)" }}
        className="w-px h-4 mx-1"
      />

      {/* Новая страница вставляется ПОСЛЕ текущей (по title) —
          сверь с реализацией в сторе, чтобы поведение совпадало */}
      <button
        type="button"
        onClick={addPage}
        title="Добавить новую страницу после текущей"
        aria-label="Добавить новую страницу"
        style={{ backgroundColor: "var(--accent)", color: "#ffffff" }}
        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:opacity-90 transition-opacity cursor-pointer"
      >
        <FilePlus2 size={14} />
        <span>Новая страница</span>
      </button>

      {/* Удаление только если страниц больше одной — на единственной
          странице кнопку не показываем, «последнюю страницу» снести нельзя.
          НО: действие сносит весь контент страницы — поэтому confirm */}
      {total > 1 && (
        <button
          type="button"
          onClick={() => {
            if (
              window.confirm(
                `Удалить страницу ${current} из ${total} со всем содержимым?`
              )
            ) {
              deleteCurrentPage();
            }
          }}
          title="Удалить текущую страницу"
          aria-label="Удалить текущую страницу"
          className="p-1.5 rounded-lg text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
        >
          <Trash2 size={15} />
        </button>
      )}
    </div>
  );
}
