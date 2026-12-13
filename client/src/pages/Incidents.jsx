import { useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import api, { errorMessage } from '../api/client.js';
import usePolling from '../hooks/usePolling.js';
import StatusBadge from '../components/StatusBadge.jsx';
import { formatDateTime, formatDuration } from '../api/format.js';

const FILTERS = [
  ['', 'All'],
  ['open', 'Ongoing'],
  ['resolved', 'Resolved'],
];

export default function Incidents() {
  const [filter, setFilter] = useState('');
  const [incidents, setIncidents] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await api.get('/incidents', { params: { status: filter || undefined, limit: 100 } });
      setIncidents(res.data.incidents);
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [filter]);

  usePolling(load, 10000, [filter]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Incidents</h1>
          <p className="muted">Opened and resolved automatically from your monitors</p>
        </div>
        <div className="tabs">
          {FILTERS.map(([value, label]) => (
            <button key={value} className={`tab ${filter === value ? 'active' : ''}`} onClick={() => setFilter(value)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {incidents === null ? (
        <p className="muted">Loading...</p>
      ) : incidents.length === 0 ? (
        <div className="card empty">
          <h3>No incidents</h3>
          <p className="muted">When a monitor fails repeatedly, an incident will appear here.</p>
        </div>
      ) : (
        <div className="card table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Monitor</th>
                <th>Status</th>
                <th>Cause</th>
                <th>Started</th>
                <th>Duration</th>
              </tr>
            </thead>
            <tbody>
              {incidents.map((i) => (
                <tr key={i._id}>
                  <td>
                    {i.monitor ? (
                      <Link to={`/monitors/${i.monitor._id}`} className="row-link">{i.monitor.name}</Link>
                    ) : (
                      <span className="muted">Deleted monitor</span>
                    )}
                  </td>
                  <td><StatusBadge status={i.status} /></td>
                  <td className="small">{i.cause}</td>
                  <td className="muted">{formatDateTime(i.startedAt)}</td>
                  <td>{i.status === 'open' ? 'Ongoing' : formatDuration(i.durationMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
