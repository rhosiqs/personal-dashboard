import { describe, expect, it } from "vitest";
import { defaultMatrix, placeTask, priorityForQuadrant, unmetRequirements, type MatrixRule, type TTTask } from "../src/index.js";

const task = (over: Partial<TTTask>): TTTask => ({
  id: "t", projectId: "work", title: "x", content: "", priority: 0, status: "open", isAllDay: false, tags: [], items: [], ...over,
});
const ctx = { now: new Date("2026-12-17T03:00:00Z"), timezone: "Asia/Taipei", inboxId: "inbox1", inboxWithPriorityJoinsMatrix: true };

describe("matrix rules", () => {
  it("default rules map by priority only", () => {
    expect(placeTask(task({ priority: 5 }), defaultMatrix, ctx)).toBe("urgent_important");
    expect(placeTask(task({ priority: 3 }), defaultMatrix, ctx)).toBe("not_urgent_important");
    expect(placeTask(task({ priority: 1 }), defaultMatrix, ctx)).toBe("urgent_not_important");
    expect(placeTask(task({ priority: 0 }), defaultMatrix, ctx)).toBe("not_urgent_not_important");
  });

  it("inbox without priority is Unsorted; with priority it joins unless switched off or dragged into Unsorted", () => {
    expect(placeTask(task({ projectId: "inbox1" }), defaultMatrix, ctx)).toBe("unsorted");
    expect(placeTask(task({ projectId: "inbox1", priority: 5 }), defaultMatrix, ctx)).toBe("urgent_important");
    expect(placeTask(task({ projectId: "inbox1", priority: 5 }), defaultMatrix, { ...ctx, inboxWithPriorityJoinsMatrix: false })).toBe("unsorted");
    // Round 10: dragged into Unsorted, it stays there and keeps its priority.
    expect(placeTask(task({ id: "d", projectId: "inbox1", priority: 5 }), defaultMatrix, { ...ctx, unsortedIds: new Set(["d"]) })).toBe("unsorted");
    // The pin only holds while the task is in the Inbox.
    expect(placeTask(task({ id: "d", priority: 5 }), defaultMatrix, { ...ctx, unsortedIds: new Set(["d"]) })).toBe("urgent_important");
    // The real Inbox id counts when only the literal "inbox" is known.
    expect(placeTask(task({ projectId: "inbox127595609" }), defaultMatrix, { ...ctx, inboxId: "inbox" })).toBe("unsorted");
  });

  it("first match wins, with date, list and tag filters", () => {
    const rules: MatrixRule[] = [
      { quadrant: "urgent_important", priorities: [5, 3], due: "today" },
      { quadrant: "not_urgent_important", priorities: [5, 3] },
      { quadrant: "urgent_not_important", priorities: [1, 0], tags: ["errand"] },
      { quadrant: "not_urgent_not_important", priorities: [0, 1] },
    ];
    expect(placeTask(task({ priority: 3, dueDate: "2026-12-17T10:00:00Z" }), rules, ctx)).toBe("urgent_important");
    expect(placeTask(task({ priority: 3, dueDate: "2026-12-16T10:00:00Z" }), rules, ctx)).toBe("urgent_important"); // overdue counts as today
    expect(placeTask(task({ priority: 3, dueDate: "2026-12-20T10:00:00Z" }), rules, ctx)).toBe("not_urgent_important");
    expect(placeTask(task({ priority: 0, tags: ["errand"] }), rules, ctx)).toBe("urgent_not_important");
    expect(placeTask(task({ priority: 0 }), rules, ctx)).toBe("not_urgent_not_important");
    expect(unmetRequirements("urgent_important", task({ priority: 5 }), rules, ctx)).toEqual(["a due date"]);
    expect(priorityForQuadrant("urgent_important", rules)).toBe(5);
    expect(priorityForQuadrant("not_urgent_not_important", rules)).toBe(1);
  });

  it("within_days and no_date", () => {
    const rules: MatrixRule[] = [
      { quadrant: "urgent_important", priorities: [0], due: "within_days", withinDays: 3 },
      { quadrant: "not_urgent_important", priorities: [0], due: "no_date" },
      { quadrant: "urgent_not_important", priorities: [] },
      { quadrant: "not_urgent_not_important", priorities: [] },
    ];
    expect(placeTask(task({ dueDate: "2026-12-19T15:00:00Z" }), rules, ctx)).toBe("urgent_important"); // 20th local
    expect(placeTask(task({ dueDate: "2026-12-25T00:00:00Z" }), rules, ctx)).toBe("unsorted");
    expect(placeTask(task({}), rules, ctx)).toBe("not_urgent_important");
  });
});
