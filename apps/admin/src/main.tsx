import { createRoot } from 'react-dom/client';
import type { AuditEntry } from '@tapora/shared';
import { AuthWorkspace, formatDate, Notice, useResource } from '@tapora/shared/ui';
import '@tapora/shared/theme.css';

const labels = {
  RECEIPT_INGESTED: 'Receipt recorded',
  CLAIM_ISSUED: 'Handoff issued',
  RECEIPT_CLAIMED: 'Receipt claimed',
};

function Audit({ token }: { token: string }) {
  const { data, error } = useResource<AuditEntry[]>('/admin/audit', token);
  if (error) return <Notice error>{error}</Notice>;
  if (!data) return <Notice>Loading audit history…</Notice>;
  return (
    <section className="panel stack">
      <h2>Recent activity</h2>
      {data.length === 0 ? <Notice>No audit activity yet.</Notice> : (
        <ul>
          {data.map((entry) => (
            <li key={entry.id} className="receipt-row">
              <div className="min-w-0">
                <strong>{labels[entry.action]}</strong>
                <p className="muted">{entry.merchantName} · {entry.actorType === 'USER' ? 'User' : 'Terminal'}</p>
                <p className="muted break-all">{entry.resourceId}</p>
              </div>
              <span className="muted">{formatDate(entry.createdAt)} UZT</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

createRoot(document.getElementById('root')!).render(
  <AuthWorkspace section="Admin" title="Platform audit" description="Review recent receipt and handoff events across the pilot.">
    {(session) => <Audit token={session.access_token} />}
  </AuthWorkspace>,
);
