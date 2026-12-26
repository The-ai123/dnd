import { DomainRejection, sessionDocumentSchema, type CommandHandler, type WorldCommand } from '@dnd/contracts';

/** Reversals are materialized from immutable storage history, never from renderer-supplied changes. */
export function sessionHistoryHandlers(now: () => string): Partial<Record<WorldCommand['operation'], CommandHandler>> {
  const complete: CommandHandler = (reader, command) => {
    if (command.operation !== 'session.complete') throw new DomainRejection('Expected session completion');
    const reference = { kind: 'session' as const, recordId: command.sessionId };
    const record = reader.get(reference);
    if (!record) throw new DomainRejection('Session does not exist');
    const document = sessionDocumentSchema.parse(JSON.parse(record.json));
    if (document.status !== 'in-progress') throw new DomainRejection('Completed sessions are read-only');
    const next = sessionDocumentSchema.parse({ ...document, status: 'complete', completedAt: now() });
    return { changes: [{ reference, value: { documentVersion: 1, json: JSON.stringify(next) },
      links: reader.linksFrom(reference), assets: reader.assetsFor(reference) }] };
  };
  const reversal: CommandHandler = () => { throw new DomainRejection('History-aware storage is required'); };
  return { 'session.complete': complete, 'session.undo': reversal, 'session.redo': reversal };
}
