// StickersLayer.tsx — слой стикеров: клик по свободному месту листа
// создаёт стикер, дальше его можно таскать, менять размер, цвет,
// слой (над/под текстом) и удалять. Текст стикера — обычная textarea
import { X, GripHorizontal, BringToFront, SendToBack } from "lucide-react";
// ВАЖНО: тип MouseEvent из react — под алиасом, потому что в файле есть
// и НАТИВНЫЙ MouseEvent из window-листенеров. React.MouseEvent без импорта
// не компилируется (седьмой случай в проекте)
import type { MouseEvent as ReactMouseEvent } from "react";
import { useEffect, useRef } from "react";
import { useNoteStore, StickerItem } from "../store/useNoteStore";

// Палитра цветов стикеров (пастельные) — экспортируется:
// вероятно, используется ещё и в тулбаре для выбора activeStickerColor
export const STICKER_COLORS = [
  "#fef08a",
  "#bbf7d0",
  "#bae6fd",
  "#fbcfe8",
  "#e9d5ff",
];

// Стандартные размеры нового стикера
const STICKER_W = 210;
const STICKER_H = 170;

// Границы размещения: привязаны к холсту из DrawingLayer (820x1120).
// Дублирование чисел — источник рассинхрона: лучше импортировать
// CANVAS_W/CANVAS_H из общего модуля, чем повторять литералы
const SHEET_W = 820;
const SHEET_H = 1120;
// Допустимый вынос за края листа (влево больше, чем вверх —
// так было в исходнике; если это не осознанное решение — сверь)
const MIN_X = -200;
const MIN_Y = -36;
// Минимальные размеры стикера при ресайзе
const MIN_W = 140;
const MIN_H = 100;
// Порог в px, отличающий клик от начала перетаскивания
const DRAG_THRESHOLD = 4;

