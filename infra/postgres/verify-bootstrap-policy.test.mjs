import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifyBootstrapPolicy } from './verify-bootstrap-policy.mjs';

const environment = {
  deployment_branch_policy: { custom_branch_policies: true, protected_branches: false },
  protection_rules: [{ type: 'required_reviewers', reviewers: [{ type: 'User' }] }],
};
const branch = { name: 'main', type: 'branch' };
const policies = { total_count: 1, branch_policies: [branch] };
const json = (body, options) => Response.json(body, options);

function fixture(responses) {
  const requests = [];
  const delays = [];
  return {
    requests,
    delays,
    options: {
      async request(url, options) {
        requests.push({ url, options });
        return responses.shift();
      },
      async wait(delay) {
        delays.push(delay);
      },
    },
  };
}

test('reads both production policy endpoints using only the injected token', async () => {
  const { requests, options } = fixture([json(environment), json(policies)]);
  await verifyBootstrapPolicy('synthetic-token', options);
  assert.equal(requests.length, 2);
  assert.match(requests[0].url, /\/environments\/production$/);
  assert.match(requests[1].url, /\/production\/deployment-branch-policies\?per_page=2$/);
  for (const { options } of requests) {
    assert.equal(options.headers.Authorization, 'Bearer synthetic-token');
    assert.equal(options.redirect, 'error');
  }
});

test('refuses missing credentials and forbidden access without falling back to anonymous requests', async () => {
  const { requests, delays, options } = fixture([json({ message: 'Forbidden' }, { status: 403 })]);
  await assert.rejects(verifyBootstrapPolicy('', options), /requires its read-only GITHUB_TOKEN/);
  assert.equal(requests.length, 0);
  await assert.rejects(verifyBootstrapPolicy('synthetic-token', options), /denied access \(HTTP 403\)/);
  assert.equal(requests.length, 1);
  assert.deepEqual(delays, []);
});

test('honors Retry-After once on a rate-limited request without skipping policy validation', async () => {
  const limited = json({}, { status: 403, headers: { 'retry-after': '2' } });
  const { requests, delays, options } = fixture([json(environment), limited, json(policies)]);
  await verifyBootstrapPolicy('synthetic-token', options);
  assert.equal(requests[1].url, requests[2].url);
  assert.deepEqual(delays, [2000]);
});

test('fails closed if GitHub continues to throttle the authenticated request', async () => {
  const limited = () => json({ message: 'secondary rate limit' }, { status: 403 });
  const { requests, delays, options } = fixture([limited(), limited()]);
  await assert.rejects(verifyBootstrapPolicy('synthetic-token', options), /API rate limit/);
  assert.equal(requests.length, 2);
  assert.deepEqual(delays, [60_000]);
});

test('reports a long primary-rate-limit window without starting an unbounded wait', async () => {
  const headers = {
    'x-ratelimit-remaining': '0',
    'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 600),
  };
  const { requests, delays, options } = fixture([json({}, { status: 403, headers })]);
  await assert.rejects(verifyBootstrapPolicy('synthetic-token', options), /API rate limit/);
  assert.equal(requests.length, 1);
  assert.deepEqual(delays, []);
});

test('rejects missing reviewers, broadened branch policy, and malformed policy responses', async () => {
  for (const invalidEnvironment of [
    { ...environment, protection_rules: [] },
    { ...environment, protection_rules: [{ type: 'required_reviewers', reviewers: [] }] },
    { ...environment, deployment_branch_policy: { custom_branch_policies: true, protected_branches: true } },
  ]) {
    await assert.rejects(
      verifyBootstrapPolicy('synthetic-token', fixture([json(invalidEnvironment)]).options),
      /require at least one reviewer/,
    );
  }
  for (const invalidPolicies of [
    { ...policies, branch_policies: [{ ...branch, type: 'tag' }] },
    { ...policies, branch_policies: [{ ...branch, name: '*' }] },
    { total_count: 2, branch_policies: [branch, { name: 'release', type: 'branch' }] },
  ]) {
    await assert.rejects(
      verifyBootstrapPolicy('synthetic-token', fixture([json(environment), json(invalidPolicies)]).options),
      /exactly the main branch and no tags/,
    );
  }
  await assert.rejects(
    verifyBootstrapPolicy('synthetic-token', fixture([new Response('invalid JSON')]).options),
    /did not return usable policy data/,
  );
});
