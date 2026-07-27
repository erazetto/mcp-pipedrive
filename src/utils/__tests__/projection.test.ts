import { describe, it, expect } from 'vitest';
import {
  applyCompact,
  applySelect,
  parseSelect,
  hasProjection,
  projectResult,
  PROJECTION_ARG_NAMES,
  PROJECTION_SCHEMA_PROPERTIES,
} from '../projection.js';

describe('parseSelect', () => {
  it('splits a comma-separated string', () => {
    expect(parseSelect('id,title,value')).toEqual(['id', 'title', 'value']);
  });

  it('trims whitespace around entries', () => {
    expect(parseSelect(' id , title ')).toEqual(['id', 'title']);
  });

  it('accepts an array and flattens embedded commas', () => {
    expect(parseSelect(['id,title', 'value'])).toEqual(['id', 'title', 'value']);
  });

  it('returns null for non-string, non-array input', () => {
    expect(parseSelect(123)).toBeNull();
    expect(parseSelect(undefined)).toBeNull();
    expect(parseSelect(null)).toBeNull();
    expect(parseSelect({ id: true })).toBeNull();
  });

  it('returns null when nothing survives trimming', () => {
    expect(parseSelect('  ,  ')).toBeNull();
    expect(parseSelect('')).toBeNull();
  });

  it('ignores non-string entries inside an array', () => {
    expect(parseSelect(['id', 42, null])).toEqual(['id']);
  });
});

describe('applyCompact', () => {
  it('drops null, undefined, empty string, empty array and empty object', () => {
    const input = { a: null, b: undefined, c: '', d: [], e: {}, f: 'keep' };
    expect(applyCompact(input)).toEqual({ f: 'keep' });
  });

  it('preserves 0 and false, which carry meaning', () => {
    // A deal value of 0 and active_flag false must survive: stripping them
    // would change what the response says, not just how big it is.
    expect(applyCompact({ value: 0, active_flag: false })).toEqual({
      value: 0,
      active_flag: false,
    });
  });

  it('recurses into nested objects and arrays', () => {
    const input = { outer: { inner: { keep: 1, drop: null }, gone: '' }, list: [{ x: null, y: 2 }] };
    expect(applyCompact(input)).toEqual({ outer: { inner: { keep: 1 } }, list: [{ y: 2 }] });
  });

  it('drops a nested object that becomes empty after cleaning', () => {
    expect(applyCompact({ a: { b: null }, c: 1 })).toEqual({ c: 1 });
  });

  it('leaves primitives untouched', () => {
    expect(applyCompact('text')).toBe('text');
    expect(applyCompact(7)).toBe(7);
  });
});

describe('applySelect', () => {
  it('projects each record of a data array', () => {
    const result = { success: true, data: [{ id: 1, junk: 'x' }, { id: 2, junk: 'y' }] };
    expect(applySelect(result, ['id'])).toEqual({ success: true, data: [{ id: 1 }, { id: 2 }] });
  });

  it('projects a single data object', () => {
    expect(applySelect({ success: true, data: { id: 1, junk: 'x' } }, ['id'])).toEqual({
      success: true,
      data: { id: 1 },
    });
  });

  it('preserves pagination metadata so follow-up paging still works', () => {
    const pagination = { start: 0, limit: 100, more_items_in_collection: true, next_start: 100 };
    const result = { success: true, data: [{ id: 1, junk: 'x' }], additional_data: { pagination } };
    expect(applySelect(result, ['id'])).toEqual({
      success: true,
      data: [{ id: 1 }],
      additional_data: { pagination },
    });
  });

  it('resolves dot-paths and keys the output by the path verbatim', () => {
    const result = { data: [{ id: 1, owner_id: { id: 9, name: 'Eduardo', email: 'e@x.io' } }] };
    expect(applySelect(result, ['id', 'owner_id.name'])).toEqual({
      data: [{ id: 1, 'owner_id.name': 'Eduardo' }],
    });
  });

  it('omits paths that do not resolve', () => {
    expect(applySelect({ data: { id: 1 } }, ['id', 'missing', 'a.b.c'])).toEqual({
      data: { id: 1 },
    });
  });

  it('stops cleanly when a dot-path runs through a non-object', () => {
    expect(applySelect({ data: { owner_id: 42 } }, ['owner_id.name'])).toEqual({ data: {} });
  });

  it('drops related_objects, which duplicates referenced records', () => {
    const result = {
      success: true,
      data: [{ id: 1, junk: 'x' }],
      related_objects: { user: { 9: { name: 'Eduardo' } } },
    };
    expect(applySelect(result, ['id'])).toEqual({ success: true, data: [{ id: 1 }] });
  });

  it('keeps related_objects when no projection is requested', () => {
    const result = { data: [{ id: 1 }], related_objects: { user: {} } };
    expect(projectResult(result, {})).toEqual(result);
  });

  it('projects a bare top-level array', () => {
    expect(applySelect([{ id: 1, junk: 2 }], ['id'])).toEqual([{ id: 1 }]);
  });

  it('projects an envelope that has no data key', () => {
    expect(applySelect({ id: 7, junk: 1 }, ['id'])).toEqual({ id: 7 });
  });

  it('leaves a null data payload alone', () => {
    expect(applySelect({ success: true, data: null }, ['id'])).toEqual({
      success: true,
      data: null,
    });
  });

  it('passes through non-object records inside data', () => {
    expect(applySelect({ data: [1, 'two', null] }, ['id'])).toEqual({ data: [1, 'two', null] });
  });
});

