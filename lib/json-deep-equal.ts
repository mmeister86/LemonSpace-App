function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Structural equality for JSON-like values (primitives, arrays, plain objects).
 * Key order is irrelevant, an `undefined` property equals a missing property,
 * and `NaN` equals `NaN`.
 *
 * Only for JSON-shaped values. Map, Set, Date, ArrayBuffer and typed arrays
 * are compared as plain objects (by own enumerable keys), so two different
 * instances can compare equal when they are not.
 */
export function isJsonDeepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a === "number" && typeof b === "number") {
    return Number.isNaN(a) && Number.isNaN(b);
  }

  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!isJsonDeepEqual(a[i], b[i])) return false;
    }
    return true;
  }

  if (isPlainRecord(a) && isPlainRecord(b)) {
    for (const key of Object.keys(a)) {
      if (!isJsonDeepEqual(a[key], b[key])) return false;
    }
    for (const key of Object.keys(b)) {
      if (!(key in a) && b[key] !== undefined) return false;
    }
    return true;
  }

  return false;
}
