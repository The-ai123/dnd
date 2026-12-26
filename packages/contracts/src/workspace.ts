import { z } from 'zod';
import { idSchema, recordReferenceSchema } from './domain';
export const homeTools = ['Play', 'Areas', 'Party & Characters', 'Library', 'Sessions & Notes', 'Quests', 'World & Locations', 'Loot & Shops', 'History & Replay', 'Data & Backups', 'Settings'] as const;
export const workspaceTabSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('home') }).strict(),
  z.object({ type: z.literal('tool'), tool: z.enum([...homeTools, 'World Manager']) }).strict(),
  z.object({ type: z.literal('record'), reference: recordReferenceSchema }).strict(),
]);
export type WorkspaceTab = z.infer<typeof workspaceTabSchema>;
export function tabKey(tab: WorkspaceTab): string { return tab.type === 'home' ? 'home' : tab.type === 'tool' ? tab.tool : `${tab.reference.kind}:${tab.reference.recordId}`; }
export const tabStateSchema = z.object({ tabs: z.array(workspaceTabSchema).min(1), focus: z.string() }).strict().superRefine((s, ctx) => {
  const keys = s.tabs.map(tabKey);
  if (new Set(keys).size !== keys.length || !keys.includes('home') || !keys.includes(s.focus)) ctx.addIssue({ code: 'custom', message: 'Tabs must be unique, include Home and contain focus' });
});
const name = z.string().trim().min(1).max(120);
export const workspaceActionSchema = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('load') }).strict(),
  z.object({ operation: z.literal('choose') }).strict(),
  z.object({ operation: z.literal('create-world'), worldInstanceId: idSchema, name, description: z.string().max(100000).default(''), imagePath: z.string().min(1).optional(), folder: z.string().min(1) }).strict(),
  z.object({ operation: z.literal('open-folder'), folder: z.string().min(1) }).strict(),
  z.object({ operation: z.literal('locate'), worldInstanceId: idSchema, folder: z.string().min(1) }).strict(),
  z.object({ operation: z.literal('remove-recent'), worldInstanceId: idSchema }).strict(),
  z.object({ operation: z.literal('open-world'), worldInstanceId: idSchema }).strict(),
  z.object({ operation: z.literal('open-campaign'), worldInstanceId: idSchema, campaignId: idSchema }).strict(),
  z.object({ operation: z.literal('create-campaign'), worldInstanceId: idSchema, campaignId: idSchema, commandId: idSchema, name, description: z.string().max(100000).default(''), imagePath: z.string().min(1).optional() }).strict(),
  z.object({ operation: z.literal('open-tab'), worldInstanceId: idSchema, campaignId: idSchema, tab: workspaceTabSchema }).strict(),
  z.object({ operation: z.literal('close-tab'), worldInstanceId: idSchema, campaignId: idSchema, key: z.string() }).strict(),
]);
export type WorkspaceAction = z.input<typeof workspaceActionSchema>;
export const workspaceViewSchema = z.object({
  worlds: z.array(z.object({ worldInstanceId: idSchema, name: z.string(), folder: z.string(), available: z.boolean(), lastOpened: z.string().nullable(), campaigns: z.array(z.object({ id: idSchema, name: z.string() }).strict()) }).strict()),
  active: z.object({ worldInstanceId: idSchema, campaignId: idSchema.nullable() }).strict().nullable(),
  campaigns: z.array(z.object({ id: idSchema, name: z.string() }).strict()),
  layout: tabStateSchema,
  records: z.array(z.object({ key: z.string(), name: z.string(), available: z.boolean(), ownerSessionId: idSchema.nullable() }).strict()),
  home: z.object({ party: z.array(z.object({ id: idSchema, name: z.string(), hp: z.number(), maxHp: z.number() }).strict()), sessions: z.array(z.object({ id: idSchema, title: z.string(), status: z.string(), startedAt: z.string() }).strict()), areas: z.array(z.object({ id: idSchema, name: z.string(), kind: z.string() }).strict()), activity: z.array(z.object({ key: z.string(), name: z.string(), revision: z.number(), timestamp: z.string().nullable(), change: z.string() }).strict()) }).strict(),
}).strict();
export type WorkspaceView = z.infer<typeof workspaceViewSchema>;
