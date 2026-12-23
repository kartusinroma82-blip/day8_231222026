// YandexSyncWidget.tsx — виджет синхронизации с Яндекс.Диском в сайдбаре.
// Два состояния: подключено (карточка с пользователем и статусом)
// или форма входа (ссылка на Яндекс ID + вставка OAuth-токена).
// Вся логика — в useSyncStore: компонент только рендерит и делегирует
import { useState } from "react";
import {
  Cloud,
  CloudOff,
  RefreshCw,
  LogOut,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { useSyncStore } from "../store/useSyncStore";

export function YandexSyncWidget() {
  const {
    token,
    user,
    status,
    lastSyncedAt,
    errorMessage,
    openYandexAuthPage,
    connectWithToken,
    disconnect,
    syncNow,
  } = useSyncStore();

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [tokenInput, setTokenInput] = useState("");

  // Подтверждение токена: connectWithToken возвращает успех.
  // try/catch обязателен: при исключении (сеть, ответ API) без него
  // статус «Проверка...» застрянет навсегда
  const handleConfirmToken = async () => {
    try {
      const ok = await connectWithToken(tokenInput);
      if (ok) {
        setTokenInput("");     // токен не оставляем лежать в стейте
        setAuthModalOpen(false);
      }
      // если ok === false — стор сам положил errorMessage,
      // форму не закрываем, чтобы пользователь увидел причину
    } catch (err) {
      window.alert(`Не удалось подключить Диск: ${err}`);
    }
  };

  // Ветка «подключено»
  if (token && user) {
    return (
      <div
        style={{
          backgroundColor: "var(--bg-sheet)",
          borderColor: "var(--border-color)",
        }}
        className="p-2.5 rounded-xl border flex flex-col gap-2 text-xs"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Cloud size={14} className="text-amber-500 shrink-0" />
            <span className="font-semibold truncate">
              {/* display_name — человекочитаемое имя, login — fallback */}
              {user.display_name || user.login}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {/* Синхронизация: disabled во время syncing — повторный клик
                не запустит вторую синхронизацию поверх идущей */}
            <button
              type="button"
              onClick={syncNow}
              disabled={status === "syncing"}
              title="Синхронизировать сейчас"
              aria-label="Синхронизировать сейчас"
              className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer disabled:opacity-40"
            >
              <RefreshCw
                size={13}
                className={status === "syncing" ? "animate-spin text-blue-500" : ""}
              />
            </button>
            {/* Отключение: НЕ удаляет данные — только забывает токен.
                Уточни формулировку в title, чтобы не вводить в заблуждение,
                будто файлы уйдут из облака */}
            <button
              type="button"
              onClick={disconnect}
              title="Отключить Яндекс Диск (файлы в облаке останутся)"
              aria-label="Отключить Яндекс Диск"
              className="p-1 rounded text-red-500 hover:bg-red-500/10 cursor-pointer"
            >
              <LogOut size={13} />
            </button>
          </div>
        </div>

        {/* Строка статуса. NOTE: статус "syncing" перегружен — он означает
            и синхронизацию файлов, и проверку токена в форме ниже; для
            чистоты можно завести отдельный флаг validating в сторе */}
        <div
          style={{ color: "var(--text-muted)" }}
          className="flex items-center justify-between text-[11px]"
        >
          {status === "syncing" && <span>Синхронизация...</span>}
          {status === "synced" && (
            <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 size={12} />
              {/* lastSyncedAt — стор должен отдавать уже отформатированную
                  строку (например, «14:02»); сверяй с реализацией */}
              <span>В облаке {lastSyncedAt ? `(${lastSyncedAt})` : ""}</span>
            </span>
          )}
          {status === "idle" && <span>Подключено к Диску</span>}
          {status === "error" && (
            <span className="flex items-center gap-1 text-red-500 truncate">
              <AlertCircle size={12} />
              <span className="truncate">{errorMessage || "Ошибка"}</span>
            </span>
          )}
        </div>
      </div>
    );
  }

  // Ветка «не подключено»: кнопка приглашения или форма входа
  return (
    <div className="flex flex-col gap-2">
      {!authModalOpen ? (
        <button
          type="button"
          onClick={() => setAuthModalOpen(true)}
          style={{
            borderColor: "var(--border-color)",
            color: "var(--text-main)",
          }}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl border text-xs font-medium hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
        >
          <CloudOff size={14} className="text-amber-500" />
          <span>Подключить Яндекс Диск</span>
        </button>
      ) : (
        <div
          style={{
            backgroundColor: "var(--bg-sheet)",
            borderColor: "var(--border-color)",
          }}
          className="p-2.5 rounded-xl border flex flex-col gap-2 text-xs"
        >
          {/* Шаг 1: открываем страницу авторизации Яндекса
              (URL открывается системным браузером через tauri-opener) */}
          <button
            type="button"
            onClick={() => openYandexAuthPage()}
            style={{ backgroundColor: "var(--accent)", color: "#ffffff" }}
            className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg font-medium hover:opacity-90 cursor-pointer"
          >
            <ExternalLink size={13} />
            <span>1. Войти в Яндекс ID</span>
          </button>

          {/* Шаг 2: вставка OAuth-токена.
              ВАЖНО: type="password" — токен это ключ доступа ко всему Диску,
              в открытом виде его показывать нельзя (плечо наблюдателя,
              запись экрана). Вставка из буфера работает так же */}
          <input
            type="password"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            onKeyDown={(e) => {
              // Enter отправляет форму — так же ведут себя инпуты
              // в CategorySidebar; тут консистентность потерялась
              if (e.key === "Enter") handleConfirmToken();
              if (e.key === "Escape") setAuthModalOpen(false);
            }}
            placeholder="2. Вставьте токен или URL..."
            aria-label="OAuth-токен Яндекс.Диска"
            autoComplete="off"
            style={{
              borderColor: "var(--border-color)",
              color: "var(--text-main)",
            }}
            className="w-full px-2 py-1.5 rounded-lg border bg-transparent text-xs outline-none focus:border-blue-500"
          />

          {/* Ошибка от предыдущей попытки (кладёт её стор) */}
          {errorMessage && (
            <div className="text-[11px] text-red-500 leading-tight">
              {errorMessage}
            </div>
          )}

          <div className="flex items-center gap-1.5">
            {/* Подключить: disabled на время проверки — двойной клик
                не запустит два параллельных запроса к API */}
            <button
              type="button"
              onClick={handleConfirmToken}
              disabled={status === "syncing"}
              aria-label="Подключить Яндекс Диск"
              className="flex-1 py-1.5 rounded-lg bg-emerald-600 text-white font-medium hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
            >
              {status === "syncing" ? "Проверка..." : "Подключить"}
            </button>
            <button
              type="button"
              onClick={() => setAuthModalOpen(false)}
              aria-label="Отмена"
              style={{ color: "var(--text-muted)" }}
              className="px-2 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              Отмена
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
