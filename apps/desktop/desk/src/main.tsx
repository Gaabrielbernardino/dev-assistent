import { StrictMode, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import AskPage from "./ask/page";
import SettingsPage from "./settings/page";
import { OnboardingFlow } from "./onboarding/onboarding-flow";
import { UpdateChecker } from "./components/UpdateChecker";
import { readOnboardingCompleted } from "./onboarding/storage";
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
  const [onboardingDone, setOnboardingDone] = useState(() =>
    readOnboardingCompleted(),
  );

  if (!onboardingDone && view !== "settings") {
    return (
      <OnboardingFlow onFinished={() => setOnboardingDone(true)} />
    );
  }

  return (
    <>
      {view === "settings" ? <SettingsPage /> : <AskPage />}
      <UpdateChecker enabled={onboardingDone} />
    </>
  );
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
