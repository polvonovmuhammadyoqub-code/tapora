const match = /^([a-f0-9]{40})\|(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)\|([a-f0-9]{64})$/
  .exec(process.env.BACKUP_ATTESTATION ?? '');
const [, release, timestamp] = match ?? [];
const takenAt = Date.parse(timestamp);
const age = Date.now() - takenAt;

if (!release || release !== process.env.RELEASE_SHA || !Number.isFinite(takenAt) ||
    new Date(takenAt).toISOString() !== timestamp.replace('Z', '.000Z') || age < 0 || age > 24 * 60 * 60 * 1_000) {
  console.error('Apply requires a restore-verified backup recorded for this exact release and taken within the last 24 hours.');
  process.exitCode = 1;
} else {
  console.log('Fresh backup attestation for the pinned retail release is present.');
}
