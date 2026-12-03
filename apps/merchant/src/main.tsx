import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Profile, StaffReceipt } from '@tapora/shared';
import { AuthWorkspace, formatDate, formatMoney, NonFiscal, Notice, useResource } from '@tapora/shared/ui';
import '@tapora/shared/theme.css';

function Sales({ token }: { token: string }) {
  const { data: profile, error: profileError } = useResource<Profile>('/me', token);
  const [selection, setSelection] = useState('');
  const merchants = profile?.memberships.filter(({ role }) => role === 'OWNER' || role === 'MANAGER');
  const id = selection || merchants?.[0]?.merchantId;
  const { data: receipts, error } = useResource<StaffReceipt[]>(id ? `/merchants/${id}/receipts` : null, token);
  if (profileError) return <Notice error>{profileError}</Notice>;
  if (!profile) return <Notice>Loading your merchant access…</Notice>;
  if (!id) return <Notice>Your account has no merchant manager or owner membership.</Notice>;

  return (
    <section className="panel stack">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2>Recent receipts</h2>
        <label>Merchant
          <select value={id} onChange={(event) => setSelection(event.target.value)}>
            {merchants?.map((merchant) => (
              <option key={merchant.merchantId} value={merchant.merchantId}>{merchant.merchantName}</option>
            ))}
          </select>
        </label>
      </div>
      {error ? <Notice error>{error}</Notice> : !receipts ? <Notice>Loading recent receipts…</Notice> :
        receipts.length === 0 ? <Notice>This merchant has no receipts yet.</Notice> : (
          <ul>
            {receipts.map((receipt) => (
              <li key={receipt.id} className="receipt-row">
                <div className="min-w-0 break-all">
                  <strong>{receipt.externalSaleId}</strong>
                  <p className="muted">{receipt.storeName} · {formatDate(receipt.occurredAt)}</p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="muted">{receipt.isClaimed ? 'Claimed' : 'Unclaimed'}</span>
                  <NonFiscal /><strong>{formatMoney(receipt.totalTiyin)}</strong>
                </div>
              </li>
            ))}
          </ul>
        )}
    </section>
  );
}

createRoot(document.getElementById('root')!).render(
  <AuthWorkspace section="Merchant" title="Merchant receipts" description="Review recent sales and see which digital receipts customers have saved.">
    {(session) => <Sales token={session.access_token} />}
  </AuthWorkspace>,
);
