import { createRoot } from 'react-dom/client';
import type { ClaimChannel } from '@tapora/shared';
import { AuthWorkspace } from '@tapora/shared/ui';
import '@tapora/shared/theme.css';
import { ClaimView, CustomerDashboard, ReceiptDetailView } from './CustomerApp';
import { LandingPage } from './LandingPage';

const path = location.pathname;
const channel: ClaimChannel | null = path === '/claim' ? 'QR' : path === '/pair' ? 'NFC' : null;
const detailId = /^\/receipt\/([a-f0-9-]+)$/i.exec(path)?.[1];
const fragment = new URLSearchParams(location.hash.slice(1));
const suppliedToken = channel ? fragment.get('t') ?? '' : '';
if (suppliedToken) history.replaceState(null, '', path);

const isLandingEligible = !channel && !detailId;

createRoot(document.getElementById('root')!).render(
  <AuthWorkspace
    section="Receipts"
    wide
    hintEmail="customer@tapora.test"
    title={channel ? 'Claim a receipt' : detailId ? 'Receipt details' : 'TAPORA'}
    description={
      channel
        ? 'Sign in with your pilot account to save your checkout receipt.'
        : 'View non-fiscal digital receipt copies from participating stores.'
    }
    unauthenticatedRender={
      isLandingEligible ? ({ signInCard }) => <LandingPage signInCard={signInCard} /> : undefined
    }
  >
    {(session) =>
      channel ? (
        <ClaimView accessToken={session.access_token} channel={channel} suppliedToken={suppliedToken} />
      ) : detailId ? (
        <ReceiptDetailView accessToken={session.access_token} id={detailId} />
      ) : (
        <CustomerDashboard
          accessToken={session.access_token}
          userId={session.user.id}
          userEmail={session.user.email}
        />
      )
    }
  </AuthWorkspace>,
);