export function StickersLayer() {
  const {
    stickers,
    activeTool,
    activeStickerColor,
    addSticker,
    updateSticker,
    removeSticker,
  } = useNoteStore();

  const isStickerMode = activeTool === "sticker";
  const isDrawingMode = activeTool === "draw" || activeTool === "shape";

  // Очистка «висящих» листенеров при размонтировании: если стикер удалён
  // или пользователь ушёл на другую страницу во время драга/ресайза —
  // слушатели с window снимаются принудительно
  const dragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
    };
  }, []);

  // Клик по прозрачному оверлею (виден только в режиме стикера)
  // создаёт новый стикер в точке клика
  const handleSheetClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!isStickerMode) return;
    // Клик должен прийти на сам оверлей, а не на элемент поверх него:
    // иначе стикер создастся при клике по уже существующему стикеру
    if (e.target !== e.currentTarget) return;

    const rect = e.currentTarget.getBoundingClientRect();
    // Центрируем стикер на курсоре (-W/2, -20) и зажимаем в границы листа
    const x = Math.max(MIN_X, Math.min(e.clientX - rect.left - STICKER_W / 2, SHEET_W));
    const y = Math.max(MIN_Y, Math.min(e.clientY - rect.top - 20, SHEET_H));

    addSticker({
      id: crypto.randomUUID(), // secure context: в Tauri ок
      text: "",
      x,
      y,
      width: STICKER_W,
      height: STICKER_H,
      color: activeStickerColor,
      layer: "front",
    });
  };

  // «Умный» драг: пока мышь не сдвинулась на DRAG_THRESHOLD, это клик,
  // а не перетаскивание. Проверка e.button отсеивает правую кнопку
  const handleSmartDrag = (e: ReactMouseEvent, sticker: StickerItem) => {
    if (e.button !== 0) return;
    e.stopPropagation(); // не запускать создание стикера по оверлею

    const startMouseX = e.clientX;
    const startMouseY = e.clientY;
    const startX = sticker.x;
    const startY = sticker.y;
    let moved = false;

    const onMove = (moveEvent: MouseEvent) => {
      const dx = moveEvent.clientX - startMouseX;
      const dy = moveEvent.clientY - startMouseY;
      // Порог: случайный клик не должен сдвинуть стикер на пиксель
      if (!moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      moved = true;

      // Стартовые значения — константы замыкания, stale-состояния нет
      const nextY = Math.max(MIN_Y, startY + dy);
      const nextX = startX + dx;
      // NOTE: запись в стор на каждый mousemove — перерендер всего слоя.
      // Оптимизация на будущее: локальный transform + запись на onUp
      updateSticker(sticker.id, { x: nextX, y: nextY });
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      dragCleanupRef.current = null;
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    dragCleanupRef.current = onUp;
  };

  // Ресайз за уголок: нижняя граница есть, верхней нет —
  // стикер можно вытянуть за пределы листа
  const handleResizeStart = (e: ReactMouseEvent, sticker: StickerItem) => {
    e.preventDefault();
    e.stopPropagation();

    const startMouseX = e.clientX;
    const startMouseY = e.clientY;
    const startW = sticker.width;
    const startH = sticker.height;

    const onMove = (moveEvent: MouseEvent) => {
      updateSticker(sticker.id, {
        width: Math.max(MIN_W, startW + (moveEvent.clientX - startMouseX)),
        height: Math.max(MIN_H, startH + (moveEvent.clientY - startMouseY)),
      });
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      dragCleanupRef.current = null;
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    dragCleanupRef.current = onUp;
  };

  const toggleLayer = (e: ReactMouseEvent, sticker: StickerItem) => {
    e.stopPropagation();
    // Fallback "front" — страховка от undefined; лучше сделать layer
    // обязательным в типе StickerItem, чем маскировать пробел
    const nextLayer = (sticker.layer || "front") === "front" ? "back" : "front";
    updateSticker(sticker.id, { layer: nextLayer });
  };

  return (
    <>
      {/* Оверлей создания стикера: виден только в режиме стикера.
          z-30 = уровень front-стикеров; он перекрывает редактор текста —
          в этом режиме заметка недоступна для набора (осознанно,
          иначе каждый клик по тексту создавал бы стикер) */}
      {isStickerMode && (
        <div
          onClick={handleSheetClick}
          className="absolute inset-0 z-30 cursor-copy"
        />
      )}

      {stickers.map((sticker) => {
        const isBack = sticker.layer === "back";
        return (
          <div
            key={sticker.id}
            onMouseDown={(e) => handleSmartDrag(e, sticker)}
            // stopPropagation: клик по стикеру не должен дойти до оверлея
            // и создать новый стикер поверх старого
            onClick={(e) => e.stopPropagation()}
            style={{
              left: sticker.x,
              top: sticker.y,
              width: sticker.width,
              height: sticker.height,
              backgroundColor: sticker.color,
              // back — под текстом (z-1), front — над оверлеем и текстом (z-30)
              zIndex: isBack ? 1 : 30,
            }}
            className={`group absolute rounded-xl shadow-md flex flex-col overflow-hidden transition-shadow hover:shadow-lg hover:ring-2 hover:ring-blue-400/60 ${
              isDrawingMode
                ? // В режиме рисования стикеры прозрачны для мыши:
                  // события уходят в холст Konva
                  "pointer-events-none"
                : "pointer-events-auto cursor-grab active:cursor-grabbing"
            }`}
          >
            {/* Верхняя панель управления */}
            <div className="h-7 px-2 flex items-center justify-between bg-black/5 select-none shrink-0">
              <div className="flex items-center gap-1">
                <GripHorizontal size={14} className="text-black/40" />

                {/* Переключение слоя. onMouseDown + stopPropagation:
                    клик по кнопке не должен начать драг стикера */}
                <button
                  type="button"
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => toggleLayer(e, sticker)}
                  title={isBack ? "Поднять поверх текста" : "Опустить под текст"}
                  aria-label={isBack ? "Поднять поверх текста" : "Опустить под текст"}
                  className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-black/15 text-black/75 transition-opacity cursor-pointer"
                >
                  {isBack ? <BringToFront size={13} /> : <SendToBack size={13} />}
                </button>
              </div>

              {/* Персональная палитра стикера: перекраска без перезаказа */}
              <div
                onMouseDown={(e) => e.stopPropagation()}
                className="opacity-0 group-hover:opacity-100 flex items-center gap-1 transition-opacity"
              >
                {STICKER_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    title="Изменить цвет"
                    aria-label={`Изменить цвет ${c}`}
                    onClick={() => updateSticker(sticker.id, { color: c })}
                    style={{ backgroundColor: c }}
                    className="w-3 h-3 rounded-full border border-black/25 hover:scale-110 transition-transform cursor-pointer"
                  />
                ))}
              </div>

              {/* Удаление. Без confirm: стикер обычно мелкая сущность,
                  в отличие от страницы или категории — допустимо */}
              <button
                type="button"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={() => removeSticker(sticker.id)}
                title="Удалить стикер"
                aria-label="Удалить стикер"
                className="opacity-0 group-hover:opacity-100 text-black/45 hover:text-red-600 transition-opacity cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>

            {/* Текст стикера. Каждый символ = запись в стор: при десятках
                стикеров стоит перейти на локальный стейт + запись на blur */}
            <textarea
              value={sticker.text}
              onChange={(e) =>
                updateSticker(sticker.id, { text: e.target.value })
              }
              placeholder="Заметка на стикере..."
              aria-label="Текст стикера"
              className="flex-1 w-full bg-transparent px-3 py-2 text-sm text-gray-900 placeholder:text-black/40 resize-none outline-none leading-snug"
            />

            {/* Нижняя полоска: слева кнопка «поднять» для стикеров под текстом,
                справа — ручка ресайза. Пустая <span /> держит кнопку слева
                во флексе (позиционер, не забытая строка) */}
            <div className="h-5 px-2 flex items-center justify-between shrink-0">
              {isBack ? (
                <button
                  type="button"
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => toggleLayer(e, sticker)}
                  title="Поднять поверх текста"
                  aria-label="Поднять поверх текста"
                  className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-black/15 text-black/75 transition-opacity cursor-pointer"
                >
                  <BringToFront size={13} />
                </button>
              ) : (
                <span />
              )}

              {/* Ресайз: div, а не button — это жест, а не действие.
                  Градиент 135° имитирует классический «уголок-треугольник» */}
              <div
                onMouseDown={(e) => handleResizeStart(e, sticker)}
                title="Изменить размер"
                className="w-3.5 h-3.5 cursor-nwse-resize opacity-35 hover:opacity-85"
                style={{
                  background:
                    "linear-gradient(135deg, transparent 50%, rgba(0,0,0,0.4) 50%)",
                }}
              />
            </div>
          </div>
        );
      })}
    </>
  );
}
