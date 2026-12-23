// FileExportMenu.tsx — меню «Файл»: сохранение/открытие проекта (JSON),
// экспорт листов в PNG (по одному файлу на страницу) и в PDF.
// Работает через нативные диалоги и fs из Tauri
import { useState, useRef, useEffect } from "react";
import type { RefObject } from "react"; // ВАЖНО: React.RefObject без импорта
// не компилируется в модульном файле — tsc упадёт (пятый случай в проекте)
import { toPng } from "html-to-image";
import { jsPDF } from "jspdf";
import { save, open as openDialog } from "@tauri-apps/plugin-dialog";
import { writeTextFile, readTextFile, writeFile } from "@tauri-apps/plugin-fs";
import {
  Download, FolderOpen, FileImage, FileText, Save, ChevronDown,
} from "lucide-react";
import { useNoteStore } from "../store/useNoteStore";

interface FileExportMenuProps {
  // Реф на DOM-узел «листа» заметки — его мы и рендерим в картинку.
  // null в дженерике: до монтирования рефа узла ещё нет
  sheetRef: RefObject<HTMLDivElement | null>;
}

// dataURL -> байты: плагин fs принимает Uint8Array, а html-to-image
// отдаёт строку "data:image/png;base64,...". Раскодируем вручную
function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(",")[1];
  const binary = atob(base64); // base64 -> бинарная строка
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

// Пауза после goToPage: даём React перерисовать DOM, прежде чем
// снимать скриншот. Значение эмпирическое — при тяжёлых страницах
// может не хватить (гонка «render -> snapshot»)
const RENDER_SETTLE_MS = 120;

const waitFrame = () =>
  new Promise<void>((resolve) => setTimeout(resolve, RENDER_SETTLE_MS));

