import { editorCommitSchema, editorDocumentSchema, editorDraftSchema, type CommandHandler, type CommandReader, type EditorDocument,
  type EditorDraft, type RecordChange, type RecordReference, type WorldCommand } from '@dnd/contracts';

export type EditorValidation = { ok: true; data: unknown } | { ok: false; errors: Record<string, string> };
export interface EditorServices {
  schemas: Readonly<Record<string, (raw: Readonly<Record<string, string>>, reader: CommandReader) => EditorValidation>>;
  /** Authority-supplied identity/time; never copied from renderer input. */
  metadata(): { timestamp: string; actor: string; source: string };
  /** Required integration point for reservations, built-in sources and other domain ownership rules. */
  authorize(reader: CommandReader, command: Extract<WorldCommand, { operation: 'editor.commit' }>): void;
}
const same = (a: RecordReference, b: RecordReference) => a.kind === b.kind && a.recordId === b.recordId;

/** Install only with trusted aggregate validators and ownership policy. No renderer-supplied validation. */
export function createEditorHandler(services: EditorServices): CommandHandler {
  return (reader, input) => {
    if (input.operation !== 'editor.commit') throw new Error('Wrong editor operation');
    const payload = editorCommitSchema.parse(input.payload);
    const { target, draftId, schemaId, raw } = payload;
    const expected = (ref: RecordReference) => {
      const expectation = input.expectedRecordVersions.find(e => same(e, ref));
      if (!expectation) throw new Error('Editor read dependency requires a version expectation');
      return expectation;
    };
    const checked: CommandReader = {
      list: kind => {
        const records = reader.list(kind);
        for (const record of records) expected(record);
        return records;
      },
      get: ref => { expected(ref); return reader.get(ref); },
      linksFrom: ref => { expected(ref); return reader.linksFrom(ref); },
      assetsFor: (ref, version) => { expected(ref); return reader.assetsFor(ref, version); },
    };
    const draftRef = { kind: 'draft' as const, recordId: draftId };
    const current = checked.get(target);
    const previous = checked.get(draftRef);
    const oldDraft = previous ? editorDraftSchema.parse(JSON.parse(previous.json)) : undefined;
    if (oldDraft && (oldDraft.formatVersion !== 1 || !same(oldDraft.target, target) || oldDraft.schemaId !== schemaId ||
      oldDraft.metadata.ownerSessionId !== payload.ownerSessionId)) throw new Error('Draft identity cannot be rebound');
    const oldDocument = current ? editorDocumentSchema.parse(JSON.parse(current.json)) : undefined;
    if (oldDocument && (oldDocument.formatVersion !== 1 || oldDocument.state !== 'valid' || oldDocument.schemaId !== schemaId ||
      oldDocument.metadata.ownerSessionId !== payload.ownerSessionId)) throw new Error('Incompatible or differently owned document');
    if (payload.ownerSessionId) {
      const session = checked.get({ kind: 'session', recordId: payload.ownerSessionId });
      if (!session || JSON.parse(session.json).status !== 'in-progress') throw new Error('Session is missing or complete');
    }
    const authorization: unknown = services.authorize(checked, input);
    if (authorization && typeof (authorization as { then?: unknown }).then === 'function') throw new Error('Editor authorization must be synchronous');
    const validator = Object.hasOwn(services.schemas, schemaId) ? services.schemas[schemaId] : undefined;
    if (!validator) throw new Error('Editor schema is not installed');
    let result = validator(Object.freeze({ ...raw }), checked);
    if (!result || typeof result.ok !== 'boolean' || 'then' in result) throw new Error('Invalid synchronous editor validation');
    const links = [...new Map(payload.links.map(link => [link.kind + ':' + link.recordId, link])).values()];
    for (const link of links) {
      if (!same(link, target) && !checked.get(link)) result = { ok: false, errors: { ...(result.ok ? {} : result.errors), '$links': 'Unavailable document reference' } };
    }
    const apply = payload.mode === 'apply' && result.ok;
    const comparison = apply ? oldDocument?.raw : oldDraft?.raw ?? oldDocument?.raw;
    const comparisonRef = apply || !previous ? target : draftRef;
    const normalizeLinks = (refs: readonly RecordReference[]) => JSON.stringify(refs.filter(ref =>
      !(ref.kind === 'session' && ref.recordId === payload.ownerSessionId)).map(ref => ref.kind + ':' + ref.recordId).sort());
    const oldLinks = !apply && oldDraft ? oldDraft.links : checked.linksFrom(target);
    const changedFields = [...new Set([...Object.keys(comparison ?? {}), ...Object.keys(raw)])]
      .filter(field => comparison?.[field] !== raw[field]);
    if (normalizeLinks(oldLinks) !== normalizeLinks(links)) changedFields.push('$links');
    if (JSON.stringify(checked.assetsFor(comparisonRef)) !== JSON.stringify([...new Set(payload.assets)].sort())) changedFields.push('$assets');
    const metadata = { ...services.metadata(),
      changedFields: changedFields.sort(),
      ...(payload.ownerSessionId ? { ownerSessionId: payload.ownerSessionId } : {}),
    };
    if (!Number.isFinite(Date.parse(metadata.timestamp)) || !metadata.actor || !metadata.source) throw new Error('Invalid editor metadata');
    const draft: EditorDraft = { formatVersion: 1, schemaId, state: apply ? 'applied' : 'draft', target, links,
      baseVersion: expected(target).version, raw, errors: result.ok ? {} : result.errors, metadata };
    const changes: RecordChange[] = [{ reference: draftRef, value: { documentVersion: 1, json: JSON.stringify(editorDraftSchema.parse(draft)) }, assets: payload.assets,
      links: payload.ownerSessionId ? [{ kind: 'session' as const, recordId: payload.ownerSessionId }] : [] }];
    if (apply && result.ok) {
      const document: EditorDocument = { formatVersion: 1, schemaId, state: 'valid', raw, data: editorDocumentSchema.shape.data.parse(result.data), metadata };
      changes.push({ reference: target, value: { documentVersion: 1, json: JSON.stringify(editorDocumentSchema.parse(document)) },
        assets: payload.assets, links: [...links, ...(payload.ownerSessionId && !links.some(link => link.kind === 'session' && link.recordId === payload.ownerSessionId) ? [{ kind: 'session' as const, recordId: payload.ownerSessionId }] : [])] });
    }
    return { changes };
  };
}
