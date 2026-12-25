import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";

// 屏蔽 WebView2 原生右键菜单（空白处会弹出浏览器菜单）；
// 输入框内保留系统菜单以便粘贴；待办/清单等自定义菜单组件自行处理 onContextMenu。
window.addEventListener("contextmenu", (event) => {
  const target = event.target as HTMLElement | null;
  if (
    target &&
    (target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.isContentEditable)
  ) {
    return;
  }
  event.preventDefault();
});

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
