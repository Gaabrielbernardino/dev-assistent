const KEY = "desk.onboarding.completed";

export function readOnboardingCompleted(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function markOnboardingCompleted(): void {
  try {
    localStorage.setItem(KEY, "1");
  } catch {
    // ignore
  }
}
