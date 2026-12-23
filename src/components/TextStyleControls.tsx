// TextStyleControls.tsx — блок управления шрифтом и цветом текста
// (внутри EditorToolbar): выбор Google Fonts, цвет символов из палитры
// или произвольный, сброс цвета.
//
// ГЛАВНОЕ в этом файле — useEditorState: состояние редактора (активный
// шрифт, цвет выделения) подписано на транзакции Tiptap. Без этого
// currentFont/activeColor вычислялись бы один раз на рендер и «врали»:
// выделяешь красный текст — свотч показывает последний выбранный цвет,
// курсор на шрифте Lora — кнопка не подсвечена.
import { useState, useRef, useEffect } from "react";
import { Editor, useEditorState } from "@tiptap/react";
import { Baseline, Type, RotateCcw } from "lucide-react";

// Палитра быстрых цветов текста (вынесена из компонента — статичный массив)
const TEXT_COLORS = [
  { name: "Синий", color: "#2563eb" },
  { name: "Красный", color: "#dc2626" },
  { name: "Изумрудный", color: "#059669" },
  { name: "Фиолетовый", color: "#7c3aed" },
  { name: "Оранжевый", color: "#ea580c" },
  { name: "Голубой", color: "#0284c7" },
  { name: "Розовый", color: "#db2777" },
  { name: "Серый", color: "#6b7280" },
];

// Шрифты: value — то, что уйдёт в setFontFamily (CSS font-family).
// Пустая строка означает «по умолчанию» -> unsetFontFamily().
//
// ВАЖНО про загрузку: эти шрифты должны быть реально доступны приложению.
// В офлайн-приложении Tauri ссылка на fonts.googleapis.com ненадёжна —
// нет сети, нет шрифта, браузер молча откатится на фолбэк. Надёжный путь —
// пакеты @fontsource/inter, @fontsource/lora и т.п. (шрифты в бандле),
// тогда «Google Fonts» в тултипе останется как происхождение, но работать
// будет офлайн
const GOOGLE_FONTS = [
  { name: "По умолчанию", value: "" },
  { name: "Inter (Современный)", value: "'Inter', sans-serif" },
  { name: "Montserrat (Геометричный)", value: "'Montserrat', sans-serif" },
  { name: "Lora (Книжный)", value: "'Lora', serif" },
  { name: "Playfair Display (Классика)", value: "'Playfair Display', serif" },
  { name: "JetBrains Mono (Код)", value: "'JetBrains Mono', monospace" },
  { name: "Caveat (Рукописный)", value: "'Caveat', cursive" },
];

