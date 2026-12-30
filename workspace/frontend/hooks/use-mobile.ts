import { useEffect, useState } from 'react';
import { isMobileDevice } from './use-mobile-device';

/** Below this width a phone or tablet gets the single-pane layout. */
const MOBILE_LAYOUT_MAX_WIDTH = 1024;
/**
 * Openews D-44: below this width any browser gets the single-pane layout, whatever its user agent (a phone
 * reporting a desktop UA, a zoomed or very narrow window): the desktop sidebar alone takes 208 px and cuts the content.
 */
const NARROW_LAYOUT_MAX_WIDTH = 768;

/**
 * Whether to use the single-pane phone layout. A phone or tablet does while it
 * is narrower than 1024 px (a tablet held in landscape keeps the desktop shell,
 * as before). Any other browser does only below 768 px; between 768 px and its
 * minimum width a computer keeps the desktop layout (see `WORKSPACE_MIN_WIDTH`
 * in the layout wrapper).
 */
export function useIsMobile() {
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const device = isMobileDevice();
    const check = () => setIsMobile(window.innerWidth < (device ? MOBILE_LAYOUT_MAX_WIDTH : NARROW_LAYOUT_MAX_WIDTH));
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  return isMobile;
}
