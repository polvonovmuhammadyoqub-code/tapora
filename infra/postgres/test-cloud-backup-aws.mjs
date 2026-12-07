#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [, , ...args] = process.argv;
const option = (flag) => args[args.indexOf(flag) + 1];
assert.ok(process.env.TAPORA_S3_FIXTURE);
assert.equal(option('--bucket'), 'tapora-synthetic-backup');
assert.equal(option('--expected-bucket-owner'), '111111111111');
const command = option('s3api');
if (command === 'get-public-access-block') {
  console.log(JSON.stringify({ PublicAccessBlockConfiguration: {
    BlockPublicAcls: true, IgnorePublicAcls: true, BlockPublicPolicy: true,
    RestrictPublicBuckets: !process.env.TAPORA_S3_PUBLIC,
  } }));
} else if (command === 'get-bucket-policy-status') {
  console.log('{"PolicyStatus":{"IsPublic":false}}');
} else if (command === 'get-bucket-versioning') {
  console.log('{"Status":"Enabled"}');
} else {
  const key = option('--key');
  assert.match(key, /^tapora\/retail\/[a-f0-9]{40}\/[-Ta-z0-9Z]+\/(database\.dump|source\.manifest)\.age$/);
  const stored = join(process.env.TAPORA_S3_FIXTURE, key.replaceAll('/', '_'));
  if (command === 'put-object') {
    const bytes = readFileSync(option('--body'));
    assert.equal(bytes.subarray(0, 21).toString(), 'age-encryption.org/v1');
    assert.equal(option('--if-none-match'), '*');
    assert.equal(option('--server-side-encryption'), 'AES256');
    assert.equal(option('--checksum-sha256'), createHash('sha256').update(bytes).digest('base64'));
    writeFileSync(stored, bytes, { flag: 'wx' });
    console.log('synthetic-object-version');
  } else if (command === 'get-object') {
    assert.equal(option('--version-id'), 'synthetic-object-version');
    assert.equal(option('--checksum-mode'), 'ENABLED');
    const bytes = readFileSync(stored);
    if (process.env.TAPORA_S3_TAMPER) bytes[bytes.length - 1] ^= 1;
    writeFileSync(args.at(-1), bytes, { flag: 'wx' });
  } else {
    assert.fail('Unexpected synthetic storage command');
  }
}
