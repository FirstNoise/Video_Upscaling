export function assetUrl(absPath: string, version: string | number | null = null) {
  const norm = absPath.replace(/\\/g, "/");
  const baseUrl = `file:///${encodeURI(norm)}`;

  if (version == null || version === "") {
    return baseUrl;
  }

  return `${baseUrl}?v=${encodeURIComponent(String(version))}`;
}
