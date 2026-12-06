// The app runs either inside the Tauri desktop shell or as a static website.
// These helpers pick the right implementation at runtime.

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (isTauri) {
    const core = await import("@tauri-apps/api/core");
    return core.invoke<T>(cmd, args);
  }
  const { backend } = await import("./web/instance");
  return (await backend.handle(cmd, args)) as T;
}

export async function openExternal(url: string): Promise<void> {
  if (isTauri) {
    const shell = await import("@tauri-apps/plugin-shell");
    return shell.open(url);
  }
  window.open(url, "_blank", "noopener,noreferrer");
}
