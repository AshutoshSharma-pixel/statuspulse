import { useState } from 'react';
import api, { errorMessage, fieldErrors } from '../api/client.js';

const INTERVALS = [
  [10, '10 seconds'],
  [30, '30 seconds'],
  [60, '1 minute'],
  [300, '5 minutes'],
  [600, '10 minutes'],
  [1800, '30 minutes'],
  [3600, '1 hour'],
];

const DEFAULTS = {
  name: '',
  url: '',
  method: 'GET',
  intervalSeconds: 60,
  expectedStatus: 200,
  failureThreshold: 2,
  timeoutMs: 10000,
};

/** Modal form used for both creating and editing a monitor. */
export default function MonitorForm({ monitor, onClose, onSaved }) {
  const editing = Boolean(monitor);
  const [form, setForm] = useState(
    editing
      ? Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, monitor[k]]))
      : DEFAULTS
  );
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    setFormError('');

    const payload = {
      ...form,
      intervalSeconds: Number(form.intervalSeconds),
      expectedStatus: Number(form.expectedStatus),
      failureThreshold: Number(form.failureThreshold),
      timeoutMs: Number(form.timeoutMs),
    };

    try {
      const res = editing
        ? await api.patch(`/monitors/${monitor._id}`, payload)
        : await api.post('/monitors', payload);
      onSaved(res.data.monitor);
    } catch (err) {
      const fields = fieldErrors(err);
      setErrors(fields);
      if (!Object.keys(fields).length) setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const field = (key, label, input, hint) => (
    <label className="field">
      <span className="field-label">{label}</span>
      {input}
      {hint && !errors[key] && <span className="field-hint">{hint}</span>}
      {errors[key] && <span className="field-error">{errors[key]}</span>}
    </label>
  );

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="modal card" onSubmit={submit} noValidate>
        <h2>{editing ? 'Edit monitor' : 'Add monitor'}</h2>

        {formError && <div className="alert alert-error">{formError}</div>}

        {field('name', 'Name', <input value={form.name} onChange={set('name')} placeholder="Production API" autoFocus />)}
        {field('url', 'URL', <input value={form.url} onChange={set('url')} placeholder="https://api.example.com/health" />)}

        <div className="row">
          {field(
            'intervalSeconds',
            'Check every',
            <select value={form.intervalSeconds} onChange={set('intervalSeconds')}>
              {INTERVALS.map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
          )}
          {field(
            'expectedStatus',
            'Expected status',
            <input type="number" value={form.expectedStatus} onChange={set('expectedStatus')} />
          )}
        </div>

        <details>
          <summary>Advanced</summary>
          <div className="row">
            {field(
              'method',
              'Method',
              <select value={form.method} onChange={set('method')}>
                <option>GET</option>
                <option>HEAD</option>
              </select>
            )}
            {field(
              'failureThreshold',
              'Failures before incident',
              <input type="number" min="1" max="10" value={form.failureThreshold} onChange={set('failureThreshold')} />,
              'Avoids false alarms from one-off blips'
            )}
            {field(
              'timeoutMs',
              'Timeout (ms)',
              <input type="number" value={form.timeoutMs} onChange={set('timeoutMs')} />
            )}
          </div>
        </details>

        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving...' : editing ? 'Save changes' : 'Add monitor'}
          </button>
        </div>
      </form>
    </div>
  );
}
