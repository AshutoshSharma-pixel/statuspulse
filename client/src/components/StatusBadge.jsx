const LABELS = {
  up: 'Up',
  down: 'Down',
  unknown: 'Pending',
  paused: 'Paused',
  open: 'Ongoing',
  resolved: 'Resolved',
  operational: 'All systems operational',
  degraded: 'Service disruption',
};

export default function StatusBadge({ status, label }) {
  return (
    <span className={`badge badge-${status}`}>
      <span className="dot" />
      {label || LABELS[status] || status}
    </span>
  );
}
