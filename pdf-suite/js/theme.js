const STORAGE_KEY = "pdfsuite-theme";

export function applyTheme(mode) {
  const valid = mode === "light" || mode === "dark" || mode === "system" ? mode : "system";
  const prefersDark =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches;
  const resolved = valid === "system" ? (prefersDark ? "dark" : "light") : valid;
  document.documentElement.setAttribute("data-theme", resolved);
  document.documentElement.setAttribute("data-theme-mode", valid);
  try {
    localStorage.setItem(STORAGE_KEY, valid);
  } catch {
    // Ignore storage restriction errors
  }
}

export function initTheme(selectEl) {
  let saved = "system";
  try {
    saved = localStorage.getItem(STORAGE_KEY) || "system";
  } catch {
    saved = "system";
  }
  applyTheme(saved);
  if (selectEl) {
    selectEl.value = saved;
    selectEl.addEventListener("change", () => {
      applyTheme(selectEl.value);
    });
  }
  if (typeof window.matchMedia === "function") {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      const current = document.documentElement.getAttribute("data-theme-mode") || "system";
      if (current === "system") applyTheme("system");
    };
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", onChange);
    }
  }
}
