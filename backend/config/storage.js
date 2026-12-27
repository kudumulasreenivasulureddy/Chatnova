// Cloud Backup storage configuration.
//
// By default, backups are written to backend/backups/ on local disk — this works with
// zero configuration so the app runs fully offline/locally.
//
// TODO(you): To use real cloud storage (recommended for production, since local disk
// backups are lost if the server is redeployed/ephemeral), create an S3-compatible bucket
// (AWS S3, Cloudflare R2, Backblaze B2, etc.) and set:
//
//   BACKUP_PROVIDER=s3
//   S3_BUCKET=your-bucket-name
//   S3_REGION=ap-south-1
//   S3_ACCESS_KEY_ID=your-access-key
//   S3_SECRET_ACCESS_KEY=your-secret-key
//   S3_ENDPOINT=            # optional — set this for R2/B2/MinIO, leave blank for real AWS S3
//
// When these are unset, the app automatically uses the local-disk provider — no code changes needed.

export const backupConfig = {
  provider: process.env.BACKUP_PROVIDER || "local",
  s3: {
    bucket: process.env.S3_BUCKET || "",
    region: process.env.S3_REGION || "ap-south-1",
    accessKeyId: process.env.S3_ACCESS_KEY_ID || "",
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || "",
    endpoint: process.env.S3_ENDPOINT || undefined,
  },
};

export function isS3Configured() {
  return (
    backupConfig.provider === "s3" &&
    backupConfig.s3.bucket &&
    backupConfig.s3.accessKeyId &&
    backupConfig.s3.secretAccessKey
  );
}
