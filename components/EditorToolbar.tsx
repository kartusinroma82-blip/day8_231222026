// EditorToolbar.tsx — вертикальная панель форматирования текста (Tiptap):
// заголовки, шрифт/стиль, маркер с палитрой, списки, цитата, код,
// вставка изображения на лист. data-export-ignore исключает её из экспорта
import { useState, useRef, useEffect } from "react";
import { type ChangeEvent } from "react"; // ВАЖНО: React.ChangeEvent без импорта
// не компилируется в модульном файле — tsc упадёт (четвёртый случай в проекте)
import { Editor } from "@tiptap/react";
import {
  Bold, Italic, Underline as UnderlineIcon, Highlighter, Eraser,
  Heading1, Heading2, List, ListOrdered, Quote,
  Code as CodeIcon, ImagePlus,
} from "lucide-react";
import { TextStyleControls } from "./TextStyleControls";
import { useNoteStore } from "../store/useNoteStore";

// Пастельная палитра маркера вынесена из компонента — статичный массив
const HIGHLIGHT_COLORS = [
  { name: "Пастельный жёлтый", color: "#fef08a" },
  { name: "Пастельный мятный", color: "#bbf7d0" },
  { name: "Пастельный голубой", color: "#bae6fd" },
  { name: "Пастельный розовый", color: "#fbcfe8" },
];

// Защита от «слона в посудной лавке»: заметка в base64 раздувает JSON
// на диске и в памяти. Лимит условный — подстрой под свои требования
const MAX_IMAGE_SIZE = 5 * 1024 * 1024; // 5 МБ

