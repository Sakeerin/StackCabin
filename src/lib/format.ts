export function formatBytes(value: number | bigint): string {
  const bytes = Number(value);
  if (!bytes) return "—";
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), 3);
  return `${(bytes / 1024 ** i).toFixed(i ? 1 : 0)} ${["B", "KB", "MB", "GB"][i]}`;
}
