export type ParsedScalePayload = {
  rawText: string;
  crateCode: string | null;
  weightKg: number | null;
};

const CRATE_TOKEN_REGEX =
  /(^|[\s|,:;(\["'\/])([Cc][Rr])([-\s|_]*)([0-9OoIilSsB]{4})(?=$|[\s|,:;)\]"'.!?\/])/g;

const STICKER_SEGMENT_REGEX =
  /(?:^|[\s|,:;(\["'])((?:max|maximum|min|minimum|cap|capacity|tare|div|model)(?=$|[\s|,:;=.)\]"'!?])|(?:e|d)\s*=)/i;

const STICKER_PREFIX_ONLY_REGEX =
  /^(?:(?:max|maximum|min|minimum|cap|capacity|tare|div|model)\s*:?|(?:e|d)\s*=)$/i;

const INLINE_STICKER_CLAUSE_REGEX =
  /(?:^|[\s,;])(?:(?:max|maximum|min|minimum|cap|capacity|tare|div|model)\s*[:=]?\s*-?\d+(?:[.,]\d+)?\s*(?:kgs?\.?|g\b)?|(?:e|d)\s*=\s*-?\d+(?:[.,]\d+)?\s*(?:kgs?\.?|g\b)?)/gi;

const KG_MATCH_REGEX =
  /(?:^|[\s|,:;(\["'=\/])(-?\d+(?:[.,]\d+)?)\s*kgs?\.?(?=$|[\s|,:;)\]"'!?])/gi;

const PURE_NUMBER_REGEX = /^-?\d+(?:[.,]\d+)?$/;
const PURE_KG_REGEX = /^kgs?\.?$/i;
const ENDS_WITH_NUMBER_REGEX = /(?:^|\s)-?\d+(?:[.,]\d+)?$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeOcrDigit(ch: string): string {
  switch (ch) {
    case 'O':
    case 'o':
      return '0';
    case 'I':
    case 'i':
    case 'l':
      return '1';
    case 'S':
    case 's':
      return '5';
    case 'B':
      return '8';
    default:
      return ch;
  }
}

function normalizeWeightNumber(raw: unknown): number | null {
  let num: number;

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      return null;
    }
    num = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed === '') {
      return null;
    }

    const withoutUnit = trimmed.replace(/\s*kgs?\.?$/i, '').trim();
    if (!PURE_NUMBER_REGEX.test(withoutUnit)) {
      return null;
    }

    const normalizedStr = withoutUnit.replace(',', '.');
    const parsed = Number(normalizedStr);
    if (!Number.isFinite(parsed)) {
      return null;
    }
    num = parsed;
  } else {
    return null;
  }

  if (num < -0.5 || num > 500) {
    return null;
  }

  if (num < 0) {
    return 0;
  }

  const rounded = Math.round(num * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

function extractAndStripCrateCodes(input: string): {
  crateCode: string | null;
  strippedText: string;
} {
  let working = input;
  let firstCrateCode: string | null = null;

  CRATE_TOKEN_REGEX.lastIndex = 0;
  let match = CRATE_TOKEN_REGEX.exec(working);

  while (match !== null) {
    const leadingBoundary = match[1];
    const separator = match[3];
    const rawSuffix = match[4];

    const hasSeparator = separator.length > 0;
    const hasDigit = /\d/.test(rawSuffix);

    // Avoid false positives on plain English words like "CRISIS" when no separator or digit is present
    if (!hasSeparator && !hasDigit) {
      match = CRATE_TOKEN_REGEX.exec(working);
      continue;
    }

    let normalizedDigits = '';
    for (let i = 0; i < rawSuffix.length; i++) {
      normalizedDigits += normalizeOcrDigit(rawSuffix[i]);
    }

    if (/^\d{4}$/.test(normalizedDigits)) {
      if (firstCrateCode === null) {
        firstCrateCode = `CR-${normalizedDigits}`;
      }

      const tokenStart = match.index + leadingBoundary.length;
      const tokenEnd = match.index + match[0].length;
      working = `${working.slice(0, tokenStart)} ${working.slice(tokenEnd)}`;
      CRATE_TOKEN_REGEX.lastIndex = 0;
    }

    match = CRATE_TOKEN_REGEX.exec(working);
  }

  return {
    crateCode: firstCrateCode,
    strippedText: working,
  };
}

function buildMergedSegments(textWithoutCrates: string): string[] {
  const rawSegments = textWithoutCrates
    .split(/[|\r\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const merged: string[] = [];

  for (let i = 0; i < rawSegments.length; i++) {
    const current = rawSegments[i];
    const next = i + 1 < rawSegments.length ? rawSegments[i + 1] : null;

    if (
      next !== null &&
      PURE_KG_REGEX.test(next) &&
      ENDS_WITH_NUMBER_REGEX.test(current)
    ) {
      const combined = `${current} ${next}`;
      if (
        merged.length > 0 &&
        STICKER_PREFIX_ONLY_REGEX.test(merged[merged.length - 1])
      ) {
        merged[merged.length - 1] = `${merged[merged.length - 1]} ${combined}`;
      } else {
        merged.push(combined);
      }
      i += 1;
      continue;
    }

    merged.push(current);
  }

  return merged;
}

function findFirstValidKgInText(text: string): number | null {
  KG_MATCH_REGEX.lastIndex = 0;
  let match = KG_MATCH_REGEX.exec(text);

  while (match !== null) {
    const candidate = normalizeWeightNumber(match[1]);
    if (candidate !== null) {
      return candidate;
    }
    match = KG_MATCH_REGEX.exec(text);
  }

  return null;
}

function parseWeightFromSegments(textWithoutCrates: string): number | null {
  const segments = buildMergedSegments(textWithoutCrates);

  // Priority 1: Clean segments (no sticker keywords) with explicit kg unit
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    if (STICKER_SEGMENT_REGEX.test(segment)) {
      continue;
    }

    const found = findFirstValidKgInText(segment);
    if (found !== null) {
      return found;
    }
  }

  // Priority 2: Mixed segments with inline sticker phrases removed, then look for kg unit
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    if (!STICKER_SEGMENT_REGEX.test(segment)) {
      continue;
    }

    const cleaned = segment.replace(INLINE_STICKER_CLAUSE_REGEX, ' ').trim();
    if (cleaned.length > 0 && !STICKER_SEGMENT_REGEX.test(cleaned)) {
      const found = findFirstValidKgInText(cleaned);
      if (found !== null) {
        return found;
      }
    }
  }

  // Priority 3: Fallback to standalone numeric tokens only (never substrings inside hyphenated dates/codes)
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    if (STICKER_SEGMENT_REGEX.test(segment)) {
      continue;
    }

    const tokens = segment.split(/\s+/);
    let skipNextNumber = false;

    for (let j = 0; j < tokens.length; j++) {
      const rawToken = tokens[j];
      const trimmedToken = rawToken.replace(/^[,;(\["']+|[)\]"',;!?]+$/g, '');
      const cleanToken =
        trimmedToken.endsWith('.') && trimmedToken.indexOf('.') === trimmedToken.length - 1
          ? trimmedToken.slice(0, -1)
          : trimmedToken;

      if (STICKER_PREFIX_ONLY_REGEX.test(cleanToken)) {
        skipNextNumber = true;
        continue;
      }

      if (skipNextNumber) {
        skipNextNumber = false;
        continue;
      }

      if (PURE_NUMBER_REGEX.test(cleanToken)) {
        const candidate = normalizeWeightNumber(cleanToken);
        if (candidate !== null) {
          return candidate;
        }
      }
    }
  }

  return null;
}

function parseFromPlainText(rawText: string): ParsedScalePayload {
  const trimmed = rawText.trim();
  if (trimmed.length === 0) {
    return {
      rawText: '',
      crateCode: null,
      weightKg: null,
    };
  }

  const { crateCode, strippedText } = extractAndStripCrateCodes(trimmed);
  const weightKg = parseWeightFromSegments(strippedText);

  return {
    rawText: trimmed,
    crateCode,
    weightKg,
  };
}

function extractTextCandidate(obj: Record<string, unknown>): string | null {
  const candidates = [obj.rawText, obj.raw_text, obj.text, obj.payload];
  for (let i = 0; i < candidates.length; i++) {
    const val = candidates[i];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return null;
}

export function parseScalePayload(rawBody: string): ParsedScalePayload {
  const trimmedBody = rawBody.trim();
  if (trimmedBody.length === 0) {
    return {
      rawText: '',
      crateCode: null,
      weightKg: null,
    };
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(trimmedBody);
  } catch {
    return parseFromPlainText(trimmedBody);
  }

  if (typeof parsedJson === 'string') {
    return parseFromPlainText(parsedJson);
  }

  if (!isPlainObject(parsedJson)) {
    return parseFromPlainText(trimmedBody);
  }

  // Unwrap Node-RED style nested payload objects (up to 2 levels)
  let resolvedObj: Record<string, unknown> = parsedJson;
  if (isPlainObject(resolvedObj.payload)) {
    resolvedObj = { ...resolvedObj, ...resolvedObj.payload };
    if (isPlainObject(resolvedObj.payload)) {
      resolvedObj = { ...resolvedObj, ...resolvedObj.payload };
    }
  }

  const textCandidate = extractTextCandidate(resolvedObj);
  const parsedFromText =
    textCandidate !== null ? parseFromPlainText(textCandidate) : null;

  const directCrateField =
    resolvedObj.crateId ?? resolvedObj.crate_code ?? resolvedObj.crateCode;
  let crateCode: string | null = null;
  if (typeof directCrateField === 'string' && directCrateField.trim().length > 0) {
    crateCode = extractAndStripCrateCodes(directCrateField).crateCode;
  } else if (parsedFromText !== null) {
    crateCode = parsedFromText.crateCode;
  }

  const hasDirectWeightKey =
    resolvedObj.weightKg !== undefined || resolvedObj.weight_kg !== undefined;
  const directWeightRaw =
    resolvedObj.weightKg !== undefined
      ? resolvedObj.weightKg
      : resolvedObj.weight_kg;

  let weightKg: number | null = null;
  if (
    hasDirectWeightKey &&
    directWeightRaw !== null &&
    directWeightRaw !== undefined &&
    !(typeof directWeightRaw === 'string' && directWeightRaw.trim() === '')
  ) {
    weightKg = normalizeWeightNumber(directWeightRaw);
  } else if (parsedFromText !== null) {
    weightKg = parsedFromText.weightKg;
  }

  const displayRawText =
    textCandidate ??
    `${crateCode ?? '--'} | ${
      weightKg !== null ? `${weightKg.toFixed(2)} kg` : '--'
    }`;

  return {
    rawText: displayRawText,
    crateCode,
    weightKg,
  };
}