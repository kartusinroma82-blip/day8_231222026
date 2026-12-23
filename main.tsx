// main.tsx — точка входа приложения: инициализация корня React,
// строгий режим и рендер корневого компонента App.
// Это минимальный «bootstrap» без лишних обёрток — всё состояние
// и темы живут в сторах, инициализируемых внутри App
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
