// yandexDiskApi.ts — тонкий клиент REST API Яндекс.Диска v1.
// Работает только с папкой приложения (app:/) — под ограничение
// права доступа disk.app_folder. Все функции принимают токен
// параметром: токен не хранится и не логируется в модуле
import { fetch } from "@tauri-apps/plugin-http";

// Базовый URL API. Можно писать обычной строкой — join здесь
// только затемняет смысл, ревьюер обязан будет задуматься, зачем
const DISK_API = "https://cloud-api.yandex.net/v1/disk";

export interface YandexUserProfile {
  login: string;
  display_name?: string;
}

// 1. Проверка токена.
// ВАЖНО: имя функции обещает профиль, а возвращает ЗАГЛУШКУ.
// Реально запрос проверяет валидность токена (401 на невалидном)
// через resources?path=app:/ — так сделано, потому что права
// disk.app_folder не хватает на /v1/disk с настоящим профилем.
// Осознанный трейдофф — но прокомментируй его явно или переименуй
// функцию в validateYandexToken, чтобы не выглядело забытой реализацией
export async function getYandexUserInfo(
  token: string
): Promise<YandexUserProfile> {
  // limit=1 — нам не важно содержимое, только факт доступа (200/401)
  const url = `${DISK_API}/resources?path=${encodeURIComponent("app:/")}&limit=1`;
  const res = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `OAuth ${token}`,
    },
  });

  if (!res.ok) {
    // 401 — токен невалиден/просрочен, остальное — сеть или API
    throw new Error(`Ошибка проверки токена Яндекс Диска (${res.status})`);
  }

  return {
    login: "yandex_disk",
    display_name: "Яндекс Диск (App)",
    // TODO (полезно): настоящий login есть в ответе этого же запроса
    // (поле user у /v1/disk) — если однажды расширите права,
    // покажется имя реального пользователя
  };
}

// 2. Создание папки внутри app:/. 409 означает «папка уже есть» —
// для ensure-семантики это не ошибка, а норма; пропускаем
export async function ensureRemoteFolder(
  token: string,
  remotePath: string
): Promise<void> {
  const url = `${DISK_API}/resources?path=${encodeURIComponent(remotePath)}`;
  const res = await fetch(url, {
    method: "PUT",
    headers: {
      Authorization: `OAuth ${token}`,
    },
  });
  if (!res.ok && res.status !== 409) {
    throw new Error(`Ошибка создания папки ${remotePath}: ${res.status}`);
  }
}

// 3. Загрузка файла: двухступенчато, как требует API Диска —
// сначала получаем временный upload-URL, потом PUT по нему.
// overwrite=true: повторная синхронизация перезаписывает файл,
// а не создаёт «имя (1)»
export async function uploadTextToYandex(
  token: string,
  remotePath: string,
  content: string
): Promise<void> {
  const linkUrl = `${DISK_API}/resources/upload?path=${encodeURIComponent(
    remotePath
  )}&overwrite=true`;

  const linkRes = await fetch(linkUrl, {
    method: "GET",
    headers: {
      Authorization: `OAuth ${token}`,
    },
  });

  if (!linkRes.ok) {
    throw new Error(`Не удалось получить ссылку загрузки (${linkRes.status})`);
  }

  const { href } = (await linkRes.json()) as { href: string };
  // Страховка: при сбое CDN Яндекс может вернуть не JSON с href,
  // а что-то иное — тогда PUT уйдёт на undefined и след ошибки
  // станет загадочным. Ловим сразу и понятно
  if (!href) {
    throw new Error("Яндекс Диск не вернул ссылку загрузки");
  }

  const uploadRes = await fetch(href, {
    method: "PUT",
    headers: {
      // content-type application/json: конспект — текстовый файл,
      // для Диска это только метка; сам контент уходит строкой
      "Content-Type": "application/json; charset=utf-8",
    },
    body: content,
  });

  if (!uploadRes.ok) {
    throw new Error(`Ошибка загрузки файла на Диск (${uploadRes.status})`);
  }
  // NOTE: 429 (rate limit) здесь не обрабатывается — при частой
  // автосинхронизации API может начать отклонять запросы.
  // Минимальный апгрейд — таймаут через AbortController
}

// 4. Скачивание. 404 — файла ещё нет на Диске: это НЕ ошибка,
// а состояние «первая синхронизация», поэтому возвращаем null
export async function downloadTextFromYandex(
  token: string,
  remotePath: string
): Promise<string | null> {
  const linkUrl = `${DISK_API}/resources/download?path=${encodeURIComponent(
    remotePath
  )}`;

  const linkRes = await fetch(linkUrl, {
    method: "GET",
    headers: {
      Authorization: `OAuth ${token}`,
    },
  });

  if (linkRes.status === 404) {
    return null;
  }

  if (!linkRes.ok) {
    throw new Error(`Ошибка получения ссылки скачивания (${linkRes.status})`);
  }

  const { href } = (await linkRes.json()) as { href: string };
  if (!href) {
    throw new Error("Яндекс Диск не вернул ссылку скачивания");
  }

  // Скачивание по временному URL — без Authorization:
  // ссылка уже авторизована самим фактом выдачи
  const fileRes = await fetch(href, { method: "GET" });

  if (!fileRes.ok) {
    throw new Error(`Ошибка скачивания файла с Диска (${fileRes.status})`);
  }

  return await fileRes.text();
}

// 5. Удаление файла. permanently=true — файл минует корзину Диска
// и НЕ восстанавливается. Для конспектов это жёстко: рассмотри
// вариант без флага (файл уйдёт в корзину Диска — восстановимо),
// или хотя бы прокомментируй осознанность решения
export async function deleteFromYandex(
  token: string,
  remotePath: string
): Promise<void> {
  const url = `${DISK_API}/resources?path=${encodeURIComponent(
    remotePath
  )}&permanently=true`;

  const res = await fetch(url, {
    method: "DELETE",
    headers: {
      Authorization: `OAuth ${token}`,
    },
  });

  // 404 — файла уже нет: для семантики «убедись, что удалён» не ошибка
  if (!res.ok && res.status !== 404) {
    throw new Error(`Ошибка удаления файла из облака (${res.status})`);
  }
}