export function FileExportMenu({ sheetRef }: FileExportMenuProps) {
  const {
    title, pages, currentPageIndex, goToPage, exportNoteData, importNoteData,
  } = useNoteStore();

  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false); // блокирует кнопку на время экспорта
  const menuRef = useRef<HTMLDivElement>(null);

  // Закрытие меню по клику вовне + обязательный cleanup листенера
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  // Безопасное имя файла: запрещённые в ФС символы заменяем подчёркиванием
  const safeFileName = (title.trim() || "конспект").replace(/[\\/:*?"<>|]/g, "_");

  const handleSaveJson = async () => {
    setOpen(false);
    const filePath = await save({
      defaultPath: `${safeFileName}.json`,
      filters: [{ name: "Конспект Smart Notes", extensions: ["json"] }],
    });
    if (!filePath) return; // пользователь отменил диалог

    try {
      await writeTextFile(filePath, exportNoteData());
    } catch (err) {
      // Необработанный отказ = молчание для пользователя; сообщаем явно
      window.alert(`Не удалось сохранить файл: ${err}`);
    }
  };

  const handleOpenJson = async () => {
    setOpen(false);
    const selected = await openDialog({
      multiple: false,
      filters: [{ name: "Конспект Smart Notes", extensions: ["json"] }],
    });
    if (!selected || typeof selected !== "string") return;

    const raw = await readTextFile(selected);
    // ВАЖНО: в стор приходит сырой файл без проверки — битый/чужой JSON
    // уронит приложение. Валидацию JSON.parse лучше сделать в самом сторе
    importNoteData(raw);
  };

  // Снимок текущего листа в PNG. filter вырезает элементы
  // с data-export-ignore="true" (тулбары, меню) из картинки
  const renderCurrentSheet = async () => {
    if (!sheetRef.current) return null;
    return await toPng(sheetRef.current, {
      pixelRatio: 2, // x2 — запас чёткости для печати
      cacheBust: true,
      filter: (node) => {
        if (node instanceof HTMLElement && node.dataset.exportIgnore === "true") {
          return false;
        }
        return true;
      },
    });
  };

  const handleExportPng = async () => {
    setOpen(false);

    // Одна страница: сохраняем одним файлом через диалог «Сохранить как»
    if (pages.length === 1) {
      const filePath = await save({
        defaultPath: `${safeFileName}.png`,
        filters: [{ name: "Изображение PNG", extensions: ["png"] }],
      });
      if (!filePath) return;

      try {
        setBusy(true);
        const dataUrl = await renderCurrentSheet();
        if (!dataUrl) return;
        await writeFile(filePath, dataUrlToUint8Array(dataUrl));
      } catch (err) {
        window.alert(`Не удалось сохранить PNG: ${err}`);
      } finally {
        setBusy(false);
      }
      return;
    }

    // Много страниц: просим ПАПКУ и раскладываем файлы постранично
    const folderPath = await openDialog({
      directory: true,
      multiple: false,
      title: "Выберите папку для сохранения страниц PNG",
    });
    if (!folderPath || typeof folderPath !== "string") return;

    const initialIndex = currentPageIndex;
    try {
      setBusy(true);
      for (let i = 0; i < pages.length; i++) {
        goToPage(i);          // переключаем страницу в живом UI
        await waitFrame();    // ждём перерисовку (см. комментарий к RENDER_SETTLE_MS)
        const dataUrl = await renderCurrentSheet();
        if (dataUrl) {
          // БЫЛО С БАГОМ: жёсткий "\\" ломает сборку пути на Linux/macOS.
          // Выбираем разделитель по факту: если в пути есть обратный слэш —
          // это Windows, иначе универсальный прямой
          const sep = folderPath.includes("\\") ? "\\" : "/";
          const fullPath = `${folderPath}${sep}${safeFileName}_стр_${i + 1}.png`;
          await writeFile(fullPath, dataUrlToUint8Array(dataUrl));
        }
      }
    } catch (err) {
      window.alert(`Ошибка при экспорте PNG: ${err}`);
    } finally {
      // Возвращаем пользователя на страницу, где он был до экспорта
      goToPage(initialIndex);
      setBusy(false);
    }
  };

  const handleExportPdf = async () => {
    setOpen(false);
    const filePath = await save({
      defaultPath: `${safeFileName}.pdf`,
      filters: [{ name: "Документ PDF", extensions: ["pdf"] }],
    });
    if (!filePath) return;

    const initialIndex = currentPageIndex;
    try {
      setBusy(true);
      if (!sheetRef.current) return;

      // Формат страницы PDF = реальные пропорции листа на экране.
      // Нюанс: берётся размер ТЕКУЩЕГО листа — если страницы когда-нибудь
      // станут разными, для каждой понадобится свой format
      const width = sheetRef.current.offsetWidth;
      const height = sheetRef.current.offsetHeight;

      const pdf = new jsPDF({
        orientation: width > height ? "landscape" : "portrait",
        unit: "px",
        format: [width, height],
      });

      for (let i = 0; i < pages.length; i++) {
        goToPage(i);
        await waitFrame();
        const dataUrl = await renderCurrentSheet();
        if (!dataUrl) continue;

        // Первая страница создаётся конструктором, остальные — addPage
        if (i > 0) {
          pdf.addPage([width, height]);
        }
        pdf.addImage(dataUrl, "PNG", 0, 0, width, height);
      }

      const pdfBytes = new Uint8Array(pdf.output("arraybuffer"));
      await writeFile(filePath, pdfBytes);
    } catch (err) {
      window.alert(`Не удалось сохранить PDF: ${err}`);
    } finally {
      goToPage(initialIndex);
      setBusy(false);
    }
  };

  return (
    <div className="relative" ref={menuRef}>
      {/* Кнопка-триггер меню; на время экспорта показывает статус */}
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        style={{
          borderColor: "var(--border-color)",
          color: "var(--text-main)",
        }}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
      >
        <Download size={15} />
        <span>{busy ? "Экспорт страниц..." : "Файл"}</span>
        <ChevronDown size={13} className="opacity-70" />
      </button>

      {/* Выпадающее меню пунктов. Пока busy — кнопки остаются активными:
          стоит либо скрывать меню, либо ставить disabled на пункты,
          чтобы не запустить второй экспорт поверх первого */}
      {open && (
        <div
          style={{
            backgroundColor: "var(--bg-toolbar)",
            borderColor: "var(--border-color)",
            color: "var(--text-main)",
          }}
          className="absolute right-0 top-full mt-1.5 w-56 p-1.5 rounded-xl border shadow-lg z-50 flex flex-col gap-0.5 text-xs"
        >
          <button
            type="button"
            onClick={handleSaveJson}
            className="flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left cursor-pointer"
          >
            <Save size={15} className="text-blue-500" />
            <span>Сохранить проект (.json)</span>
          </button>

          <button
            type="button"
            onClick={handleOpenJson}
            className="flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left cursor-pointer"
          >
            <FolderOpen size={15} className="text-amber-500" />
            <span>Открыть проект (.json)</span>
          </button>

          <div
            style={{ backgroundColor: "var(--border-color)" }}
            className="h-px my-1"
          />

          <button
            type="button"
            onClick={handleExportPng}
            className="flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left cursor-pointer"
          >
            <FileImage size={15} className="text-emerald-500" />
            <span>
              {pages.length > 1
                ? `Экспорт в PNG (${pages.length} стр.)`
                : "Экспорт в PNG"}
            </span>
          </button>

          <button
            type="button"
            onClick={handleExportPdf}
            className="flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left cursor-pointer"
          >
            <FileText size={15} className="text-rose-500" />
            <span>
              {pages.length > 1
                ? `Экспорт в PDF (\${pages.length} стр.)`
                : "Экспорт в PDF"}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
