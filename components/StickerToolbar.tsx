// StickerToolbar.tsx — панель режима «Стикеры»: выбор цвета нового стикера
// и кнопка «Добавить» (стикер появляется со случайным смещением,
// чтобы не ложился точно на предыдущий)
import { Plus } from "lucide-react";
import { useNoteStore } from "../store/useNoteStore";
// Палитра переиспользуется из StickersLayer — единый источник цветов,
// палитры в тулбаре и у стикера всегда совпадают
import { STICKER_COLORS } from "./StickersLayer";

// Стандартный размер стикера — ДУБЛИРУЕТ значения из StickersLayer.
// Вынести в общий модуль, чтобы не рассинхронить
const STICKER_W = 210;
const STICKER_H = 170;

// Точка «центра листа» + случайное смещение, чтобы стикеры не ложились
// точно друг на друга. Числа привязаны к холсту 820x1120 из DrawingLayer —
// при смене геометрии обновить (лучше — импортировать константы листа)
const CENTER_X = 280;
const CENTER_Y = 220;
const RANDOM_SPREAD = 60;

export function StickerToolbar() {
  const {
    activeTool,
    activeStickerColor,
    setActiveStickerColor,
    addSticker,
  } = useNoteStore();

  // Ранний выход без хуков выше — безопасно: в компоненте нет хуков вовсе
  if (activeTool !== "sticker") return null;

  const handleAddCenter = () => {
    addSticker({
      id: crypto.randomUUID(),
      text: "",
      // Случайное смещение в диапазоне 0..60 по обеим осям —
      // стикеры не налагаются друг на друга идеально
      x: CENTER_X + Math.round(Math.random() * RANDOM_SPREAD),
      y: CENTER_Y + Math.round(Math.random() * RANDOM_SPREAD),
      width: STICKER_W,
      height: STICKER_H,
      color: activeStickerColor,
      // ВАЖНО: слой не задан! В StickersLayer при создании по клику
      // ставится layer: "front". Если в типе поле опциональное —
      // стикер с кнопки получит undefined, и первый клик по «поднять»
      // опустит его под текст. Дожми тип в сторе или передай явно
      layer: "front",
    });
    // NOTE: если стикеров уже много, «центр» может уйти под существующие —
    // на будущее: искать свободное место или ставить на первый план
  };

  return (
    // Фиксированная плашка внизу по центру — в том же стиле,
    // что CanvasToolbar и PageNavigator
    <div
      style={{
        backgroundColor: "var(--bg-toolbar)",
      }}
      className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 px-4 py-2 rounded-2xl border shadow-lg"
    >
      {/* Палитра выбора цвета нового стикера */}
      <div className="flex items-center gap-1.5">
        {STICKER_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setActiveStickerColor(c)}
            title={`Цвет стикера ${c}`}
            aria-label={`Цвет стикера ${c}`}
            aria-pressed={activeStickerColor === c}
            style={{ backgroundColor: c }}
            // БЫЛО: scale-120 — такого класса в Tailwind по умолчанию НЕТ
            // (шкала 100/110/125/150), выбранная палитра не отличалась бы.
            // Исправлено на scale-125
            className={`w-6 h-6 rounded-full border border-black/20 transition-transform cursor-pointer ${
              activeStickerColor === c
                ? "scale-125 ring-2 ring-blue-500"
                : "hover:scale-110"
            }`}
          />
        ))}
      </div>

      <div
        style={{ backgroundColor: "var(--border-color)" }}
        className="w-px h-5"
      />

      {/* Кнопка добавления в центр листа */}
      <button
        type="button"
        onClick={handleAddCenter}
        title="Добавить стикер в центр листа"
        aria-label="Добавить стикер в центр листа"
        style={{ backgroundColor: "var(--accent)", color: "#ffffff" }}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium hover:opacity-90 transition-opacity cursor-pointer"
      >
        <Plus size={15} />
        <span>Добавить стickер</span>
      </button>

      {/* Подсказка видна только на широких экранах: на узких плашка
          и так забита, текст убирается через sm: — правильный трюк */}
      <span
        style={{ color: "var("--text-muted)" }}
        className="text-xs hidden sm:inline"
      >
        или кликните в любое место листа
      </span>
    </div>
  );
}
