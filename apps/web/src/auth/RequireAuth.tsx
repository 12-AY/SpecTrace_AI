import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useMe } from '../api/hooks';

/** Everything below needs a session. An unauthenticated visitor goes to /login and returns afterwards. */
export function RequireAuth() {
  const me = useMe();
  const location = useLocation();
  if (me.isLoading) return <div className="state loading" aria-busy="true" role="status">Loading…</div>;
  if (me.isError || !me.data) {
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  }
  return <Outlet />;
}

/** Only a safe, same-origin path is honoured after login. */
export const safeNext = (next: string | null): string => (next && next.startsWith('/') && !next.startsWith('//') ? next : '/projects');
