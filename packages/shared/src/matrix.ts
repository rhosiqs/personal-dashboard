import type { MatrixRule, QuadrantId } from "./schemas.js";
import type { TTTask } from "./api.js";
import { dateKeyInZone } from "./time.js";

export type Placement = QuadrantId | "unsorted";

export type MatrixContext = {
  now: Date;
  timezone: string;
  inboxId: string | null;
  inboxWithPriorityJoinsMatrix?: boolean;
  /** Inbox tasks the person dragged into Unsorted: they stay there whatever their priority. */
  unsortedIds?: ReadonlySet<string>;
};

/** TickTick's Inbox id looks like "inbox123456"; the literal "inbox" stands for it before the real id is known. */
export function isInboxId(projectId: string, inboxId: string | null) {
  if (inboxId && projectId === inboxId) return true;
  return /^inbox\d*$/.test(projectId);
}

function dueMatches(rule: MatrixRule, task: TTTask, ctx: MatrixContext): boolean {
  const due = rule.due ?? "any";
  if (due === "any") return true;
  if (!task.dueDate) return due === "no_date";
  if (due === "no_date") return false;
  const today = dateKeyInZone(ctx.now, ctx.timezone);
  const dueDay = dateKeyInZone(new Date(task.dueDate), ctx.timezone);
  if (due === "overdue") return dueDay < today;
  if (due === "today") return dueDay <= today;
  // within_days: due on or before today + N days (overdue included)
  const limit = new Date(ctx.now.getTime() + (rule.withinDays ?? 0) * 86_400_000);
  return dueDay <= dateKeyInZone(limit, ctx.timezone);
}

export function ruleMatches(rule: MatrixRule, task: TTTask, ctx: MatrixContext): boolean {
  if (!rule.priorities.includes(task.priority)) return false;
  if (rule.lists?.length && !rule.lists.includes(task.projectId)) return false;
  if (rule.tags?.length && !rule.tags.some((t) => task.tags.includes(t))) return false;
  return dueMatches(rule, task, ctx);
}

/**
 * Quadrants are checked in order; first match wins. Unsorted holds Inbox tasks without priority, Inbox tasks
 * dragged into Unsorted (they keep their priority, round 10), and tasks no rule matches.
 */
export function placeTask(task: TTTask, rules: MatrixRule[], ctx: MatrixContext): Placement {
  const isInbox = isInboxId(task.projectId, ctx.inboxId);
  if (isInbox && (task.priority === 0 || ctx.unsortedIds?.has(task.id))) return "unsorted";
  if (isInbox && ctx.inboxWithPriorityJoinsMatrix === false) return "unsorted";
  for (const rule of rules) if (ruleMatches(rule, task, ctx)) return rule.quadrant;
  return "unsorted"; // matches no rule: shown under Unsorted so no task disappears
}

/** Priority given to a task dropped into a quadrant: the highest one its rule lists. */
export function priorityForQuadrant(q: QuadrantId, rules: MatrixRule[]) {
  const rule = rules.find((r) => r.quadrant === q);
  if (!rule || rule.priorities.length === 0) return null;
  return Math.max(...rule.priorities) as 0 | 1 | 3 | 5;
}

/** Requirements of a quadrant's rule the task does not meet besides priority (for the hint). */
export function unmetRequirements(q: QuadrantId, task: TTTask, rules: MatrixRule[], ctx: MatrixContext): string[] {
  const rule = rules.find((r) => r.quadrant === q);
  if (!rule) return [];
  const out: string[] = [];
  if (rule.lists?.length && !rule.lists.includes(task.projectId)) out.push("a list");
  if (rule.tags?.length && !rule.tags.some((t) => task.tags.includes(t))) out.push("a tag");
  if (rule.due && rule.due !== "any" && !dueMatches(rule, task, ctx)) out.push("a due date");
  return out;
}
