// DrawingLayer.tsx — холст для рисования на Konva: свободные линии (кисть)
// и фигуры (прямоугольник, эллипс, стрелка). Слой активен только
// в режимах draw/shape, в остальных пропускает клики насквозь
import { useRef, useState } from "react";
import { Stage, Layer, Line, Rect, Ellipse, Arrow } from "react-konva";
import Konva from "konva";
import { useNoteStore } from "../store/useNoteStore";

// Размер холста А4-подобной страницы. Хардкод — временное решение:
// лучше получать из стора или CSS-контейнера, чтобы холст
// следовал за размером заметки
const CANVAS_W = 820;
const CANVAS_H = 1120;

export function DrawingLayer() {
  const {
    activeTool, brushColor, brushSize, shapeKind,
    strokes, shapes,
    addStroke, updateLastStroke,
    addShape, updateLastShape,
  } = useNoteStore();

  const isDrawingMode = activeTool === "draw" || activeTool === "shape";

  // Флаг «мышь зажата и рисуем». Реф, а не стейт: событие должно
  // читаться мгновенно, без ожидания перерендера
  const isDrawingRef = useRef(false);

  // Стартовая точка фигуры — ТОЖЕ реф. Если хранить в useState,
  // первый mousemove может прийти до перерендера и прочитать
  // устаревшее значение — фигура «прыгнет» от {0, 0}
  const startPosRef = useRef({ x: 0, y: 0 });

  // Последняя добавленная точка линии — для инкрементального
  // добавления вместо копирования всего массива (O(n²) -> O(n))
  const lastPointRef = useRef<number[] | null>(null);

  const handleMouseDown = (e: Konva.KonvaEventObject<MouseEvent>) => {
    if (!isDrawingMode) return;
    // getStage() у любого узла вернёт Stage, даже если клик пришёл
    // на существующую фигуру — так надёжнее, чем e.target напрямую
    const pos = e.target.getStage()?.getPointerPosition();
    if (!pos) return;

    isDrawingRef.current = true;
    startPosRef.current = pos;
    lastPointRef.current = [pos.x, pos.y];

    if (activeTool === "draw") {
      // crypto.randomUUID(): доступен в secure context —
      // в Tauri ок, но при открытии сборки в обычном браузере упадёт
      addStroke({
        id: crypto.randomUUID(),
        points: [pos.x, pos.y],
        color: brushColor,
        strokeWidth: brushSize,
      });
    } else if (activeTool === "shape") {
      addShape({
        id: crypto.randomUUID(),
        kind: shapeKind,
        x: pos.x,
        y: pos.y,
        width: 0,
        height: 0,
        color: brushColor,
        strokeWidth: brushSize,
      });
    }
  };

  const handleMouseMove = (e: Konva.KonvaEventObject<MouseEvent>) => {
    if (!isDrawingRef.current || !isDrawingMode) return;
    const pos = e.target.getStage()?.getPointerPosition();
    if (!pos) return;

    if (activeTool === "draw") {
      // ВАЖНО (было багом): не читаем strokes из замыкания — события
      // mousemove прилетают чаще, чем React перерисовывается, и быстрые
      // движения затирали друг друга. Аппендим только последнюю точку
      // из рефа: и без stale-состояния, и без O(n)-копирования массива
      const last = lastPointRef.current;
      if (last) {
        const dx = pos.x - last[0];
        const dy = pos.y - last[1];
        // Порог: пропускаем микродвижения, чтобы не раздувать массив точек
        if (dx * dx + dy * dy > 4) {
          updateLastStroke([...last, pos.x, pos.y]); // см. примечание ниже
          lastPointRef.current = [pos.x, pos.y];
        }
      }
    } else if (activeTool === "shape") {
      // Размер фигуры от стартовой точки (из рефа, не из стейта!)
      updateLastShape(pos.x - startPosRef.current.x, pos.y - startPosRef.current.y);
    }
  };

  const handleMouseUp = () => {
    isDrawingRef.current = false;
    lastPointRef.current = null;
  };

  return (
    // Абсолютный слой поверх контента заметки. В режиме рисования —
    // ловит события и показывает перекрестие, иначе прозрачен для мыши
    <div
      className={`absolute inset-0 z-10 ${
        isDrawingMode ? "pointer-events-auto cursor-crosshair" : "pointer-events-none"
      }`}
    >
      <Stage
        width={CANVAS_W}
        height={CANVAS_H}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        // Мышь ушла за пределы холста — завершаем штрих,
        // чтобы линия не «залипла» в режиме рисования
        onMouseLeave={handleMouseUp}
      >
        <Layer>
          {/* Свободные линии кисти. tension — сглаживание кривой.
              listening={false}: рисунки не участвуют в hit-тестах Konva —
              при сотнях штрихов это заметно снижает нагрузку */}
          {strokes.map((stroke) => (
            <Line
              key={stroke.id}
              points={stroke.points}
              stroke={stroke.color}
              strokeWidth={stroke.strokeWidth}
              tension={0.4}
              lineCap="round"
              lineJoin="round"
              listening={false}
            />
          ))}

          {/* Геометрические фигуры. Все три вида рисуются из одной
              структуры {x, y, width, height}, где width/height могут быть
              отрицательными (тащили влево/вверх) — отсюда abs/min */}
          {shapes.map((shape) => {
            if (shape.kind === "rect") {
              return (
                <Rect
                  key={shape.id}
                  // min/abs: приводим «растянутый в любую сторону»
                  // прямоугольник к системе координат Konva (x,y = верхний левый угол)
                  x={Math.min(shape.x, shape.x + shape.width)}
                  y={Math.min(shape.y, shape.y + shape.height)}
                  width={Math.abs(shape.width)}
                  height={Math.abs(shape.height)}
                  stroke={shape.color}
                  strokeWidth={shape.strokeWidth}
                  cornerRadius={4}
                  listening={false}
                />
              );
            }
            if (shape.kind === "circle") {
              return (
                <Ellipse
                  key={shape.id}
                  // Центр эллипса — середина рамки, а не стартовая точка
                  x={shape.x + shape.width / 2}
                  y={shape.y + shape.height / 2}
                  radiusX={Math.abs(shape.width) / 2}
                  radiusY={Math.abs(shape.height) / 2}
                  stroke={shape.color}
                  strokeWidth={shape.strokeWidth}
                  listening={false}
                />
              );
            }
            return (
              <Arrow
                key={shape.id}
                // Стрелка: линия от старта к текущей точке,
                // наконечник рисуется на конце автоматически
                points={[shape.x, shape.y, shape.x + shape.width, shape.y + shape.height]}
                stroke={shape.color}
                fill={shape.color}
                strokeWidth={shape.strokeWidth}
                pointerLength={10}
                pointerWidth={10}
                listening={false}
              />
            );
          })}
        </Layer>
      </Stage>
    </div>
  );
}
