import { S3Client } from '@aws-sdk/client-s3';
let client: S3Client | undefined;
export function s3Client() {
  if (!client) {
    const key = process.env.S3_ACCESS_KEY_ID;
    const secret = process.env.S3_SECRET_ACCESS_KEY;
    client = new S3Client({
      region: process.env.S3_REGION || 'us-east-1',
      endpoint: process.env.S3_ENDPOINT || undefined,
      forcePathStyle: !!process.env.S3_ENDPOINT,
      ...(key && secret ? { credentials: { accessKeyId: key, secretAccessKey: secret } } : {}),
    });
  }
  return client;
}
export function s3Bucket() {
  if (!process.env.S3_BUCKET) throw new Error('S3_BUCKET is required for attachments');
  return process.env.S3_BUCKET;
}
