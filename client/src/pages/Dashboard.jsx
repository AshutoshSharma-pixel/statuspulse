import { useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import api, { errorMessage } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import usePolling from '../hooks/usePolling.js';
import StatCard from '../components/StatCard.jsx';
import StatusBadge from '../components/StatusBadge.jsx';
import MonitorForm from '../components/MonitorForm.jsx';
import { formatDuration, formatPercent, formatInterval, timeAgo } from '../api/format.js';

export default function Dashboard() {
  const { user } = useAuth();
  const [monitors, setMonitors] = useState(null);
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const [m, o] = await Promise.all([api.get('/monitors'), api.get('/stats/overview')]);
      setMonitors(m.data.monitors);
      setOverview(o.data);
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  usePolling(load, 10000);

  const statusUrl = `${window.location.origin}/status/${user.statusSlug}`;
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(statusUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard can be unavailable on http; the link is still visible to copy by hand */
    }
  }

  const uptimeTone = overview?.uptime24h == null ? '' : overview.uptime24h >= 99 ? 'good' : overview.uptime24h >= 95 ? 'warn' : 'bad';

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Monitors</h1>
          <p className="muted">Auto-refreshes every 10 seconds</p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowForm(true)}>+ Add monitor</button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="stats-grid">
        <StatCard
          label="Services up"
          value={overview ? `${overview.monitors.up}/${overview.monitors.total}` : '-'}
          tone={overview && overview.monitors.down > 0 ? 'bad' : overview?.monitors.total ? 'good' : ''}
          hint={overview?.monitors.down ? `${overview.monitors.down} down` : undefined}
        />
        <StatCard label="Uptime (24h)" value={formatPercent(overview?.uptime24h)} tone={uptimeTone} />
        <StatCard
          label="Open incidents"
          value={overview?.openIncidents ?? '-'}
          tone={overview?.openIncidents ? 'bad' : ''}
        />
        <StatCard
          label="Avg time to resolve"
          value={formatDuration(overview?.mttrMs)}
          hint={overview ? `${overview.incidents30d} incidents in 30d` : undefined}
        />
      </div>

      <div className="card status-link">
        <div>
          <strong>Public status page</strong>
          <div className="muted small">Share this link with your users. It never shows your URLs.</div>
        </div>
        <div className="status-link-actions">
          <a href={statusUrl} target="_blank" rel="noreferrer" className="mono small">{statusUrl}</a>
          <button className="btn btn-ghost btn-sm" onClick={copyLink}>{copied ? 'Copied' : 'Copy'}</button>
        </div>
      </div>

      {monitors === null ? (
        <p className="muted">Loading monitors...</p>
      ) : monitors.length === 0 ? (
        <div className="card empty">
          <h3>No monitors yet</h3>
          <p className="muted">Add your first URL and StatusPulse will start checking it right away.</p>
          <button className="btn btn-primary" onClick={() => setShowForm(true)}>Add your first monitor</button>
        </div>
      ) : (
        <div className="card table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Monitor</th>
                <th>Status</th>
                <th className="hide-sm">Uptime 24h</th>
                <th className="hide-sm">Response</th>
                <th className="hide-sm">Interval</th>
                <th>Last check</th>
              </tr>
            </thead>
            <tbody>
              {monitors.map((m) => (
                <tr key={m._id}>
                  <td>
                    <Link to={`/monitors/${m._id}`} className="row-link">{m.name}</Link>
                    <div className="muted small ellipsis">{m.url}</div>
                  </td>
                  <td><StatusBadge status={m.active ? m.status : 'paused'} /></td>
                  <td className="hide-sm">{formatPercent(m.uptime24h)}</td>
                  <td className="hide-sm">{m.avgResponseMs24h != null ? `${m.avgResponseMs24h} ms` : '-'}</td>
                  <td className="hide-sm">{formatInterval(m.intervalSeconds)}</td>
                  <td className="muted">{timeAgo(m.lastCheckedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showForm && (
        <MonitorForm
          onClose={() => setShowForm(false)}
          onSaved={() => {
            setShowForm(false);
            load();
          }}
        />
      )}
    </>
  );
}
