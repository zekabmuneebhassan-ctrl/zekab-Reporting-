// Browser only: lets a page say "I have unsaved changes", so that signing out or
// leaving can ask about them first.

export interface UnsavedItem {
  key: string;
  account: string;
  app?: string;
  text: string;
  /** CSS selector of the changed box, so the notice can take you to it. */
  find?: string;
}

export interface Unsaved {
  title: string;
  items: UnsavedItem[];
  /** Saves everything; false if something could not be saved. */
  save: () => Promise<boolean>;
}

export type Leaving = "sign out" | "leave";
type Ask = (proceed: () => void, leaving: Leaving) => void;

let current: Unsaved | null = null;
let ask: Ask | null = null;

export const getUnsaved = () => current;
export function setUnsaved(value: Unsaved | null) {
  current = value;
}
export function setAsk(fn: Ask | null) {
  ask = fn;
}

/** Runs the action now, or asks first when there is unsaved work. */
export function leaveSafely(proceed: () => void, leaving: Leaving = "leave") {
  if (current && ask) ask(proceed, leaving);
  else proceed();
}
