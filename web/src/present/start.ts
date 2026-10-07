import type { NavigateFunction } from 'react-router';

/**
 * Fullscreen must be requested inside the user's click, so we ask for it here, *before*
 * the route changes. Fullscreen survives the in-app navigation to the presenter page.
 */
export function startPresenting(navigate: NavigateFunction, path: string) {
  const el = document.documentElement;
  const req = el.requestFullscreen?.({ navigationUI: 'hide' });
  req?.catch(() => {
    /* the presenter page offers a fullscreen button as a fallback */
  });
  navigate(path, { state: { fullscreen: Boolean(req) } });
}
