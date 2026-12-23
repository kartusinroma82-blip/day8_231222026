// CanvasToolbar.tsx — плавающая панель инструментов для режимов
// «Рисование» и «Фигуры»: палитра, толщина кисти, выбор фигуры,
// отмена и очистка холста.
import {
  Square,
  Circle,
  ArrowUpRight,
  Undo2,
  Trash2,
} from "lucide-react";
import { type ReactNode } from "react"; // ВАЖНО: тип для shapesList —
// React.ReactNode без импорта не компилируется в модульном файле (tsc упадёт)
import { useNoteStore, ShapeKind } from "../store/useNoteStore";

// Палитра быстрых цветов кисти. Дополнена инпутом <input type="color">
// для произвольного цвета — константа задают «пресеты»
const DRAW_COLORS = ["#2563eb", "#dc2626", "#16a34a", "#d97706", "#7c3aed", "#111827"];

// Доступные толщины кисти в px. Обычный литерал вместо Array.of —
// короче и идиоматичнее (заодно убрана двойная «;»)
const BRUSH_SIZES = [2, 4, 7, 11];

// Список фигур вынесен из компонента: он статичен, и пересоздавать
// массив с JSX-элементами на каждом рендере незачем
const SHAPES: { id: ShapeKind; label: string; icon: ReactNode }[] = [
  { id: "rect", label: "Прямоугольник", icon: <Square size={16} /> },
  { id: "circle", label: "Круг / Эллипс", icon: <Circle size={16} /> },
  { id: "arrow", label: "Стрелка", icon: <ArrowUpRight size={16} /> },
];

// Минимальный диаметр точки-датчика толщины: без прибавки самая тонкая
// кисть (2px) была бы почти невидимой
const DOT_MIN = 3;

export function CanvasToolbar() {
  // Подписка на весь стор. TODO: перейти на точечные селекторы
  // (useNoteStore(s => s.activeTool) и т.д.), чтобы тулбар не перерисовывался
  // при изменении unrelated-полей — например, текста заметки
  const {
    activeTool,
    brushColor,
    brushSize,
    shapeKind,
    setBrushColor,
    setBrushSize,
    setShapeKind,
    undoCanvas,
    clearCanvas,
  } = useNoteStore();

  // Ранний выход: панель показывается только в режимах рисования и фигур.
  // null до хуков — легально, хуки выше уже вызваны
  if (activeTool !== "draw" && activeTool !== "shape") return null;

  return (
    // Фиксированная плашка внизу по центру: z-40 поверх холста,
    // var(--bg-toolbar)/var(--border-color) — из дизайн-системы приложения
    <div
      style={{
        backgroundColor: "var(--bg-toolbar)",
        borderColor: "var(--border-color)",
      }}
      className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 px-3 py-2 rounded-2xl border shadow-lg"
    >
      {/* Блок выбора фигуры — только в режиме "shape".
          Фрагмент <> позволяет вернуть два элемента без лишней обёртки */}
      {activeTool === "shape" && (
        <>
          <div className="flex items-center gap-1">
            {SHAPES.map((item) => {
              const active = shapeKind === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  aria-label={item.label} // доступное имя: title — лишь подсказка
                  aria-pressed={active}    // состояние «включено» для скринридеров
                  onClick={() => setShapeKind(item.id)}
                  style={{
                    backgroundColor: active ? "var(--accent)" : "transparent",
                    color: active ? "#ffffff" : "var(--text-main)",
                  }}
                  className="p-1.5 rounded-lg transition-colors cursor-pointer"
                >
                  {item.icon}
                </button>
              );
            })}
          </div>

          {/* Вертикальный разделитель: трюк с цветом фона вместо
              отдельного элемента — ок, пока var(--border-color) непрозрачный */}
          <div style={{ backgroundColor: "var(--border-color)" }} className="w-px h-5 mx-1" />
        </>
      )}

      {/* Палитра цветов: пресеты + системный пикер произвольного цвета */}
      <div className="flex items-center gap-1.5">
        {DRAW_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={`Цвет ${c}`}
            aria-pressed={brushColor === c}
            onClick={() => setBrushColor(c)}
            style={{ backgroundColor: c }}
            // Активный цвет — кольцо-обводка. Было ring-blue-400 (хардкод):
            // для согласованности с var(--accent) лучше стилизовать
            // кольцо тоже через CSS-переменную
            className={`w-5 h-5 rounded-full border border-white/40 transition-transform cursor-pointer ${
              brushColor === c ? "scale-125 ring-2 ring-blue-400" : "hover:scale-110"
            }`}
          />
        ))}

        {/* Пикер произвольного цвета: value держим в сторе, чтобы
            цвет не «слетал» при переключении инструментов */}
        <input
          type="color"
          value={brushColor}
          onChange={(e) => setBrushColor(e.target.value)}
          title="Свой цвет"
          aria-label="Свой цвет"
          className="w-5 h-5 border-0 bg-transparent cursor-pointer"
        />
      </div>

      <div style={{ backgroundColor: "var(--border-color)" }} className="w-px h-5 mx-1" />

      {/* Выбор толщины кисти: датчики-точки растут вместе с размером */}
      <div className="flex items-center gap-1">
        {BRUSH_SIZES.map((sz) => (
          <button
            key={sz}
            type="button"
            onClick={() => setBrushSize(sz)}
            title={`Толщина ${sz}px`}
            aria-label={`Толщина ${sz}px`}
            aria-pressed={brushSize === sz}
            style={{
              backgroundColor: brushSize === sz ? "var(--accent)" : "transparent",
            }}
            className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer"
          >
            <span
              style={{
                width: sz + DOT_MIN, // точка чуть больше самой линии — иначе не видна
                height: sz + DOT_MIN,
                backgroundColor: brushSize === sz ? "#ffffff" : "var(--text-main)",
              }}
              className="rounded-full block"
            />
          </button>
        ))}
      </div>

      <div style={{ backgroundColor: "var(--border-color)" }} className="w-px h-5 mx-1" />

      {/* Отмена и очистка. Хорошо бы добавить disabled-состояния:
          undo неактивен, когда истории нет, clear — когда холст пуст */}
      <button
        type="button"
        onClick={undoCanvas}
        title="Отменить последнее действие"
        aria-label="Отменить последнее действие"
        style={{ color: "var(--text-main)" }}
        className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
      >
        <Undo2 size={16} />
      </button>
      <button
        type="button"
        onClick={clearCanvas}
        title="Очистить все рисунки"
        aria-label="Очистить все рисунки"
        className="p-1.5 rounded-lg text-red-500 hover:bg-red-500/10 cursor-pointer"
      >
        <Trash2 size={16} />
      </button>
    </div>
  );
}

