import { createRoot } from 'react-dom/client';
import type { ClaimChannel } from '@tapora/shared';
import { AppProviders, AuthWorkspace, PasswordRecoveryPage } from '@tapora/shared/ui';
import '@tapora/shared/theme.css';
import { ClaimView, CustomerDashboard, ReceiptDetailView } from './CustomerApp';
import { LandingPage } from './LandingPage';
import { ConnectHandoff, GuestHandoff, WalletHandoff } from './GuestHandoff';
import {
  hasTelegramContinuation, TelegramAuthorizePage, TelegramCallbackPage, TelegramReceiptLanding, TelegramSettings, TelegramSignIn,
} from './TelegramAccess';

const path = location.pathname;
const channel: ClaimChannel | null = path === '/claim' ? 'QR' : path === '/pair' ? 'NFC' : null;
const tapId = /^\/tap\/([a-f0-9-]{36})$/i.exec(path)?.[1];
const handoff = /^\/handoff\/([a-f0-9-]{36})(\/save)?$/i.exec(path);
const detailId = /^\/receipt\/([a-f0-9-]+)$/i.exec(path)?.[1];
const telegramReceipt = path === '/telegram/receipt';
const recovery = path === '/account/recovery';
const params = new URLSearchParams(location.search);
const fragment = new URLSearchParams(location.hash.slice(1));
const providerFailed = ['error', 'error_code', 'error_description'].some((key) => params.has(key) || fragment.has(key));
const callback = path === '/telegram/callback' || (path === '/' && hasTelegramContinuation() &&
  (params.has('code') || providerFailed));
const suppliedToken = channel || telegramReceipt ? fragment.get('t') ?? '' : '';
const qrCode = path === '/handoff' ? fragment.get('code') ?? undefined : undefined;
if (qrCode || suppliedToken) history.replaceState(null, '', path);
const code = (callback || recovery) && !providerFailed ? params.get('code') : null;
if (callback || recovery) history.replaceState(null, '', callback ? '/telegram/callback' : path);

const isLandingEligible = !channel && !detailId && !telegramReceipt;

createRoot(document.getElementById('root')!).render(
  handoff?.[2] ? <WalletHandoff id={handoff[1]!} /> :
  handoff ? <AppProviders><GuestHandoff id={handoff[1]!} /></AppProviders> :
  path === '/handoff' || tapId ? <AppProviders><ConnectHandoff terminalPublicId={tapId} qrCode={qrCode} /></AppProviders> :
  path === '/telegram/authorize' ? <AppProviders><TelegramAuthorizePage /></AppProviders> :
  recovery ? <PasswordRecoveryPage code={code} /> :
  callback ? <AppProviders><TelegramCallbackPage code={code} providerFailed={providerFailed} /></AppProviders> :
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
    renderSignIn={({ client, config, emailCard }) => config.telegram ?
      <TelegramSignIn client={client} emailCard={emailCard} fragment={suppliedToken} /> : emailCard}
  >
    {(session, { client, config }) =>
      channel ? (
        <ClaimView accessToken={session.access_token} channel={channel} suppliedToken={suppliedToken} />
      ) : telegramReceipt ? (
        <TelegramReceiptLanding accessToken={session.access_token} fragment={suppliedToken} />
      ) : detailId ? (
        <ReceiptDetailView accessToken={session.access_token} id={detailId} />
      ) : (
        <CustomerDashboard
          accessToken={session.access_token}
          userId={session.user.id}
          userEmail={session.user.email}
          telegramSettings={config.telegram && <TelegramSettings
            client={client} accessToken={session.access_token} email={session.user.email}
          />}
        />
      )
    }
  </AuthWorkspace>,
);
