import { useState, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import api, { errorMessage } from '../api/client.js';
import usePolling from '../hooks/usePolling.js';
import StatusBadge from '../components/StatusBadge.jsx';
import { Logo } from '../components/Layout.jsx';
import { formatDateTime, formatDuration, formatPercent } from '../api/format.js';

/** Public page, no login needed. Shows status and uptime but never URLs or error details. */
export default function PublicStatus() {
  const { slug } = useParams();
  const [page, setPage] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await api.get(`/public/status/${slug}`);
      setPage(res.data);
      setError('');
    } catch (err) {
      setError(err.response?.status === 404 ? 'This status page does not exist.' : errorMessage(err));
    }
  }, [slug]);

  usePolling(load, 30000, [slug]);

  if (error) return <div className="center-screen"><div className="card auth-card"><Logo /><p>{error}</p></div></div>;
  if (!page) return <div className="center-screen muted">Loading...</div>;

  return (
    <div className="public">
      <div className="container narrow">
        <div className="public-head">
          <Logo />
          <h1>{page.name}</h1>
        </div>

        <div className={`card banner banner-${page.overall}`}>
          <StatusBadge status={page.overall} />
        </div>

        <div className="card">
          <h3>Services</h3>
          {page.monitors.length === 0 ? (
            <p className="muted">No services are being monitored yet.</p>
          ) : (
            <ul className="plain-list">
              {page.monitors.map((m, idx) => (
                <li key={`${m.name}-${idx}`} className="between">
                  <div>
                    <strong>{m.name}</strong>
                    <div className="muted small">{formatPercent(m.uptime7d)} uptime over 7 days</div>
                  </div>
                  <StatusBadge status={m.status} />
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="card">
          <h3>Recent incidents</h3>
          {page.incidents.length === 0 ? (
            <p className="muted">No incidents reported.</p>
          ) : (
            <ul className="plain-list">
              {page.incidents.map((i, idx) => (
                <li key={idx}>
                  <div className="between">
                    <strong>{i.monitor}</strong>
                    <StatusBadge status={i.status} />
                  </div>
                  <div className="muted small">
                    {formatDateTime(i.startedAt)}
                    {i.status === 'resolved' && ` - resolved after ${formatDuration(i.durationMs)}`}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
        <p className="muted small center">Powered by StatusPulse</p>
      </div>
    </div>
  );
}
