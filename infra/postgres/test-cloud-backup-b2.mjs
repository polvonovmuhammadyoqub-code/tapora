#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const [, , ...args] = process.argv;
const option = (flag) => args[args.indexOf(flag) + 1];
const url = new URL(args.at(-1));
const call = url.pathname.split('/').at(-1);
const bucket = '1234567890abcdef12345678';
const name = 'tapora-synthetic-backup';
const account = 'aabbccddeeff';
const root = process.env.TAPORA_B2_FIXTURE;
const nonce = ['synthetic', process.pid, Date.now()].join('-');
const capabilities = ['listBuckets','listFiles','readBucketEncryption','readBucketRetentions',
  'readFiles','readFileRetentions','writeFiles'];
const encryption = { mode: 'SSE-B2', algorithm: 'AES256' };
const auth = readFileSync(0, 'utf8');
const json = (value) => console.log(JSON.stringify(value));
const checkRequest = (expectedAuth, expectedHost) => {
  assert.equal(url.hostname, expectedHost);
  assert.equal(auth, 'header = "Authorization: ' + expectedAuth + '"\n');
};
const query = (key) => {
  assert.ok(args.includes('--get'));
  const [name, ...value] = option('--data-urlencode').split('=');
  assert.equal(name, key);
  return value.join('=');
};
const load = (fileId) => {
  assert.match(fileId, /^synthetic-\d+-\d+$/);
  return JSON.parse(readFileSync(join(root, fileId + '.json'), 'utf8'));
};
assert.ok(root);
assert.equal(args[0], '-q');
assert.equal(option('--proto'), '=https');

switch (call) {
  case 'b2_authorize_account':
    checkRequest('Basic ' + Buffer.from('synthetic-key-id:synthetic-key').toString('base64'), 'api.backblazeb2.com');
    json({ accountId: account, authorizationToken: 'synthetic-account-token', apiInfo: { storageApi: {
      allowed: { buckets: [{ id: bucket, name }], namePrefix: 'tapora/retail/',
        capabilities: process.env.TAPORA_B2_ELEVATED ? [...capabilities,'deleteFiles'] : capabilities },
      apiUrl: 'https://api001.backblazeb2.com', downloadUrl: 'https://f001.backblazeb2.com',
    } } });
    break;
  case 'b2_list_buckets':
    checkRequest('synthetic-account-token', 'api001.backblazeb2.com');
    assert.deepEqual(JSON.parse(option('--json')), { accountId: account, bucketId: bucket });
    json({ buckets: [{ bucketId: bucket, bucketName: name,
      bucketType: process.env.TAPORA_B2_PUBLIC ? 'allPublic' : 'allPrivate',
      defaultServerSideEncryption: { isClientAuthorizedToRead: true, value: encryption },
      fileLockConfiguration: { isClientAuthorizedToRead: true, value: {
        isFileLockEnabled: true, defaultRetention: { mode: 'compliance', period: { duration: 7, unit: 'days' } },
      } },
    }] });
    break;
  case 'b2_get_upload_url':
    checkRequest('synthetic-account-token', 'api001.backblazeb2.com');
    assert.equal(query('bucketId'), bucket);
    json({ bucketId: bucket, authorizationToken: 'synthetic-upload-token',
      uploadUrl: process.env.TAPORA_B2_WRONG_UPLOAD_HOST
        ? 'https://example.invalid/b2api/v4/b2_upload_file'
        : 'https://pod-000-1005-03.backblaze.com/b2api/v4/b2_upload_file?cvt=c001_v0001005_t0027&bucket=' + bucket });
    break;
  case 'b2_upload_file': {
    checkRequest('synthetic-upload-token', 'pod-000-1005-03.backblaze.com');
    assert.equal(url.searchParams.get('bucket'), bucket);
    assert.equal(option('--request'), 'POST');
    const headers = args.filter((_, index) => args[index - 1] === '--header');
    const header = (key) => headers.find((item) => item.startsWith(key + ': ')).slice(key.length + 2);
    const fileName = header('X-Bz-File-Name');
    assert.match(fileName, /^tapora\/retail\/[a-f0-9]{40}\/[-Ta-z0-9Z]+\/(database\.dump|source\.manifest)\.age$/);
    const bytes = readFileSync(option('--data-binary').slice(1));
    assert.equal(bytes.subarray(0,21).toString(), 'age-encryption.org/v1');
    const contentSha1 = createHash('sha1').update(bytes).digest('hex');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    assert.equal(header('X-Bz-Content-Sha1'), contentSha1);
    assert.equal(header('X-Bz-Info-sha256'), sha256);
    writeFileSync(join(root, nonce + '.age'), bytes, { flag: 'wx' });
    writeFileSync(join(root, nonce + '.json'), JSON.stringify({
      bucketId: bucket, fileId: nonce, fileName, contentLength: bytes.length, contentSha1,
      fileInfo: { sha256 }, serverSideEncryption: encryption,
    }), { flag: 'wx' });
    json({ fileId: nonce });
    break;
  }
  case 'b2_get_file_info': {
    checkRequest('synthetic-account-token', 'api001.backblazeb2.com');
    const item = load(query('fileId'));
    json({ ...item, fileRetention: { isClientAuthorizedToRead: true, value: {
      mode: process.env.TAPORA_B2_UNLOCKED ? 'governance' : 'compliance',
      retainUntilTimestamp: Date.now() + 7 * 86400000,
    } } });
    break;
  }
  case 'b2_download_file_by_id': {
    checkRequest('synthetic-account-token', 'f001.backblazeb2.com');
    const item = load(query('fileId'));
    assert.equal(Number(option('--max-filesize')), item.contentLength);
    assert.ok(dirname(option('--output')).startsWith('/dev/shm/tapora-cloud-backup.'));
    const bytes = readFileSync(join(root, item.fileId + '.age'));
    if (process.env.TAPORA_B2_TAMPER) bytes[bytes.length - 1] ^= 1;
    writeFileSync(option('--output'), bytes, { flag: 'wx' });
    break;
  }
  default: assert.fail('Unexpected synthetic B2 request');
}
