/** Next.js lo ejecuta una vez al arrancar el servidor. */
export async function register(): Promise<void> {
  // El bus usa APIs de Node: el import va dentro para que no entre en otros runtimes.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startEvents } = await import("@/infrastructure/events/start");
    const events = await startEvents();
    if (!events) return;

    // Parada sin garantías: Next cierra el servidor HTTP y puede terminar el proceso antes de
    // que esto acabe. No se pierde nada: lo que no se confirmó se vuelve a publicar o entregar.
    const stop = () => void events.stop().catch(() => {});
    process.once("SIGTERM", stop);
    process.once("SIGINT", stop);
  }
}
