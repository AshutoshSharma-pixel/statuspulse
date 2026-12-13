import { NavLink, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export function Logo() {
  return (
    <span className="logo">
      <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden="true">
        <circle cx="16" cy="16" r="14" fill="#16a34a" />
        <path d="M6 17h5l3-7 4 13 3-6h5" stroke="white" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      StatusPulse
    </span>
  );
}

export default function Layout({ children }) {
  const { user, logout } = useAuth();

  return (
    <div className="app">
      <header className="topbar">
        <div className="container topbar-inner">
          <Link to="/" className="brand"><Logo /></Link>
          <nav className="nav">
            <NavLink to="/" end>Monitors</NavLink>
            <NavLink to="/incidents">Incidents</NavLink>
          </nav>
          <div className="topbar-right">
            <span className="muted hide-sm">{user.name}</span>
            <button className="btn btn-ghost btn-sm" onClick={logout}>Log out</button>
          </div>
        </div>
      </header>
      <main className="container page">{children}</main>
    </div>
  );
}
