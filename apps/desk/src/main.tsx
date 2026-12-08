import { StrictMode, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import AskPage from "./ask/page";
import SettingsPage from "./settings/page";
import "./index.css";

function subscribeHash(onStoreChange: () => void) {
  window.addEventListener("hashchange", onStoreChange);
  window.addEventListener("popstate", onStoreChange);
  return () => {
    window.removeEventListener("hashchange", onStoreChange);
    window.removeEventListener("popstate", onStoreChange);
  };
}

function getHashSnapshot() {
  return window.location.hash || "";
}

/** file:// (Electron dist) não aceita pathname /settings — usa hash. */
function useDeskView(): "ask" | "settings" {
  const hash = useSyncExternalStore(subscribeHash, getHashSnapshot, () => "");
  if (hash === "#/settings" || hash.startsWith("#/settings?")) {
    return "settings";
  }
  return "ask";
}

function App() {
  const view = useDeskView();
  if (view === "settings") {
    return <SettingsPage />;
  }
  return <AskPage />;
}

const root = document.getElementById("root");
if (!root) {
  throw new Error("root element missing");
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
