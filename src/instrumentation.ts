/** Runs once when the server starts: finishes what a stopped server left open, and begins the charging run when an operator key is set. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startRecovering, startSettling } = await import("@/lib/server/operator");
  startRecovering();
  startSettling();
}
