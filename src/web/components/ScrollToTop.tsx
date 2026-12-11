import { useLayoutEffect } from "react";
import { useLocation, useNavigationType } from "react-router";

/**
 * Brings each newly opened page back to its top.
 * Without it the browser keeps the previous page's scroll position: after scrolling down the home page,
 * tapping "Connexion" opened the login page scrolled to its footer, with the form out of view.
 * Back and forward (POP) are left alone so the browser can return to where the person was.
 */
export function ScrollToTop() {
  const { pathname } = useLocation();
  const navigationType = useNavigationType();
  useLayoutEffect(() => {
    if (navigationType === "POP") return;
    window.scrollTo(0, 0);
  }, [pathname, navigationType]);
  return null;
}
