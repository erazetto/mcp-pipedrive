/**
 * Response projection: `select` and `compact`.
 *
 * Pipedrive returns very wide objects. A deal carries ~97 fields, and on a real
 * account roughly 59% of them come back null or empty on any given record. The
 * upstream API exposes no field-selection parameter, so every list call pays for
 * the full shape. Measured against a live account, `deals_list(status=open,
 * limit=100)` serialized to 533 KB and did not fit in a model context window.
 *
 * These helpers run server-side, after the handler resolves and before the
 * result is serialized, so they apply uniformly to every read tool without
 * touching the ~250 individual tool definitions.
 *
 * Measured on that same 100-deal payload:
 *   - compact only                              1.85x smaller
 *   - select of 15 top-level fields             5.48x smaller
 *   - select using dot-paths (owner_id.name)   25.35x smaller
 *
 * Dot-paths dominate because owner_id, org_id and person_id are each a nested
 * object of a dozen-plus fields when only the name is usually wanted.
 */

/** Values treated as "empty" by compact. */
function isEmptyValue(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (value === '') return true;
  if (Array.isArray(value)) return value.length === 0;
  // Note: 0 and false are deliberately NOT empty. A deal value of 0 and an
  // active_flag of false are both meaningful, and stripping them would change
  // the meaning of the response rather than just its size.
  if (typeof value === 'object') return Object.keys(value as object).length === 0;
  return false;
}

/**
 * Recursively drop null/undefined/empty-string/empty-array/empty-object values.
 * Preserves 0, false, and any populated structure.
 */
export function applyCompact<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => applyCompact(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
      const cleaned = applyCompact(raw);
      if (isEmptyValue(cleaned)) continue;
      out[key] = cleaned;
    }
    return out as unknown as T;
  }
  return value;
}

/** Resolve a dot-path (e.g. "owner_id.name") against an object. */
function resolvePath(source: Record<string, unknown>, path: string): unknown {
  if (!path.includes('.')) return source[path];
  let current: unknown = source;
  for (const segment of path.split('.')) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

/**
 * Project a single record down to the requested paths.
 *
 * Output keys are the paths verbatim, so "owner_id.name" yields the key
 * "owner_id.name" rather than a rebuilt nested object. Flat keys keep the
 * payload small, which is the point of asking for a projection at all.
 * Paths that resolve to undefined are omitted.
 */
function projectRecord(record: unknown, paths: string[]): unknown {
  // Non-objects (a bare array of ids, a string) have nothing to project.
  if (record === null || typeof record !== 'object' || Array.isArray(record)) {
    return record;
  }
  const source = record as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const path of paths) {
    const value = resolvePath(source, path);
    if (value !== undefined) out[path] = value;
  }
  return out;
}

/** Normalize the `select` argument into a clean list of paths. */
export function parseSelect(raw: unknown): string[] | null {
  let parts: string[];
  if (typeof raw === 'string') {
    parts = raw.split(',');
  } else if (Array.isArray(raw)) {
    parts = raw.flatMap((entry) => (typeof entry === 'string' ? entry.split(',') : []));
  } else {
    return null;
  }
  const paths = parts.map((part) => part.trim()).filter((part) => part.length > 0);
  return paths.length > 0 ? paths : null;
}

/**
 * Apply `select` to the payload of a tool result.
 *
 * Targets the records the caller actually asked for and leaves the response
 * envelope alone: `success` and `additional_data` (which carries pagination)
 * must survive intact, or follow-up paging breaks.
 *
 * `related_objects` is the one exception. Pipedrive appends it as a
 * denormalized expansion of every user, organization and person referenced by
 * the records, and it does not shrink when the records do. On a 100-deal list
 * it measured 64 KB, which is 85% of the output once a projection has trimmed
 * the records themselves. Since `select` is an explicit enumeration of what the
 * caller wants, and dot-paths (`owner_id.name`) read nested values straight off
 * each record, the block is redundant here. Documented on the `select`
 * parameter so its removal is never a surprise; omit `select` to get it back.
 */
