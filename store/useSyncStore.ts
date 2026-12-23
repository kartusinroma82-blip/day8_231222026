// useSyncStore.ts — стор синхронизации с Яндекс.Диском (zustand):
// авторизация по OAuth-токену, двустороннее слияние библиотеки
// (категории + заметки) по метке времени updatedAt, push/delete
// одиночной заметки.
//
// Схема синхронизации — «last writer wins»: у каждой заметки сравниваются
// updatedAt с допуском ±1с (защита от гонки часовых поясов и округления);
// новее — тот и правит. Конфликты (оба редактировали одновременно)
// разрешаются в пользу более поздней версии — осознанный трейдофф,
// простее кронджобов и векторных часов
import { create } from "zustand";
import {
  BaseDirectory,
  exists,
  readTextFile,
  remove,
  writeTextFile,
} from "@tauri-apps/plugin-fs";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  getYandexUserInfo,
  ensureRemoteFolder,
  uploadTextToYandex,
  downloadTextFromYandex,
  deleteFromYandex,
  YandexUserProfile,
} from "../shared/yandexDisk";
import {
  useLibraryStore,
  CategoryNode,
  NoteMeta,
} from "./useLibraryStore";

// Client ID OAuth-приложения Яндекса. ПУБЛИЧНЫЙ по своей природе:
// implicit flow Яндекс отдаёт токен в браузере, ID не секрет —
// на защите так и объясняй. Секрет — только сам токен
export const DEFAULT_YANDEX_CLIENT_ID = "91cca1699f2b49e8a577c55ade49331f";

export type SyncStatus = "disconnected" | "idle" | "syncing" | "synced" | "error";

// Что лежит в yandex-auth.json на диске.
// ВАЖНО (известное ограничение): токен хранится ОТКРЫТЫМ ТЕКСТОМ
// в AppLocalData. Для учебного проекта допустимо, в проде —
// tauri-plugin-store с шифрованием или системный keychain.
// Формулируй это осознанно — вопрос «как хранится токен?» на защите
// почти гарантирован
interface AuthData {
  token: string;
  clientId: string;
  user: YandexUserProfile;
}

interface SyncState {
  token: string | null;
  clientId: string;
  user: YandexUserProfile | null;
  status: SyncStatus;
  lastSyncedAt: string | null;
  errorMessage: string | null;

  initAuth: () => Promise<void>;
  setClientId: (id: string) => void;
  openYandexAuthPage: (customClientId?: string) => Promise<void>;
  connectWithToken: (rawToken: string) => Promise<boolean>;
  disconnect: () => Promise<void>;
  syncNow: () => Promise<void>;
  pushSingleNote: (noteId: string, rawJson: string) => Promise<void>;
  deleteRemoteNote: (noteId: string) => Promise<void>;
}

const AUTH_FILE = "yandex-auth.json";