export function TextStyleControls({ editor }: { editor: Editor }) {
  // Открытость двух дропдаунов — локальное состояние компонента.
  // При открытии одного закрываем второй, чтобы не висели оба сразу
  const [fontOpen, setFontOpen] = useState(false);
  const [colorOpen, setColorOpen] = useState(false);

  const fontRef = useRef<HTMLDivElement>(null);
  const colorRef = useRef<HTMLDivElement>(null);

  // Закрытие дропдаунов по клику вне их. document-листенер +
  // обязательный cleanup при размонтировании. (Третья копия этого
  // паттерна в проекте — напрашивается в хук useClickOutside)
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (fontRef.current && !fontRef.current.contains(e.target as Node)) {
        setFontOpen(false);
      }
      if (colorRef.current && !colorRef.current.contains(e.target as Node)) {
        setColorOpen(false);
      }
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  // РЕАКТИВНОЕ состояние редактора: селектор пересчитывается на каждую
  // транзакцию Tiptap (движение курсора, выделение, смена атрибутов),
  // и компонент честно перерисовывается с актуальными значениями.
  //
  // Было: editor.getAttributes("textStyle").fontFamily — вычислялось
  // во время рендера, а ре-рендер при смене курсора не происходил:
  // подсветка активного шрифта и цвет свотча «застывали»
  const { currentFont, activeColor } = useEditorState({
    editor,
    selector: ({ editor }) => ({
      // Активный шрифт выделения; "" — не задан / по умолчанию
      currentFont: editor.getAttributes("textStyle").fontFamily || "",
      // РЕАЛЬНЫЙ цвет выделения из редактора — источник истины один:
      // сам редактор. Локальный useState для цвета больше не нужен,
      // свотч показывает то, что действительно применено
      activeColor: editor.getAttributes("textStyle").color || "#000000",
    }),
  });

  return (
    <>
      {/* Выбор шрифта. Кнопка-триггер подсвечена, если шрифт задан */}
      <div className="relative" ref={fontRef}>
        <button
          type="button"
          onClick={() => {
            setFontOpen((p) => !p);
            setColorOpen(false); // не держим оба дропдауна открытыми
          }}
          title="Выбрать шрифт Google Fonts"
          aria-label="Выбрать шрифт"
          aria-expanded={fontOpen}
          style={{
            backgroundColor: currentFont ? "var(--accent)" : "transparent",
            color: currentFont ? "#ffffff" : "var(--text-main)",
          }}
          className="p-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer flex items-center justify-center"
        >
          <Type size={17} />
        </button>

        {fontOpen && (
          <div
            style={{
              backgroundColor: "var(--bg-toolbar)",
              borderColor: "var(--border-color)",
            }}
            className="absolute right-full top-0 mr-2 w-56 p-1.5 rounded-xl border shadow-lg z-50 flex flex-col gap-0.5"
          >
            {GOOGLE_FONTS.map((font) => {
              // Сравнение с активным шрифтом редактора —
              // «По умолчанию» выделяется, когда fontFamily пуст
              const selected = currentFont === font.value;
              return (
                <button
                  key={font.name}
                  type="button"
                  onClick={() => {
                    if (font.value) {
                      // Задаём шрифт на выделение/каретку.
                      // Методы цепочки возвращают НОВУЮ цепочку — здесь
                      // все вызовы сцеплены, присваивание не требуется
                      editor.chain().focus().setFontFamily(font.value).run();
                    } else {
                      editor.chain().focus().unsetFontFamily().run();
                    }
                    setFontOpen(false);
                  }}
                  // fontFamily в пункте меню — превью шрифта «в лицо»:
                  // пункты показываются тем шрифтом, что выберут
                  style={{
                    fontFamily: font.value || "inherit",
                    backgroundColor: selected ? "var(--accent)" : "transparent",
                    color: selected ? "#ffffff" : "var(--text-main)",
                  }}
                  className="text-left px-2.5 py-1.5 rounded-lg text-sm transition-colors cursor-pointer"
                >
                  {font.name}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Цвет символов: свотч под иконкой показывает АКТУАЛЬНЫЙ цвет
          выделения (из useEditorState), а не последний выбранный */}
      <div className="relative" ref={colorRef}>
        <button
          type="button"
          onClick={() => {
            setColorOpen((p) => !p);
            setFontOpen(false);
          }}
          title="Цвет текста"
          aria-label="Цвет текста"
          aria-expanded={colorOpen}
          style={{ color: "var(--text-main)" }}
          className="p-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer flex flex-col items-center justify-center"
        >
          <Baseline size={16} />
          <span
            className="w-4 h-1 rounded-full mt-0.5"
            style={{ backgroundColor: activeColor }}
          />
        </button>

        {colorOpen && (
          <div
            style={{
              backgroundColor: "var(--bg-toolbar)",
              borderColor: "var(--border-color)",
            }}
            className="absolute right-full top-0 mr-2 p-2.5 rounded-xl border shadow-lg z-50 w-44"
          >
            {/* Быстрые цвета сеткой 4x2 */}
            <div className="grid grid-cols-4 gap-2 mb-2">
              {TEXT_COLORS.map((item) => (
                <button
                  key={item.color}
                  type="button"
                  title={item.name}
                  aria-label={item.name}
                  aria-pressed={activeColor === item.color}
                  onClick={() => {
                    editor.chain().focus().setColor(item.color).run();
                    setColorOpen(false);
                  }}
                  style={{ backgroundColor: item.color }}
                  className="w-6 h-6 rounded-full border border-black/15 hover:scale-110 transition-transform cursor-pointer"
                />
              ))}
            </div>

            {/* Сброс + произвольный цвет */}
            <div className="flex items-center justify-between pt-1.5 border-t border-black/10 dark:border-white/10 text-xs">
              <button
                type="button"
                aria-label="Сбросить цвет текста"
                onClick={() => {
                  editor.chain().focus().unsetColor().run();
                  setColorOpen(false);
                }}
                style={{ color: "var(--text-main)" }}
                className="flex items-center gap-1 px-1.5 py-1 rounded hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <RotateCcw size={12} />
                <span>Сброс</span>
              </button>

              {/* Системный пикер произвольного цвета. value читаем из
                  редактора (activeColor) — согласовано со свотчем */}
              <input
                type="color"
                value={activeColor}
                title="Любой цвет"
                aria-label="Любой цвет"
                onChange={(e) => {
                  editor.chain().focus().setColor(e.target.value).run();
                }}
                className="w-5 h-5 border-0 bg-transparent cursor-pointer"
              />
            </div>
          </div>
        )}
      </div>
    </>
  );
}
