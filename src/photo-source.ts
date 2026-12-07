/**
 * Whether the device can offer its camera for a file input (#270). Android Chrome and iOS Safari
 * support `capture`; laptop browsers ignore it and would only open the file dialog again, so there a
 * separate "Take a photo" choice would mislead. Pass `HTMLInputElement.prototype`.
 */
export function offersCamera(input: object | undefined): boolean {
  return !!input && "capture" in input;
}
