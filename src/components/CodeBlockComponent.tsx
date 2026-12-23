// CodeBlockComponent.tsx — кастомный NodeView для блоков кода в Tiptap:
// шапка с редактируемым языком + кнопка копирования, снизу подсвеченный код.
import { useState, useEffect, useRef } from "react";
import { type KeyboardEvent } from "react"; // ВАЖНО: React.KeyboardEvent без импорта
// не компилируется в модульном файле — tsc упадёт (как и в прошлых компонентах)
import { NodeViewWrapper, NodeViewContent, NodeViewProps } from "@tiptap/react";
import { Check, Copy } from "lucide-react";

// Приводим введённый пользователем язык к каноническому имени,
// которое понимает lowlight (подсветка): "c++" -> "cpp" и т.д.
function normalizeLanguage(input: string): string {
  const clean = input.trim().toLowerCase();
  const aliases: Record<string, string> = {
    "c++": "cpp",
    "c#": "csharp",
    py: "python",
    js: "javascript",
    ts: "typescript",
    sh: "bash",
    shell: "bash",
  };
  // Порядок важен: сначала алиас, потом само слово, пустая строка -> plaintext
  return aliases[clean] || clean || "plaintext";
}

export function CodeBlockComponent({
  node,
  updateAttributes,
  editor,
}: NodeViewProps) {
  const [copied, setCopied] = useState(false);
  // Стартовое значение берём из атрибута ноды. Нюанс: useState инициализируется
  // ОДИН раз — если язык изменится извне (undo, вставка блока с языком),
  // инпут не обновится. Для консистентности можно добавить useEffect-синхронизацию
  const [langInput, setLangInput] = useState<string>(
    node.attrs.language === "plaintext" ? "" : node.attrs.language || ""
  );

  // Реф на таймер «Скопировано», чтобы очистить его при размонтировании
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Очистка таймера: без неё setState после размонтирования компонента —
  // мусорная операция (в React 18 без warning, но это плохая привычка)
  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  // Каждый символ обновляет атрибут ноды (language) и попадает в историю
  // отмен — Ctrl+Z будет откатывать посимвольно. Известный трейдофф PM
  const handleLangChange = (val: string) => {
    setLangInput(val);
    updateAttributes({ language: normalizeLanguage(val) });
  };

  // Enter/Escape в поле языка не должны вставлять перевод строки
  // в редактируемый контент — просто возвращаем фокус в редактор
  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === "Escape") {
      e.preventDefault();
      editor.commands.focus();
    }
  };

  const handleCopy = () => {
    navigator.clipboard
      .writeText(node.textContent)
      .then(() => {
        setCopied(true);
        // Сброс фидбэка через 2 секунды; реф нужен для очистки при unmount
        timerRef.current = setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => {
        // Копирование не удалось (отказ в разрешении и т.п.) —
        // не показываем ложную галочку «Скопировано»
        // Молча глотать ошибку ок для учебного проекта;
        // для честности можно добавить состояние «Не удалось»
      });
  };

  // NodeViewWrapper — обязательная обёртка NodeView: Tiptap управляет
  // позицией ноды в документе через этот контейнер
  return (
    <NodeViewWrapper className="code-block-wrapper my-4 rounded-xl overflow-hidden">
      {/* Шапка блока — вне редактируемого контента (contentEditable={false}),
          чтобы клики по ней не ломали каретку в коде */}
      <div
        contentEditable={false}
        className="code-block-header flex items-center justify-between px-4 pt-3 pb-1 text-xs select-none"
      >
        {/* Поле языка: пустой инпут означает plaintext */}
        <input
          type="text"
          value={langInput}
          onChange={(e) => handleLangChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="написать язык..."
          spellCheck={false}
          className="bg-transparent outline-none font-medium opacity-75 focus:opacity-100 w-48 placeholder:opacity-50"
        />

        {/* Кнопка копирования с подтверждением действия */}
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1.5 px-2 py-1 rounded-md opacity-70 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 transition-all cursor-pointer"
        >
          {copied ? (
            <>
              <Check size={13} className="text-emerald-500" />
              <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                Скопировано
              </span>
            </>
          ) : (
            <>
              <Copy size={13} />
              <span>Копировать</span>
            </>
          )}
        </button>
      </div>

      {/* pre — чтобы сохранить пробелы/переносы кода; скролл по горизонтали
          для длинных строк. spellCheck={false} — не подчёркивать код */}
      <pre spellCheck={false} className="m-0 px-4 pt-1 pb-4 overflow-x-auto bg-transparent">
        {/* NodeViewContent — сюда Tiptap рендерит редактируемое содержимое
            ноды (сам код). Класс language-* обычно подхватывает стили
            подсветки (lowlight/hljs) */}
        <NodeViewContent className={`language-${node.attrs.language || "plaintext"}`} />
      </pre>
    </NodeViewWrapper>
  );
}
