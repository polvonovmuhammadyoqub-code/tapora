import { setTimeout as sleep } from 'node:timers/promises';

const environmentUrl = 'https://api.github.com/repos/polvonovmuhammadyoqub-code/tapora/environments/production';
const maxWait = 60;

function retryDelay(response) {
  const retryAfter = response.headers.get('retry-after');
  if (retryAfter !== null && /^\d+$/.test(retryAfter)) return Math.max(1, Number(retryAfter));
  const reset = response.headers.get('x-ratelimit-reset');
  if (response.headers.get('x-ratelimit-remaining') === '0' && reset !== null && /^\d+$/.test(reset)) {
    return Math.max(1, Number(reset) - Math.floor(Date.now() / 1000) + 1);
  }
  return maxWait;
}

export async function verifyBootstrapPolicy(token, { request = fetch, wait = sleep } = {}) {
  if (!token) throw new Error('The policy job requires its read-only GITHUB_TOKEN.');

  async function readPolicy(path, label, allowRetry = true) {
    let response;
    try {
      response = await request(environmentUrl + path, {
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: 'Bearer ' + token,
          'X-GitHub-Api-Version': '2022-11-28',
        },
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new Error(label + ': GitHub API request failed or timed out.');
    }
    const payload = await response.json().catch(() => null);
    if (response.status === 200 && payload) return payload;

    const limited = response.status === 429 || (response.status === 403 && (
      response.headers.get('x-ratelimit-remaining') === '0' ||
      response.headers.has('retry-after') ||
      /rate limit/i.test(payload?.message ?? '')
    ));
    if (limited) {
      const delay = retryDelay(response);
      if (allowRetry && delay <= maxWait) {
        await wait(delay * 1_000);
        return readPolicy(path, label, false);
      }
      throw new Error(label + ': GitHub API rate limit (HTTP ' + response.status + '). Retry the workflow after the limit resets.');
    }
    if (response.status === 401 || response.status === 403) {
      throw new Error(label + ': GitHub API denied access (HTTP ' + response.status + '). Check the job token and Actions read permission.');
    }
    throw new Error(label + ': GitHub API did not return usable policy data (HTTP ' + response.status + ').');
  }

  const environment = await readPolicy('', 'Production environment');
  if (environment.deployment_branch_policy?.custom_branch_policies !== true ||
      environment.deployment_branch_policy.protected_branches !== false ||
      !Array.isArray(environment.protection_rules) ||
      !environment.protection_rules.some((rule) =>
        rule?.type === 'required_reviewers' && Array.isArray(rule.reviewers) && rule.reviewers.length > 0)) {
    throw new Error('Production must use selected branches and require at least one reviewer.');
  }

  const policies = await readPolicy('/deployment-branch-policies?per_page=2', 'Production branch policies');
  if (policies.total_count !== 1 || !Array.isArray(policies.branch_policies) ||
      policies.branch_policies.length !== 1 || policies.branch_policies[0]?.name !== 'main' ||
      policies.branch_policies[0].type !== 'branch') {
    throw new Error('Production must allow exactly the main branch and no tags.');
  }
}

if (import.meta.main) {
  try {
    await verifyBootstrapPolicy(process.env.GITHUB_TOKEN);
    console.log('Production reviewer requirement and main-only deployment policy verified.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