export function applySelect(result: unknown, paths: string[]): unknown {
  if (Array.isArray(result)) {
    return result.map((item) => projectRecord(item, paths));
  }
  if (result === null || typeof result !== 'object') return result;

  const envelope = result as Record<string, unknown>;
  if ('data' in envelope) {
    const data = envelope.data;
    const projected = Array.isArray(data)
      ? data.map((item) => projectRecord(item, paths))
      : projectRecord(data, paths);
    const { related_objects: _dropped, ...rest } = envelope;
    return { ...rest, data: projected };
  }
  return projectRecord(envelope, paths);
}

export interface ProjectionArgs {
  select?: unknown;
  compact?: unknown;
}

/** True when the caller asked for any projection at all. */
export function hasProjection(args: ProjectionArgs): boolean {
  return parseSelect(args.select) !== null || args.compact === true;
}

interface TextContentItem {
  type: string;
  text: string;
  [key: string]: unknown;
}

/**
 * Detect the MCP content envelope that some handlers return instead of a bare
 * payload: `{ content: [{ type: 'text', text: '<json>' }] }`.
 *
 * Those tools build the envelope themselves and the server wraps the result a
 * second time, so the real records sit inside a JSON string one level down.
 * Projecting the envelope as if it were a record would match nothing and
 * return `{}`, silently discarding the response.
 */
function asTextEnvelope(value: unknown): TextContentItem[] | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const content = (value as Record<string, unknown>).content;
  if (!Array.isArray(content) || content.length === 0) return null;
  const items = content.filter(
    (item): item is TextContentItem =>
      item !== null &&
      typeof item === 'object' &&
      typeof (item as TextContentItem).text === 'string'
  );
  return items.length === content.length ? items : null;
}

/** Apply the projection to the payload carried inside a text envelope. */
function projectTextEnvelope(
  envelope: Record<string, unknown>,
  items: TextContentItem[],
  args: ProjectionArgs,
  indent: number | undefined
): unknown {
  const content = items.map((item) => {
    let payload: unknown;
    try {
      payload = JSON.parse(item.text);
    } catch {
      // Not JSON (a plain message, an error string). Nothing to project.
      return item;
    }
    return { ...item, text: JSON.stringify(projectPayload(payload, args), null, indent) };
  });
  return { ...envelope, content };
}

/** Run `select` then `compact` over a bare payload, in that order. */
function projectPayload(payload: unknown, args: ProjectionArgs): unknown {
  let out = payload;
  const paths = parseSelect(args.select);
  if (paths) out = applySelect(out, paths);
  if (args.compact === true) out = applyCompact(out);
  return out;
}

/**
 * Apply the requested projection to a tool result.
 *
 * Returns the input untouched when nothing was requested, so tools that are
 * called without `select` or `compact` behave exactly as before.
 */
export function projectResult(result: unknown, args: ProjectionArgs): unknown {
  if (!hasProjection(args)) return result;

  const items = asTextEnvelope(result);
  if (items) {
    const indent = args.compact === true ? undefined : 2;
    return projectTextEnvelope(result as Record<string, unknown>, items, args, indent);
  }
  return projectPayload(result, args);
}

/**
 * Schema fragment injected into every read tool.
 *
 * `fields` was not an option here: Pipedrive's own item-search endpoints
 * already take a `fields` parameter to scope which columns are searched, and
 * ~19 tools in this server declare it. Reusing the name would silently
 * shadow it.
 */
export const PROJECTION_SCHEMA_PROPERTIES: Record<string, unknown> = {
  select: {
    type: 'string',
    description:
      'Comma-separated fields to keep in the response, e.g. "id,title,value,owner_id.name". ' +
      'Supports dot-paths for nested objects, and output keys are the paths verbatim. ' +
      'Strongly recommended on list calls: Pipedrive records carry ~97 fields each, and ' +
      'selecting only what is needed has measured 5x-25x smaller responses. ' +
      'Pagination metadata in additional_data is always preserved. ' +
      'Note: setting select also drops the related_objects block, which duplicates ' +
      'referenced users/orgs/persons; read those inline with dot-paths instead, or omit ' +
      'select to keep the block.',
  },
  compact: {
    type: 'boolean',
    description:
      'Drop null and empty values from the response and skip pretty-printing. ' +
      'Measured ~1.85x smaller on real deal payloads. Preserves 0 and false, which are ' +
      'meaningful values. Combine with select for the largest reduction.',
  },
};

/** Property names this module owns; stripped from args before the handler runs. */
export const PROJECTION_ARG_NAMES = Object.keys(PROJECTION_SCHEMA_PROPERTIES);
