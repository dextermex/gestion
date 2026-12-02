/**
 * The router's word that it is opening a page: Next calls the client
 * instrumentation's `onRouterTransitionStart` the moment a link or
 * `router.push`/`replace` starts a navigation, before anything is fetched or
 * written to the history. A sheet that closes as a link in it opens a page
 * waits on it (src/lib/overlay-history.ts): stepping back through the history
 * while the router is still on its way would lose the page being opened.
 *
 * No imports, nothing stored: a listener list, read in the browser only.
 */
type Listener = (href: string, kind: string) => void;

const listeners = new Set<Listener>();

/** Called by the client instrumentation hook for every navigation the router starts. */
export function noteNavigationStart(href: string, kind: string): void {
  for (const listener of listeners) {
    try {
      listener(href, kind);
    } catch {
      /* a listener's trouble never stops a navigation */
    }
  }
}

export function onNavigationStart(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
