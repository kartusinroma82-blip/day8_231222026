// vite.config.ts — конфигурация сборщика Vite.
// Связан с tauri.conf.json: порт и команды сборки должны совпадать.
// Исполняется Node'ом, а не браузером — поэтому и вынесен в отдельный
// tsconfig.node.json из references основного tsconfig

import { defineConfig } from "vite";
import react from "@vitejs/plugin-react"; // JSX + fast refresh
import tailwindcss from "@tailwindcss/vite"; // Tailwind v4 как плагин Vite (без postcss)

// Хост для разработки на внешнем устройстве (телефон, второй ПК в сети).
// tauri dev прокидывает TAURI_DEV_HOST, когда запущен с флагом --host;
// в обычной разработке переменная undefined
const host = process.env.TAURI_DEV_HOST;

// Функция вместо объекта: конфиг пересчитывается заново при каждом запуске,
// чтобы подхватить свежие переменные окружения
export default defineConfig(async () => ({
  // Порядок не важен; оба плагина обязательны:
  // react() — без него JSX не скомпилируется,
  // tailwindcss() — без него не соберутся стили (нет отдельного postcss-конфига)
  plugins: [react(), tailwindcss()],

  // Не очищать консоль при пересборке: в ней видны логи и ошибки Tauri/Rust
  clearScreen: false,

  // ВАЖНО: TAURI_-переменные для import.meta.env во фронтенде.
  // Без этой строки import.meta.env.TAURI_ENV_DEBUG будет undefined
  envPrefix: ["VITE_", "TAURI_"],

  // Настройки dev-сервера — единственные, что критичны для Tauri
  server: {
    // Порт ЖЁСТКО зафиксирован: tauri.conf.json (devUrl) ждёт именно 1420.
    // strictPort: если порт занят — ошибка, а не молчаливый переход на 1421
    // (иначе Tauri откроет пустое окно)
    port: 1420,
    strictPort: true,

    // false = слушать только localhost (безопаснее по умолчанию);
    // строка-хост = открыть доступ в локальную сеть (режим --host)
    host: host || false,

    // Hot Module Replacement: подмена модулей без перезагрузки окна.
    // Настраивается только в режиме внешнего хоста; порт 1421 рядом
    // с основным, чтобы не пересекаться
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,

    // Не следить за src-tauri: его пересборкой управляет сам tauri dev.
    // Без этого каждый чих в Rust-коде дёргал бы Vite зря
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },

  // outDir не переопределён: по умолчанию Vite пишет в dist/,
  // что совпадает с frontendDist "../dist" в tauri.conf.json.
  // Если когда-нибудь сменишь папку — синхронизируй оба файла
}));