describe('hasProjection', () => {
  it('is false for an empty or irrelevant argument set', () => {
    expect(hasProjection({})).toBe(false);
    expect(hasProjection({ select: '', compact: false })).toBe(false);
  });

  it('is true when either parameter is meaningfully set', () => {
    expect(hasProjection({ select: 'id' })).toBe(true);
    expect(hasProjection({ compact: true })).toBe(true);
  });

  it('treats a non-literal-true compact as off', () => {
    expect(hasProjection({ compact: 'yes' })).toBe(false);
  });
});

describe('projectResult', () => {
  it('returns the input untouched when nothing is requested', () => {
    const input = { a: 1, b: null };
    expect(projectResult(input, {})).toEqual(input);
  });

  it('applies select then compact', () => {
    const result = { data: [{ id: 1, note: null, owner_id: { name: 'Eduardo' } }] };
    expect(projectResult(result, { select: 'id,note,owner_id.name', compact: true })).toEqual({
      data: [{ id: 1, 'owner_id.name': 'Eduardo' }],
    });
  });

  it('shrinks a realistic wide-record list payload substantially', () => {
    // Mirrors the shape that motivated this module: many fields per record,
    // most of them empty, plus a related_objects block that does not shrink
    // with the records.
    const record = {
      id: 1,
      title: 'Deal',
      value: 0,
      owner_id: { id: 9, name: 'Eduardo', email: 'e@x.io', has_pic: 0, active_flag: true },
      ...Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`custom_${i}`, null])),
    };
    const payload = {
      success: true,
      data: Array.from({ length: 50 }, () => ({ ...record })),
      additional_data: { pagination: { start: 0, limit: 50, more_items_in_collection: false } },
      related_objects: {
        user: { 9: { id: 9, name: 'Eduardo', email: 'e@x.io', locale: 'en_US' } },
      },
    };

    const before = JSON.stringify(payload, null, 2).length;
    const projected = projectResult(payload, {
      select: 'id,title,value,owner_id.name',
      compact: true,
    });
    const after = JSON.stringify(projected).length;

    expect(after).toBeLessThan(before / 10);
    // value: 0 must survive the compaction.
    const first = (projected as { data: Array<Record<string, unknown>> }).data[0];
    expect(first.value).toBe(0);
    expect(first['owner_id.name']).toBe('Eduardo');
    expect(
      (projected as { additional_data: { pagination: unknown } }).additional_data.pagination
    ).toEqual({ start: 0, limit: 50, more_items_in_collection: false });
  });
});

describe('MCP text-content envelopes', () => {
  // Some handlers return `{ content: [{ type: 'text', text: '<json>' }] }`
  // instead of a bare payload, and the server wraps that a second time. The
  // records live inside the JSON string, so projecting the envelope directly
  // would match nothing and silently return `{}`.
  const envelope = (payload: unknown) => ({
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
  });

  it('projects the payload carried inside the envelope', () => {
    const result = envelope({ success: true, data: [{ id: 90, name: 'Ignacio', junk: 'x' }] });
    const projected = projectResult(result, { select: 'id,name' }) as {
      content: Array<{ text: string }>;
    };
    expect(JSON.parse(projected.content[0].text)).toEqual({
      success: true,
      data: [{ id: 90, name: 'Ignacio' }],
    });
  });

  it('preserves the envelope structure and sibling item fields', () => {
    const result = {
      content: [{ type: 'text', text: JSON.stringify({ data: [{ id: 1, junk: 2 }] }) }],
      isError: false,
    };
    const projected = projectResult(result, { select: 'id' }) as Record<string, unknown>;
    expect(projected.isError).toBe(false);
    expect((projected.content as Array<{ type: string }>)[0].type).toBe('text');
  });

  it('leaves an item alone when its text is not JSON', () => {
    const result = { content: [{ type: 'text', text: 'plain error message' }] };
    expect(projectResult(result, { select: 'id' })).toEqual(result);
  });

  it('applies compact inside the envelope', () => {
    const result = envelope({ data: [{ id: 1, note: null, tags: [] }] });
    const projected = projectResult(result, { compact: true }) as {
      content: Array<{ text: string }>;
    };
    expect(JSON.parse(projected.content[0].text)).toEqual({ data: [{ id: 1 }] });
  });

  it('does not mistake a regular payload that happens to have a content field', () => {
    // `content` here is a string, not an array of text items, so this is an
    // ordinary record and must be projected directly.
    const result = { data: { id: 1, content: 'a note body', junk: 2 } };
    expect(projectResult(result, { select: 'id,content' })).toEqual({
      data: { id: 1, content: 'a note body' },
    });
  });

  it('returns the envelope untouched when no projection is requested', () => {
    const result = envelope({ data: [{ id: 1, junk: null }] });
    expect(projectResult(result, {})).toEqual(result);
  });
});

describe('schema surface', () => {
  it('exposes exactly the argument names it owns', () => {
    expect(PROJECTION_ARG_NAMES).toEqual(['select', 'compact']);
  });

  it('does not claim the name "fields", which Pipedrive search tools already use', () => {
    expect(Object.keys(PROJECTION_SCHEMA_PROPERTIES)).not.toContain('fields');
  });
});
