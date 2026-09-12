const INPUT_OUTPUT_BYTES = 16 * 1024;
const RUN_BYTES = 128 * 1024;
/** Reserved for observations that end in failure; never drawn down by successful model or tool payloads. */
const DIAGNOSTIC_BYTES = 32 * 1024;

type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export interface CapturedObservationContent {
  value: JsonValue | undefined;
  /** Size of the safe projection before budget truncation, never of raw credentials. */
  originalBytes: number;
  capturedBytes: number;
  truncated: boolean;
}

const jsonBytes = (value: JsonValue): number => Buffer.byteLength(JSON.stringify(value), 'utf8');
const omittedKey = (key: string): boolean =>
  /authorization|password|secret|apikey|accesstoken|refreshtoken|credential|cookie|signature|privatekey|base64|binary|imagedata|thinking|reasoning/i.test(
    key.replace(/[-_]/g, ''),
  ) || /^(auth|token|image|bytes)$/i.test(key);

function safeText(text: string): string {
  return text.replace(/data:[^\s)"<>]+/gi, '[omitted binary]').replace(/https?:\/\/[^\s<>"\])]+/gi, match => {
    try {
      const url = new URL(match);
      url.username = '';
      url.password = '';
      for (const key of [...url.searchParams.keys()]) {
        if (omittedKey(key) || /^(x-amz-|x-goog-|sig$|key$)/i.test(key)) url.searchParams.delete(key);
      }
      return url.toString();
    } catch {
      return '[invalid URL]';
    }
  });
}

function project(value: unknown, ancestors = new Set<object>()): JsonValue | undefined {
  if (typeof value === 'string') return safeText(value);
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value !== 'object' || value instanceof Error || ArrayBuffer.isView(value) || value instanceof ArrayBuffer)
    return undefined;
  if (ancestors.has(value)) return undefined;
  if (
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) !== Object.prototype &&
    Object.getPrototypeOf(value) !== null
  )
    return undefined;
  if (
    'type' in value &&
    typeof value.type === 'string' &&
    /^(image|input_image|image_url|thinking|reasoning)$/.test(value.type)
  )
    return undefined;
  ancestors.add(value);
  let result: JsonValue;
  if (Array.isArray(value)) {
    result = value.flatMap(item => {
      const safe = project(item, ancestors);
      return safe === undefined ? [] : [safe];
    });
  } else {
    const entries: [string, JsonValue][] = [];
    for (const [key, item] of Object.entries(value)) {
      if (omittedKey(key)) continue;
      const safe = project(item, ancestors);
      if (safe !== undefined) entries.push([key, safe]);
    }
    result = Object.fromEntries(entries);
  }
  ancestors.delete(value);
  return result;
}

/** Keep JSON structure intact: shorten text and omit fields/items that no longer fit. */
function fit(value: JsonValue, budget: number): JsonValue | undefined {
  if (jsonBytes(value) <= budget) return value;
  if (typeof value === 'string') {
    if (budget < 2) return undefined;
    const characters = Array.from(value);
    let low = 0;
    let high = characters.length;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (jsonBytes(characters.slice(0, middle).join('')) <= budget) low = middle;
      else high = middle - 1;
    }
    return characters.slice(0, low).join('');
  }
  if (value === null || typeof value !== 'object' || budget < 2) return undefined;
  let remaining = budget - 2;
  if (Array.isArray(value)) {
    const result: JsonValue[] = [];
    for (const item of value) {
      const comma = result.length > 0 ? 1 : 0;
      const fitted = fit(item, remaining - comma);
      if (fitted === undefined) continue;
      result.push(fitted);
      remaining -= jsonBytes(fitted) + comma;
    }
    return result;
  }
  const entries: [string, JsonValue][] = [];
  for (const [key, item] of Object.entries(value)) {
    const overhead = jsonBytes(key) + 1 + (entries.length > 0 ? 1 : 0);
    const fitted = fit(item, remaining - overhead);
    if (fitted === undefined) continue;
    entries.push([key, fitted]);
    remaining -= overhead + jsonBytes(fitted);
  }
  return Object.fromEntries(entries);
}

/** Create once per run so root, model and tool observations share a content budget. */
export function createObservationContent(
  captureContent: boolean,
  totalBytes = RUN_BYTES,
  diagnosticBytes = DIAGNOSTIC_BYTES,
): {
  capture(value: unknown): CapturedObservationContent | undefined;
  /** Failure evidence explains a run after the fact; large model inputs must not be able to starve it. */
  captureDiagnostics(value: unknown): CapturedObservationContent | undefined;
} {
  const pools = {
    general: Math.min(RUN_BYTES, Math.max(0, totalBytes)),
    diagnostics: Math.min(DIAGNOSTIC_BYTES, Math.max(0, diagnosticBytes)),
  };
  function take(pool: keyof typeof pools, value: unknown): CapturedObservationContent | undefined {
    if (!captureContent) return undefined;
    const safe = project(value);
    if (safe === undefined) return undefined;
    const originalBytes = jsonBytes(safe);
    const captured = fit(safe, Math.min(INPUT_OUTPUT_BYTES, pools[pool]));
    const capturedBytes = captured === undefined ? 0 : jsonBytes(captured);
    pools[pool] -= capturedBytes;
    return { value: captured, originalBytes, capturedBytes, truncated: capturedBytes < originalBytes };
  }
  return {
    capture: value => take('general', value),
    captureDiagnostics: value => take('diagnostics', value),
  };
}
