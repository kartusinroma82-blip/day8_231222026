// App.tsx — корневой компонент: шапка редактора (название, инструменты,
// темы, экспорт), лист конспекта со всеми слоями и автосохранение.
// Три экрана-состояния управляются сторами: screen === "home" —
// библиотека, иначе — редактор активной заметки
import { useEffect, useRef } from "react";
import {
  Type,
  PenTool,
  Shapes,
  StickyNote,
  Sun,
  Moon,
  BookOpen,
  ArrowLeft,
} from "lucide-react";
import { useNoteStore, ThemeMode, ToolMode } from "./store/useNoteStore";
import { useLibraryStore } from "./store/useLibraryStore";
import { useSyncStore } from "./store/useSyncStore";
import { LibraryHome } from "./components/LibraryHome";
import { TextEditor } from "./components/TextEditor";
import { DrawingLayer } from "./components/DrawingLayer";
import { CanvasToolbar } from "./components/CanvasToolbar";
import { FloatingImagesLayer } from "./components/FloatingImagesLayer";
import { StickersLayer } from "./components/StickersLayer";
import { StickerToolbar } from "./components/StickerToolbar";
import { FileExportMenu } from "./components/FileExportMenu";
import { PageNavigator } from "./components/PageNavigator";
import "./App.css";

