/**
 * One door for diagnostics.
 *
 * Console output is a debugging aid, not an API. Routing it through here keeps
 * the callsites free of channel trivia and gives one place to mute or forward
 * messages later, without touching twenty files.
 */

export function logWarn(message: string, ...rest: unknown[]): void {
  // pi-lens-ignore: no-console-except-error -- the logger owns the console
  console.warn(message, ...rest);
}

export function logError(message: string, ...rest: unknown[]): void {
  // pi-lens-ignore: no-console-except-error -- the logger owns the console
  console.error(message, ...rest);
}
