import { useState, useCallback } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceDot,
} from 'recharts';
import api, { errorMessage } from '../api/client.js';
import usePolling from '../hooks/usePolling.js';
import StatCard from '../components/StatCard.jsx';
import StatusBadge from '../components/StatusBadge.jsx';
import MonitorForm from '../components/MonitorForm.jsx';
import { formatDateTime, formatDuration, formatPercent, formatInterval, timeAgo } from '../api/format.js';

export default function MonitorDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [checks, setChecks] = useState([]);
  const [incidents, setIncidents] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [showEdit, setShowEdit] = useState(false);
  const [lastResult, setLastResult] = useState(null);

  const load = useCallback(async () => {
    try {
      const [m, c, i] = await Promise.all([
        api.get(`/monitors/${id}`),
        api.get(`/monitors/${id}/checks`, { params: { limit: 60 } }),
        api.get('/incidents', { params: { monitor: id, limit: 10 } }),
      ]);
      setData(m.data);
      setChecks(c.data.checks);
      setIncidents(i.data.incidents);
      setError('');
    } catch (err) {
      if (err.response?.status === 404) return navigate('/', { replace: true });
      setError(errorMessage(err));
    }
  }, [id, navigate]);

  usePolling(load, 10000, [id]);

  async function checkNow() {
    setBusy('check');
    try {
      const res = await api.post(`/monitors/${id}/check`);
      setLastResult(res.data.result);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy('');
    }
  }

  async function togglePause() {
    setBusy('pause');
    try {
      await api.patch(`/monitors/${id}`, { active: !data.monitor.active });
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy('');
    }
  }

  async function remove() {
    if (!window.confirm(`Delete "${data.monitor.name}" and all its history? This cannot be undone.`)) return;
    try {
      await api.delete(`/monitors/${id}`);
      navigate('/', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  if (!data) return error ? <div className="alert alert-error">{error}</div> : <p className="muted">Loading...</p>;

  const { monitor, stats } = data;
  const chronological = [...checks].reverse();
  const chartData = chronological.map((c) => ({
    time: new Date(c.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    ms: c.responseMs,
    ok: c.ok,
  }));
  const failures = chartData.filter((p) => !p.ok);

  return (
    <>
      <p className="small"><Link to="/">&larr; All monitors</Link></p>

      <div className="page-head">
        <div>
          <h1 className="with-badge">
            {monitor.name} <StatusBadge status={monitor.active ? monitor.status : 'paused'} />
          </h1>
          <a href={monitor.url} target="_blank" rel="noreferrer" className="mono small">{monitor.url}</a>
          <p className="muted small">
            Every {formatInterval(monitor.intervalSeconds)} &middot; expects {monitor.expectedStatus} &middot; incident after{' '}
            {monitor.failureThreshold} failed {monitor.failureThreshold === 1 ? 'check' : 'checks'} &middot; last checked{' '}
            {timeAgo(monitor.lastCheckedAt)}
          </p>
        </div>
        <div className="actions">
          <button className="btn btn-ghost" onClick={checkNow} disabled={busy === 'check'}>
            {busy === 'check' ? 'Checking...' : 'Check now'}
          </button>
          <button className="btn btn-ghost" onClick={togglePause} disabled={busy === 'pause'}>
            {monitor.active ? 'Pause' : 'Resume'}
          </button>
          <button className="btn btn-ghost" onClick={() => setShowEdit(true)}>Edit</button>
          <button className="btn btn-danger" onClick={remove}>Delete</button>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {lastResult && (
        <div className={`alert ${lastResult.ok ? 'alert-ok' : 'alert-error'}`}>
          {lastResult.ok
            ? `Check passed: ${lastResult.statusCode} in ${lastResult.responseMs} ms`
            : `Check failed: ${lastResult.error}`}
        </div>
      )}

      <div className="stats-grid">
        <StatCard label="Uptime (24h)" value={formatPercent(stats.last24h?.uptime)} hint={stats.last24h ? `${stats.last24h.total} checks` : 'No data yet'} />
        <StatCard label="Uptime (7d)" value={formatPercent(stats.last7d?.uptime)} hint={stats.last7d ? `${stats.last7d.total} checks` : 'No data yet'} />
        <StatCard label="Avg response (24h)" value={stats.last24h?.avgResponseMs != null ? `${stats.last24h.avgResponseMs} ms` : '-'} />
        <StatCard label="Last response" value={monitor.lastResponseMs != null ? `${monitor.lastResponseMs} ms` : '-'} />
      </div>

      <div className="card chart-card">
        <h3>Response time <span className="muted small">last {chartData.length} checks</span></h3>
        {chartData.length < 2 ? (
          <p className="muted">Waiting for more checks to draw the chart...</p>
        ) : (
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={chartData} margin={{ top: 10, right: 16, bottom: 0, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
              <XAxis dataKey="time" tick={{ fontSize: 11 }} minTickGap={32} />
              <YAxis tick={{ fontSize: 11 }} unit=" ms" width={64} />
              <Tooltip formatter={(v) => [`${v} ms`, 'Response']} />
              <Line type="monotone" dataKey="ms" stroke="#16a34a" strokeWidth={2} dot={false} isAnimationActive={false} />
              {failures.map((p, i) => (
                <ReferenceDot key={i} x={p.time} y={p.ms} r={5} fill="#dc2626" stroke="white" />
              ))}
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>

      <div className="two-col">
        <div className="card">
          <h3>Incidents</h3>
          {incidents.length === 0 ? (
            <p className="muted">No incidents. Nice.</p>
          ) : (
            <ul className="plain-list">
              {incidents.map((i) => (
                <li key={i._id}>
                  <div className="between">
                    <StatusBadge status={i.status} />
                    <span className="muted small">{formatDateTime(i.startedAt)}</span>
                  </div>
                  <div className="small">{i.cause}</div>
                  <div className="muted small">
                    {i.status === 'open' ? 'Still ongoing' : `Lasted ${formatDuration(i.durationMs)}`}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="card">
          <h3>Recent checks</h3>
          <div className="scroll">
            <table className="table compact">
              <thead>
                <tr><th>Time</th><th>Result</th><th>Code</th><th>Time</th></tr>
              </thead>
              <tbody>
                {checks.slice(0, 15).map((c) => (
                  <tr key={c._id}>
                    <td className="muted">{new Date(c.createdAt).toLocaleTimeString()}</td>
                    <td className={c.ok ? 'tone-good' : 'tone-bad'} title={c.error}>{c.ok ? 'OK' : 'Failed'}</td>
                    <td>{c.statusCode ?? '-'}</td>
                    <td>{c.responseMs != null ? `${c.responseMs} ms` : '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {checks.length === 0 && <p className="muted">No checks yet.</p>}
          </div>
        </div>
      </div>

      {showEdit && (
        <MonitorForm
          monitor={monitor}
          onClose={() => setShowEdit(false)}
          onSaved={() => {
            setShowEdit(false);
            load();
          }}
        />
      )}
    </>
  );
}
