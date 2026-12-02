export function jsonDepth(value: unknown): number {
  if (value === null || typeof value !== 'object') {
    return 1;
  }
  const children = Object.values(value as object);
  return 1 + Math.max(1, ...children.map(jsonDepth));
}

export function parseJson(text: string, maxDepth: number): unknown {
  try {
    const value: unknown = JSON.parse(text);
    return jsonDepth(value) > maxDepth ? undefined : value;
  } catch {
    return undefined;
  }
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