export const useSyncStore = create<SyncState>((set, get) => ({
  token: null,
  clientId: DEFAULT_YANDEX_CLIENT_ID,
  user: null,
  status: "disconnected",
  lastSyncedAt: null,
  errorMessage: null,

  // Восстановление сессии при старте приложения: читаем auth-файл,
  // если токен на месте — сразу запускаем синхронизацию
  initAuth: async () => {
    try {
      const ok = await exists(AUTH_FILE, {
        baseDir: BaseDirectory.AppLocalData,
      });
      if (!ok) return; // первый запуск / не авторизован

      const raw = await readTextFile(AUTH_FILE, {
        baseDir: BaseDirectory.AppLocalData,
      });
      // NOTE: JSON.parse может бросить на повреждённом файле —
      // ловится общим catch ниже и сбрасывает статус, это ок
      const saved: AuthData = JSON.parse(raw);
      if (!saved.token) return;

      set({
        token: saved.token,
        clientId: saved.clientId || DEFAULT_YANDEX_CLIENT_ID,
        user: saved.user,
        status: "idle",
      });

      // Автосинхронизация при запуске: облачное состояние подтягивается
      // сразу, не дожидаясь ручного нажатия
      await get().syncNow();
    } catch {
      set({ status: "disconnected" });
    }
  },

  setClientId: (clientId) => set({ clientId }),

  // Открывает страницу авторизации Яндекса в системном браузере.
  // response_type=token — implicit flow: токен появляется в URL
  // фрагментом (#access_token=...), его пользователь копирует вручную.
  // Это осознанная схема: локальное приложение без сервера не может
  // хранить client_secret и ловить редирект на свой callback-URL
  openYandexAuthPage: async (customClientId) => {
    const id = (customClientId || get().clientId).trim();
    if (!id) {
      set({ errorMessage: "Укажите Client ID приложения Яндекс OAuth" });
      return;
    }
    set({ clientId: id, errorMessage: null });
    // Обычная строка вместо join — читаемее (в yandexDiskApi тот же совет)
    const authUrl = `https://oauth.yandex.ru/authorize?response_type=token&client_id=${encodeURIComponent(id)}`;
    await openUrl(authUrl);
  },

  // Подключение по вставленному токену или полному URL после авторизации.
  // Токен из URL вырезается регуляркой: берём значение access_token
  // до первого & (заодно пользователь может вставить и «голый» токен)
  connectWithToken: async (rawToken) => {
    let cleanToken = rawToken.trim();
    const match = cleanToken.match(/access_token=([^&]+)/);
    if (match) {
      cleanToken = match[1];
    }

    if (!cleanToken) {
      set({ errorMessage: "Вставьте токен или ссылку с токеном" });
      return false;
    }

    try {
      set({ status: "syncing", errorMessage: null });
      // Проверяем токен реальным запросом: невалидный отпадёт здесь,
      // до записи на диск. NOTE: getYandexUserInfo возвращает заглушку
      // профиля (см. ревью yandexDiskApi) — widget покажет «Яндекс Диск (App)»
      const profile = await getYandexUserInfo(cleanToken);
      const authPayload: AuthData = {
        token: cleanToken,
        clientId: get().clientId,
        user: profile,
      };

      // Токен на диск — открытым текстом (см. ограничение в шапке)
      await writeTextFile(AUTH_FILE, JSON.stringify(authPayload, null, 2), {
        baseDir: BaseDirectory.AppLocalData,
      });

      set({
        token: cleanToken,
        user: profile,
        status: "idle",
      });

      // Сразу гоним первую синхронизацию: пользователь видит результат,
      // не нажимая «Синхронизировать»
      await get().syncNow();
      return true;
    } catch (err) {
      set({
        status: "error",
        errorMessage:
          err instanceof Error ? err.message : "Ошибка подключения к Яндексу",
      });
      return false;
    }
  },

  // Отключение: стирает ТОЛЬКО auth-файл. Локальные данные и данные
  // в облаке остаются — «отключить» не значит «удалить»
  disconnect: async () => {
    try {
      await remove(AUTH_FILE, { baseDir: BaseDirectory.AppLocalData });
    } catch {
      // Файла могло не быть — не ошибка
    }
    set({
      token: null,
      user: null,
      status: "disconnected",
      lastSyncedAt: null,
      errorMessage: null,
    });
  },

  // Полная двусторонняя синхронизация. Алгоритм:
  // 1) категория: union remote+local (Map по id, local перекрывает)
  // 2) заметки: три случая — только локальная (выгрузить), только
  //    удалённая (скачать), есть в обоих (сравнить updatedAt,
  //    допуск 1с; победитель перезаписывает проигравшую сторону)
  // 3) объединённый индекс пишется и локально, и в облако
  syncNow: async () => {
    const { token, status } = get();
    // Страховка от реентерабельности: вторая синхронизация поверх
    // идущей не запустится. NOTE: читаем статус ДО set, поэтому
    // внутри вызова сам себя не блокируем — корректно
    if (!token || status === "syncing") return;

    try {
      set({ status: "syncing", errorMessage: null });
      // Папка приложения создаётся/проверяется на каждом цикле:
      // ensure-семантика, 409 «уже есть» — норма (см. yandexDiskApi)
      await ensureRemoteFolder(token, "app:/notes");

      const lib = useLibraryStore.getState();
      const localCategories = lib.categories;
      const localNotes = lib.notes;

      // 404 (файла ещё нет в облаке) → null: первая синхронизация
      const remoteRaw = await downloadTextFromYandex(
        token,
        "app:/library-index.json"
      );

      let remoteCategories: CategoryNode[] = [];
      let remoteNotes: NoteMeta[] = [];

      if (remoteRaw) {
        // NOTE: JSON.parse на чужом/повреждённом облачном файле бросит —
        // попадём в общий catch со статусом error, локальные данные
        // НЕ пострадают (до set объединённых массивов не дойдёт)
        const parsed = JSON.parse(remoteRaw);
        remoteCategories = Array.isArray(parsed.categories)
          ? parsed.categories
          : [];
        remoteNotes = Array.isArray(parsed.notes) ? parsed.notes : [];
      }

      // --- Категории: объединение без вычитания ---
      // Remote первыми, local поверх: локальные имена выигрывают при
      // конфликте. NOTE: удалённые локально категории приедут из облака
      // обратно — удаления категорий НЕ синхронизируются. Для полного
      // решения нужны tombstone-маркеры; для учебного проекта честно
      // назвай это ограничением
      const catMap = new Map<string, CategoryNode>();
      for (const c of remoteCategories) catMap.set(c.id, c);
      for (const c of localCategories) catMap.set(c.id, c);
      const mergedCategories = Array.from(catMap.values());

      // --- Заметки: last writer wins ---
      const localMap = new Map(localNotes.map((n) => [n.id, n]));
      const remoteMap = new Map(remoteNotes.map((n) => [n.id, n]));
      const allIds = new Set([...localMap.keys(), ...remoteMap.keys()]);
      const mergedNotes: NoteMeta[] = [];

      for (const id of allIds) {
        const loc = localMap.get(id);
        const rem = remoteMap.get(id);

        // Только локально: появилась на этом устройстве — выгружаем
        if (loc && !rem) {
          // exists-проверка нужна: метаданные могли остаться от заметки,
          // чей файл так и не сохранился
          const localExists = await exists(`notes/${id}.json`, {
            baseDir: BaseDirectory.AppLocalData,
          });
          if (localExists) {
            const content = await readTextFile(`notes/${id}.json`, {
              baseDir: BaseDirectory.AppLocalData,
            });
            await uploadTextToYandex(token, `app:/notes/${id}.json`, content);
          }
          mergedNotes.push(loc);

        // Только в облаке: создана на другом устройстве — скачиваем
        } else if (!loc && rem) {
          const remoteContent = await downloadTextFromYandex(
            token,
            `app:/notes/${id}.json`
          );
          if (remoteContent) {
            await writeTextFile(`notes/${id}.json`, remoteContent, {
              baseDir: BaseDirectory.AppLocalData,
            });
            mergedNotes.push(rem);
          }
          // NOTE: если контент не скачался (пустой ответ) — мета
          // исчезает из mergedNotes: заметка из облака пропадёт и из списка.
          // Крайне редкий случай, но знать о нём стоит

        // Есть в обоих: сравниваем время изменения с допуском 1000 мс —
        // защита от «равных» времён после округления при пересохранении
        } else if (loc && rem) {
          const locTime = new Date(loc.updatedAt).getTime();
          const remTime = new Date(rem.updatedAt).getTime();

          if (remTime > locTime + 1000) {
            // Облако новее: перезаписываем локальный файл и мета остаётся
            // удалённая. ВАЖНО: локальные несохранённые правки при этом
            // теряются — тестируй сценарий «два устройства, правки в одной
            // заметке» и умей объяснить, почему так
            const remoteContent = await downloadTextFromYandex(
              token,
              `app:/notes/${id}.json`
            );
            if (remoteContent) {
              await writeTextFile(`notes/${id}.json`, remoteContent, {
                baseDir: BaseDirectory.AppLocalData,
              });
            }
            mergedNotes.push(rem);
          } else {
            // Локальная не старше: возможно, выгружаем её.
            // NOTE: ветка else без elif — «равные» времена (±1с) приводят
            // к повторной выгрузке локальной версии: идемпотентно,
            // но лишний сетевой цикл
            if (locTime > remTime + 1000) {
              const localExists = await exists(`notes/${id}.json`, {
                baseDir: BaseDirectory.AppLocalData,
              });
              if (localExists) {
                const content = await readTextFile(`notes/${id}.json`, {
                  baseDir: BaseDirectory.AppLocalData,
                });
                await uploadTextToYandex(
                  token,
                  `app:/notes/${id}.json`,
                  content
                );
              }
            }
            mergedNotes.push(loc);
          }
        }
      }

      // Объединённое состояние возвращаем в библиотеку и закрепляем
      // на диске. Пишем напрямую setState (не через actions): синхронизация
      // — «системная» операция, ей не нужны транзишены UI
      useLibraryStore.setState({
        categories: mergedCategories,
        notes: mergedNotes,
      });
      await useLibraryStore.getState().persistIndex();

      // Финальный шаг: объединённый индекс в облако. После этого оба
      // устройства видят одно состояние
      await uploadTextToYandex(
        token,
        "app:/library-index.json",
        JSON.stringify({ categories: mergedCategories, notes: mergedNotes }, null, 2)
      );

      set({
        status: "synced",
        // Время в человекочитаемом виде сразу здесь — widget
        // показывает строку как есть (см. ревью YandexSyncWidget)
        lastSyncedAt: new Date().toLocaleTimeString("ru-RU", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      });
    } catch (err) {
      set({
        status: "error",
        errorMessage:
          err instanceof Error ? err.message : "Ошибка синхронизации с Диском",
      });
      // NOTE: частичная синхронизация возможна (часть заметок перезалили,
      // потом упало) — при следующем syncNow всё схлопнется корректно:
      // операции выгрузки/скачивания идемпотентны
    }
  },

  // Быстрая выгрузка одной заметки (вызывается после сохранения в редакторе).
  // Заметка + актуальный локальный индекс. Полное слияние не запускается —
  // это экономия трафика: правки только с этого устройства
  pushSingleNote: async (noteId, rawJson) => {
    const { token } = get();
    if (!token) return;
    try {
      set({ status: "syncing" });
      await ensureRemoteFolder(token, "app:/notes");
      await uploadTextToYandex(token, `app:/notes/${noteId}.json`, rawJson);

      // Индекс перезаливаем целиком текущим локальным состоянием —
      // он уже актуален: saveNoteContent обновил мета до вызова
      const { categories, notes } = useLibraryStore.getState();
      await uploadTextToYandex(
        token,
        "app:/library-index.json",
        JSON.stringify({ categories, notes }, null, 2)
      );

      set({
        status: "synced",
        lastSyncedAt: new Date().toLocaleTimeString("ru-RU", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      });
    } catch {
      set({ status: "error", errorMessage: "Не удалось выгрузить заметку" });
      // NOTE: не пробрасываем — редактор не должен падать из-за офлайна;
      // статус error покажется в widget, пользователь повторит вручную
    }
  },

  // Удаление файла заметки из облака (после локального deleteNote).
  // Ошибка молчалива: локальное удаление уже свершилось, облако
  // подтянется на следующем полном syncNow
  deleteRemoteNote: async (noteId) => {
    const { token } = get();
    if (!token) return;
    try {
      await deleteFromYandex(token, `app:/notes/${noteId}.json`);
      const { categories, notes } = useLibraryStore.getState();
      await uploadTextToYandex(
        token,
        "app:/library-index.json",
        JSON.stringify({ categories, notes }, null, 2)
      );
    } catch {
      // Игнорируем: файл мог быть уже удалён с другого устройства (404),
      // или сеть недоступна — полный syncNow разрулит
    }
  },
}));
