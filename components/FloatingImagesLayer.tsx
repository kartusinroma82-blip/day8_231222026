// FloatingImagesLayer.tsx — слой свободных изображений поверх заметки:
// перетаскивание, изменение размера, переключение слоя (над/под текстом)
// и удаление. Активен только вне режимов рисования
import { X, Maximize2, BringToFront, SendToBack } from "lucide-react";
// ВАЖНО: тип MouseEvent из react — под алиасом, потому что ниже
// в коде есть и НАТИВНЫЙ MouseEvent из window-листенеров.
// React.MouseEvent без импорта не компилируется (шестой случай в проекте)
import type { MouseEvent as ReactMouseEvent } from "react";
import { useEffect, useRef } from "react";
import { useNoteStore, ImageItem } from "../store/useNoteStore";

// Минимальная ширина картинки при ресайзе, px
const MIN_IMG_WIDTH = 60;
// Разрешённый вынос картинки за левый край листа (магическое число
// из исходника — теперь хотя бы с именем и комментарием)
const MIN_LEFT = -36;

export function FloatingImagesLayer() {
  const { images, updateImage, removeImage, activeTool } = useNoteStore();
  const isDrawingMode = activeTool === "draw" || activeTool === "shape";

  // Рефы для очистки листенеров при unmount (см. cleanup ниже).
  // Без них перетаскивание, оборванное размонтированием компонента,
  // оставляло бы «висящие» слушатели на window
  const dragCleanupRef = useRef<(() => void) | null>(null);

  // Снятие слушателей при размонтировании: если картинку удалили
  // или переключили страницу прямо во время драга — ничего не течёт
  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
    };
  }, []);

  // Перетаскивание: запоминаем старт мыши и стартовую позицию картинки,
  // дальше двигаем дельтой до mouseup. Стартовые значения — константы
  // замыкания, поэтому stale-состояния здесь НЕТ (в отличие от холста)
  const handleDragStart = (e: ReactMouseEvent, img: ImageItem) => {
    e.preventDefault(); // без этого браузер начнёт «переносить» сам img-элемент
    e.stopPropagation(); // клик не должен дойти до нижних слоёв

    const startMouseX = e.clientX;
    const startMouseY = e.clientY;
    const startX = img.x;
    const startY = img.y;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      updateImage(img.id, {
        x: startX + (moveEvent.clientX - startMouseX),
        // Низ не ограничен, верх — чуть выше листа (MIN_LEFT): чтобы
        // картинку можно было положить «нависающей» над краем
        y: Math.max(MIN_LEFT, startY + (moveEvent.clientY - startMouseY)),
      });
    };

    const handleMouseUp = () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      dragCleanupRef.current = null;
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    dragCleanupRef.current = handleMouseUp;

    // TODO (качество): сейчас стор пишется на каждый mousemove —
    // каждое движение вызывает запись и перерендер. Оптимизация:
    // двигать картинку локально (transform) и записывать в стор
    // один раз в handleMouseUp
  };

  // Изменение размера: тянем правый нижний угол, меняем только ширину —
  // высота подстраивается автоматически (img w-full h-auto)
  const handleResizeStart = (e: ReactMouseEvent, img: ImageItem) => {
    e.preventDefault();
    e.stopPropagation();

    const startMouseX = e.clientX;
    const startWidth = img.width;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      // Только нижняя граница ширины: потянув вправо, картинку можно
      // вытянуть за пределы листа — при желании добавь и максимум
      const nextWidth = Math.max(MIN_IMG_WIDTH, startWidth + (moveEvent.clientX - startMouseX));
      updateImage(img.id, { width: nextWidth });
    };

    const handleMouseUp = () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      dragCleanupRef.current = null;
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    dragCleanupRef.current = handleMouseUp;
  };

  // Переключение слоя: «front» — поверх текста (z-20, выше холста z-10),
  // «back» — под текстом (z-0). Fallback "front" нужен, только если тип
  // layer опциональный; лучше дожать тип, чем маскировать undefined
  const toggleLayer = (e: ReactMouseEvent, img: ImageItem) => {
    e.stopPropagation();
    const nextLayer = (img.layer || "front") === "front" ? "back" : "front";
    updateImage(img.id, { layer: nextLayer });
  };

  return (
    <>
      {images.map((img) => {
        const isBack = img.layer === "back";
        return (
          <div
            key={img.id}
            onMouseDown={(e) => handleDragStart(e, img)}
            style={{
              left: img.x,
              top: img.y,
              width: img.width,
              // back — под холстом рисования (z-10) и текстом,
              // front — поверх всего контента листа
              zIndex: isBack ? 0 : 20,
            }}
            className={`group absolute select-none rounded-lg transition-shadow hover:ring-2 hover:ring-blue-500 ${
              isDrawingMode
                ? // В режиме рисования картинки «прозрачны» для мыши:
                  // события уходят в холст Konva
                  "pointer-events-none"
                : "pointer-events-auto cursor-grab active:cursor-grabbing"
            }`}
          >
            <img
              src={img.src}
              alt="Вставленное изображение"
              draggable={false} // отключаем нативный drag браузера
              className={`w-full h-auto rounded-lg shadow-sm block ${
                isBack ? "opacity-90" : ""
              }`}
            />

            {/* Переключение слоя. onMouseDown со stopPropagation обязателен:
                иначе клик по кнопке запустит драг всей картинки */}
            <button
              type="button"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => toggleLayer(e, img)}
              title={isBack ? "Поднять поверх текста" : "Опустить под текст"}
              aria-label={isBack ? "Поднять поверх текста" : "Опустить под текст"}
              className="opacity-0 group-hover:opacity-100 absolute -top-2.5 -left-2.5 w-6 h-6 rounded-full bg-slate-800 text-white flex items-center justify-center shadow hover:bg-slate-700 transition-opacity cursor-pointer"
            >
              {isBack ? <BringToFront size={13} /> : <SendToBack size={13} />}
            </button>

            {/* Удаление картинки. Без confirm: деструктивное действие,
                но картинку легко вставить заново — спорно; если заметки
                с картинками дорогие, добавь подтверждение */}
            <button
              type="button"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => removeImage(img.id)}
              title="Удалить картинку"
              aria-label="Удалить картинку"
              className="opacity-0 group-hover:opacity-100 absolute -top-2.5 -right-2.5 w-6 h-6 rounded-full bg-red-500 text-white flex items-center justify-center shadow hover:bg-red-600 transition-opacity cursor-pointer"
            >
              <X size={13} />
            </button>

            {/* Ручка ресайза: div, а не button — это не действие, а жест.
                cursor-nwse-resize подсказывает направление */}
            <div
              onMouseDown={(e) => handleResizeStart(e, img)}
              title="Потяните для изменения размера"
              className="opacity-0 group-hover:opacity-100 absolute bottom-1 right-1 w-6 h-6 rounded bg-blue-600 text-white flex items-center justify-center shadow cursor-nwse-resize transition-opacity"
            >
              <Maximize2 size={12} />
            </div>
          </div>
        );
      })}
    </>
  );
}