export function EditorToolbar({ editor }: { editor: Editor }) {
  // Точечный селектор — компонент перерендерится только при замене addImage.
  // Ровно тот стиль, который стоит перенести и в CanvasToolbar
  const addImage = useNoteStore((s) => s.addImage);

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [activeHighlight, setActiveHighlight] = useState(HIGHLIGHT_COLORS[0].color);
  const paletteRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Закрытие палитры по клику вне её. document-листенер —
  // обязательный cleanup при размонтировании, он есть
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (paletteRef.current && !paletteRef.current.contains(e.target as Node)) {
        setPaletteOpen(false);
      }
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // accept="image/*" — лишь подсказка диалогу выбора, не валидация:
    // драг-н-дроп или переименованный файл легко его обойдут
    if (!file.type.startsWith("image/")) return;
    if (file.size > MAX_IMAGE_SIZE) {
      // По-хорошему — тост с сообщением; alert как минимальный вариант
      window.alert("Картинка больше 5 МБ — выберите поменьше или сожмите её.");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        // readAsDataURL -> base64: живёт прямо в JSON заметки.
        // Позиция хардкодная — картинки лягут в одну точку; для MVP ок
        addImage({
          id: crypto.randomUUID(), // secure context: в Tauri ок
          src: reader.result,
          x: 120,
          y: 160,
          width: 300,
        });
      }
    };
    reader.readAsDataURL(file);
    // Сброс value: повторный выбор ТОГО ЖЕ файла снова вызовет onChange
    // (иначе браузер посчитает, что значение не менялось)
    e.target.value = "";
  };

  // «Безопасное» переключение код-блока: если курсор внутри цитаты,
  // сначала поднимаем контент из blockquote, затем создаём код-блок.
  // ВАЖНО: методы цепочки возвращают НОВУЮ цепочку — присваиваем обратно
  const toggleCodeBlockSafe = () => {
    let chain = editor.chain().focus();
    if (editor.isActive("blockquote")) chain = chain.lift("blockquote");
    chain.toggleCodeBlock().run();
  };

  // Зеркально: из код-блока — в цитату. БЫЛО С БАГОМ: вызов
  // chain.toggleCodeBlock() без присваивания терялся, и из код-блока
  // не выходили — цитата «молча» не создавалась
  const toggleBlockquoteSafe = () => {
    let chain = editor.chain().focus();
    if (editor.isActive("codeBlock")) chain = chain.toggleCodeBlock();
    chain.toggleBlockquote().run();
  };

  // Общий стиль кнопок: активная — заливка акцентом, остальное — текст темы
  const btnStyle = (active?: boolean) => ({
    backgroundColor: active ? "var(--accent)" : "transparent",
    color: active ? "#ffffff" : "var(--text-main)",
  });

  return (
    // Фиксированная панель справа по центру. data-export-ignore=true:
    // экспорт (html-to-image) пропустит этот элемент — тулбар не попадёт
    // на PNG/PDF заметки
    <div
      data-export-ignore="true"
      style={{
        backgroundColor: "var(--bg-toolbar)",
        borderColor: "var(--border-color)",
      }}
      className="fixed right-6 top-1/2 -translate-y-1/2 z-40 flex flex-col items-center gap-1 p-1.5 rounded-2xl border shadow-lg backdrop-blur-sm"
    >
      {/* Управление шрифтом/размером — отдельный компонент */}
      <TextStyleControls editor={editor} />

      <div style={{ backgroundColor: "var(--border-color)" }} className="h-px w-6 my-1" />

      {/* Заголовки: isActive({level}) определяет подсветку кнопки */}
      <button
        type="button"
        onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
        style={btnStyle(editor.isActive("heading", { level: 1 }))}
        title="Заголовок 1 (Ctrl+Alt+1)"
        aria-label="Заголовок 1"
        aria-pressed={editor.isActive("heading", { level: 1 })}
        className="p-2 rounded-lg hover:opacity-80 cursor-pointer"
      >
        <Heading1 size={17} />
      </button>

      <button
        type="button"
        onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
        style={btnStyle(editor.isActive("heading", { level: 2 }))}
        title="Заголовок 2 (Ctrl+Alt+2)"
        aria-label="Заголовок 2"
        aria-pressed={editor.isActive("heading", { level: 2 })}
        className="p-2 rounded-lg hover:opacity-80 cursor-pointer"
      >
        <Heading2 size={17} />
      </button>

      <div style={{ backgroundColor: "var(--border-color)" }} className="h-px w-6 my-1" />

      {/* Инлайн-форматирование: жирный / курсив / подчёркнутый */}
      <button
        type="button"
        onClick={() => editor.chain().focus().toggleBold().run()}
        style={btnStyle(editor.isActive("bold"))}
        title="Жирный (Ctrl+B)"
        aria-label="Жирный"
        aria-pressed={editor.isActive("bold")}
        className="p-2 rounded-lg hover:opacity-80 cursor-pointer"
      >
        <Bold size={17} />
      </button>

      <button
        type="button"
        onClick={() => editor.chain().focus().toggleItalic().run()}
        style={btnStyle(editor.isActive("italic"))}
        title="Курсив (Ctrl+I)"
        aria-label="Курсив"
        aria-pressed={editor.isActive("italic")}
        className="p-2 rounded-lg hover:opacity-80 cursor-pointer"
      >
        <Italic size={17} />
      </button>

      <button
        type="button"
        onClick={() => editor.chain().focus().toggleUnderline().run()}
        style={btnStyle(editor.isActive("underline"))}
        title="Подчёркнутый (Ctrl+U)"
        aria-label="Подчёркнутый"
        aria-pressed={editor.isActive("underline")}
        className="p-2 rounded-lg hover:opacity-80 cursor-pointer"
      >
        <UnderlineIcon size={17} />
      </button>

      {/* Маркер с индикатором выбранного цвета и раскрывающейся палитрой.
          Обёртка relative — якорь для absolute-палитры слева (right-full) */}
      <div className="relative" ref={paletteRef}>
        <button
          type="button"
          onClick={() => setPaletteOpen((p) => !p)}
          title="Выделить маркером"
          aria-label="Выделить маркером"
          aria-expanded={paletteOpen}
          style={btnStyle(editor.isActive("highlight"))}
          className="p-2 rounded-lg hover:opacity-80 cursor-pointer flex flex-col items-center justify-center"
        >
          <Highlighter size={16} />
          {/* Индикатор активного цвета под иконкой */}
          <span
            className="w-4 h-1 rounded-full mt-0.5 border border-black/15"
            style={{ backgroundColor: activeHighlight }}
          />
        </button>

        {paletteOpen && (
          <div
            style={{
              backgroundColor: "var(--bg-toolbar)",
              borderColor: "var(--border-color)",
            }}
            className="absolute right-full top-0 mr-2 p-2 rounded-xl border shadow-lg z-50 flex items-center gap-2"
          >
            {HIGHLIGHT_COLORS.map((item) => (
              <button
                key={item.color}
                type="button"
                title={item.name}
                aria-label={item.name}
                onClick={() => {
                  setActiveHighlight(item.color);
                  // toggleHighlight: повторный клик по тому же цвету
                  // снимет выделение — стандартное поведение Tiptap
                  editor.chain().focus().toggleHighlight({ color: item.color }).run();
                  setPaletteOpen(false);
                }}
                style={{ backgroundColor: item.color }}
                className="w-6 h-6 rounded-full border border-black/20 hover:scale-110 transition-transform cursor-pointer"
              />
            ))}
          </div>
        )}
      </div>

      {/* Ластик: снимает ВСЕ инлайн-метки (bold, italic, highlight...) */}
      <button
        type="button"
        onClick={() => editor.chain().focus().unsetAllMarks().run()}
        style={btnStyle(false)}
        title="Очистить форматирование"
        aria-label="Очистить форматирование"
        className="p-2 rounded-lg hover:opacity-80 cursor-pointer"
      >
        <Eraser size={17} />
      </button>

      <div style={{ backgroundColor: "var(--border-color)" }} className="h-px w-6 my-1" />

      {/* Списки и блоки. «Безопасные» переключатели не дают вложить
          цитату в код-блок и наоборот: сначала выводим контент наружу */}
      <button
        type="button"
        onClick={() => editor.chain().focus().toggleBulletList().run()}
        style={btnStyle(editor.isActive("bulletList"))}
        title="Маркированный список"
        aria-label="Маркированный список"
        aria-pressed={editor.isActive("bulletList")}
        className="p-2 rounded-lg hover:opacity-80 cursor-pointer"
      >
        <List size={17} />
      </button>

      <button
        type="button"
        onClick={() => editor.chain().focus().toggleOrderedList().run()}
        style={btnStyle(editor.isActive("orderedList"))}
        title="Нумерованный список"
        aria-label="Нумерованный список"
        aria-pressed={editor.isActive("orderedList")}
        className="p-2 rounded-lg hover:opacity-80 cursor-pointer"
      >
        <ListOrdered size={17} />
      </button>

      <button
        type="button"
        onClick={toggleBlockquoteSafe}
        style={btnStyle(editor.isActive("blockquote"))}
        title="Цитата"
        aria-label="Цитата"
        aria-pressed={editor.isActive("blockquote")}
        className="p-2 rounded-lg hover:opacity-80 cursor-pointer"
      >
        <Quote size={17} />
      </button>

      <button
        type="button"
        onClick={toggleCodeBlockSafe}
        style={btnStyle(editor.isActive("codeBlock"))}
        title="Блок кода"
        aria-label="Блок кода"
        aria-pressed={editor.isActive("codeBlock")}
        className="p-2 rounded-lg hover:opacity-80 cursor-pointer"
      >
        <CodeIcon size={17} />
      </button>

      <div style={{ backgroundColor: "var(--border-color)" }} className="h-px w-6 my-1" />

      {/* Вставка изображения: клик открывает скрытый file-input */}
      <button
        type="button"
        onClick={() => fileInputRef.current?.click()}
        style={btnStyle(false)}
        title="Вставить картинку на лист"
        aria-label="Вставить картинку на лист"
        className="p-2 rounded-lg hover:opacity-80 cursor-pointer"
      >
        <ImagePlus size={17} />
      </button>
      {/* Скрытый input: по клику кнопки открывается выбор файла */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileUpload}
        className="hidden"
      />
    </div>
  );
}
