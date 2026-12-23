// LibraryHome.tsx — стартовый экран библиотеки: поиск, недавние конспекты,
// список с фильтром по категории, создание/открытие/удаление заметок.
// Разделён на два стора: useLibraryStore (список, категории, диск)
// и useNoteStore (редактор, тема)
import { useMemo } from "react";
import { FileText, Plus, Trash2, Clock, Search } from "lucide-react";
import { useLibraryStore } from "../store/useLibraryStore";
import { useNoteStore } from "../store/useNoteStore";
import { CategorySidebar } from "./CategorySidebar";

// Сколько конспектов показывать в блоке «Недавние»
const RECENT_COUNT = 4;

export function LibraryHome() {
  const {
    categories,
    notes,
    selectedCategoryId,
    createNote,
    openNote,
    deleteNote,
    moveNoteToCategory,
    saveNoteContent,
  } = useLibraryStore();

  const { resetNote, importNoteData, exportNoteData } = useNoteStore();
  const [search, setSearch] = useState("");

  // Стейт «идёт операция»: блокирует кнопку создания,
  // чтобы двойной клик не насоздавал дубликатов
  const [creating, setCreating] = useState(false);

  // Создание: createNote кладёт запись в библиотеку и возвращает id,
  // resetNote готовит редактор, saveNoteContent пишет на диск.
  // Цепочка — в try/finally: при ошибке разблокируем кнопку
  const handleCreateNew = async () => {
    if (creating) return;
    setCreating(true);
    try {
      const id = await createNote(selectedCategoryId);
      resetNote("Новый конспект");
      await saveNoteCreating(id); // ← опечатка? См. ниже
    } catch (err) {
      window.alert(`Не удалось создать конспект: ${err}`);
    } finally {
      setCreating(false);
    }
  };
