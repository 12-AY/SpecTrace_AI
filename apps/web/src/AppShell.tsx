import { LogOut, Waypoints } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Link, Outlet, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { Toaster } from 'sonner';
import { useLogout, useMe } from './api/hooks';

/** Skip link, header with the signed-in user, and the page landmark. Focus moves to the main region on route change, not on first load. */
export function AppShell() {
  const me = useMe();
  const logout = useLogout();
  const navigate = useNavigate();
  const location = useLocation();
  const main = useRef<HTMLElement>(null);

  const navigationType = useNavigationType();
  // A page load or refresh arrives as POP. Focus then stays at the top, also through redirects (REPLACE), so Tab reaches the skip link.
  const onPageLoad = useRef(navigationType === 'POP');
  const lastPath = useRef<string | null>(null);

  useEffect(() => {
    // Comparing paths, not counting runs, keeps this right under StrictMode's double effects.
    if (lastPath.current === location.pathname) return;
    if (lastPath.current !== null && navigationType !== 'REPLACE') onPageLoad.current = false;
    lastPath.current = location.pathname;
    if (!onPageLoad.current) main.current?.focus();
  }, [location.pathname, navigationType]);

  return (
    <>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <header className="app-header">
        <Link to="/projects" className="brand">
          <Waypoints size={20} aria-hidden="true" />
          SpecTrace AI
        </Link>
        <span>{me.data?.displayName}</span>
        <button type="button" className="secondary" onClick={() => logout.mutate(undefined, { onSettled: () => navigate('/login', { replace: true }) })}>
          <LogOut size={16} aria-hidden="true" />
          Sign out
        </button>
      </header>
      <main id="main" ref={main} tabIndex={-1}>
        <Outlet />
      </main>
      <Toaster position="bottom-right" />
    </>
  );
}