export default function App() {
  const {
    title,
    theme,
    activeTool,
    pages,
    currentPageIndex,
    setTitle,
    setTheme,
    setActiveTool,
    exportNoteData,
  } = useNoteStore();

  const {
    screen,
    activeNoteId,
    initLibrary,
    saveNoteContent,
    goHome,
  } = useLibraryStore();

  const { initAuth, pushSingleNote } = useSyncStore();
  // Ссылка на лист — нужна FileExportMenu для снятия области экспорта
  const sheetRef = useRef<HTMLDivElement>(null);

  // Инициализация при старте: сначала библиотека (диск), потом авторизация
  // (auth-файл + автосинхронизация). Цепочка then: initAuth зависит от того,
  // что индекс уже прочитан — иначе syncNow merged бы по пустой библиотеке
  useEffect(() => {
    initLibrary().then(() => {
      initAuth();
    });
  }, [initLibrary, initAuth]);

  // АВТОСОХРАНЕНИЕ с дебаунсом 1 секунда: любой ввод (текст, название,
  // штрихи, стикеры, смена темы/страниц) перезапускает таймер —
  // сохранение происходит после паузы, а не на каждый символ.
  // Cleanup при размонтировании/новом срабатывании отменяет прежний таймер
  useEffect(() => {
    if (screen !== "editor" || !activeNoteId) return;
    const timer = setTimeout(async () => {
      const json = exportNoteData();
      await saveNoteContent(activeNoteId, title, pages.length, json);
      // Push в облако сразу после локального сохранения (если подключено).
      // NOTE: не await между ними нет — pushSingleNote вызывается
      // последовательно, но его ошибка не роняет поток: она обработана
      // внутри стора (status: "error" в виджете)
      await pushSingleNote(activeNoteId, json);
    }, 1000);
    return () => clearTimeout(timer);
    // pages в зависимостях — это ИСКУССТВЕННО: любой ввод создаёт новый
    // массив pages (patchCurrent), что и триггерит дебаунс. exportNoteData
    // — стабильная ссылка из стора, но включена для честности lint-правил
  }, [
    screen,
    activeNoteId,
    title,
    theme,
    pages,
    saveNoteContent,
    exportNoteData,
    pushSingleNote,
  ]);

  // Кнопка «В меню»: внеочередное сохранение + выгрузка в облако,
  // затем переход на домашний экран. Без ожидания таймера —
  // иначе последний недобейсенченный ввод пропал бы
  const handleBackToMenu = async () => {
    if (activeNoteId) {
      const json = exportNoteData();
      await saveNoteContent(activeNoteId, title, pages.length, json);
      await pushSingleNote(activeNoteId, json);
    }
    goHome();
  };

  // Библиотека — отдельный экран, редактор не монтируется вовсе
  if (screen === "home") {
    return <LibraryHome />;
  }

  // Описания инструментов и тем — конфигурация рендера кнопок
  const tools: { id: ToolMode; label: string; icon: React.ReactNode }[] = [
    { id: "text", label: "Текст", icon: <Type size={18} /> },
    { id: "draw", label: "Кисть", icon: <PenTool size={18} /> },
    { id: "shape", label: "Фигуры", icon: <Shapes size={18} /> },
    { id: "sticker", label: "Стикер", icon: <StickyNote size={18} /> },
  ];

  const themes: { id: ThemeMode; label: string; icon: React.ReactNode }[] = [
    { id: "light", label: "Светлая", icon: <Sun size={16} /> },
    { id: "sepia", label: "Сепия", icon: <BookOpen size={16} /> },
    { id: "dark", label: "Тёмная", icon: <Moon size={16} /> },
  ];

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden">
      {/* Шапка: кнопка выхода, название, переключатель инструментов,
          меню экспорта и темы */}
      <header
        style={{
          backgroundColor: "var(--bg-toolbar)",
          borderColor: "var(--border-color)",
        }}
        className="h-14 border-b px-4 flex items-center justify-between shrink-0 transition-colors"
      >
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleBackToMenu}
            title="Сохранить и вернуться в библиотеку"
            aria-label="Сохранить и вернуться в библиотеку"
            style={{
              borderColor: "var(--border-color)",
              color: "var(--text-main)",
            }}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <ArrowLeft size={15} />
            <span>В меню</span>
          </button>

          {/* Название конспекта: прозрачный инпут в роли заголовка,
              нижняя рамка появляется только в фокусе */}
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            aria-label="Название конспекта"
            className="bg-transparent font-semibold text-base outline-none border-b border-transparent focus:border-blue-500 px-1"
            placeholder="Название конспекта..."
          />
        </div>

        {/* Переключатель инструментов: активный — заливка акцентом */}
        <div
          style={{ borderColor: "var(--border-color)" }}
          className="flex items-center gap-1 p-1 rounded-lg border"
        >
          {tools.map((tool) => {
            const isActive = activeTool === tool.id;
            return (
              <button
                key={tool.id}
                onClick={() => setActiveTool(tool.id)}
                title={tool.label}
                aria-pressed={isActive}
                style={{
                  backgroundColor: isActive ? "var(--accent)" : "transparent",
                  color: isActive ? "#ffffff" : "var(--text-main)",
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium transition-colors cursor-pointer"
              >
                {tool.icon}
                <span>{tool.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {/* Экспорт: нужен sheetRef — снимает область листа */}
          <FileExportMenu sheetRef={sheetRef} />

          {/* Переключатель тем: светлая / сепия / тёмная.
              NOTE: setTheme — единственный источник правды темы,
              он же ставит data-theme на <html> (см. useNoteStore) */}
          <div
            style={{ borderColor: "var(--border-color)" }}
            className="flex items-center gap-1 p-1 rounded-lg border"
          >
            {themes.map((t) => {
              const isActive = theme === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setTheme(t.id)}
                  title={t.label}
                  aria-label={`Тема: ${t.label}`}
                  aria-pressed={isActive}
                  style={{
                    backgroundColor: isActive ? "var(--accent)" : "transparent",
                    color: isActive ? "#ffffff" : "var(--text-muted)",
                  }}
                  className="p-1.5 rounded-md transition-colors cursor-pointer"
                >
                  {t.icon}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Основная область: скроллится сама, лист фиксированного размера
          820x1120 по центру. pb-28 — место под нижние тулбары,
          чтобы контент не уходил под них */}
      <main className="flex-1 overflow-auto p-12 pb-28 flex justify-center">
        <div
          ref={sheetRef}
          style={{
            backgroundColor: "var(--bg-sheet)",
            borderColor: "var(--border-color)",
          }}
          className="w-[820px] h-[1120px] shrink-0 rounded-2xl shadow-sm px-16 py-14 relative transition-colors"
        >
          {/* Слои листа, снизу вверх:
              TextEditor — текст (прозрачный для мыши контейнер,
                клики возвращены только блокам контента);
              DrawingLayer — Konva-холст штрихов и фигур;
              FloatingImagesLayer — перетаскиваемые картинки;
              StickersLayer — перетаскиваемые стикеры (поверх всего) */}
          <TextEditor />
          <DrawingLayer />
          <FloatingImagesLayer />
          <StickersLayer />

          {/* Порядковый номер страницы: pointer-events-none —
              не мешает кликам, select-none — не выделяется */}
          <div
            style={{ color: "var(--text-muted)" }}
            className="absolute bottom-5 right-8 text-xs opacity-60 pointer-events-none select-none"
          >
            {currentPageIndex + 1} / {pages.length}
          </div>
        </div>
      </main>

      {/* Нижняя навигация и тулбары режимов: фиксированные плашки
          поверх main, монтируются всегда — видимость управляют
          сами компоненты через activeTool */}
      <PageNavigator />
      <CanvasToolbar />
      <StickerToolbar />
    </div>
  );
}
