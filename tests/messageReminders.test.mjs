import { test } from "node:test";
import assert from "node:assert/strict";
import { groupRemindersByTutor, reminderPath } from "../lib/messageReminders.js";

test("empty input gives no groups", () => {
  assert.deepEqual(groupRemindersByTutor([]), []);
  assert.deepEqual(groupRemindersByTutor(null), []);
});

test("one tutor with several stale threads becomes one group", () => {
  const groups = groupRemindersByTutor([
    { conversation_id: "c1", tutor_id: "t1", student_id: "s1", oldest_unread_at: "2026-12-10T00:00:00Z" },
    { conversation_id: "c2", tutor_id: "t1", student_id: "s2", oldest_unread_at: "2026-12-01T00:00:00Z" },
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].count, 2);
  assert.deepEqual(groups[0].conversationIds, ["c1", "c2"]);
  assert.equal(groups[0].oldestUnreadAt, "2026-12-01T00:00:00Z");
  assert.equal(reminderPath(groups[0]), "/messages");
});

test("several tutors stay separate, in first-seen order", () => {
  const groups = groupRemindersByTutor([
    { conversation_id: "c1", tutor_id: "t1", student_id: "s1", oldest_unread_at: "2026-12-01T00:00:00Z" },
    { conversation_id: "c2", tutor_id: "t2", student_id: "s1", oldest_unread_at: "2026-12-02T00:00:00Z" },
    { conversation_id: "c3", tutor_id: "t1", student_id: "s3", oldest_unread_at: "2026-12-03T00:00:00Z" },
  ]);
  assert.deepEqual(groups.map((g) => [g.tutorId, g.count]), [["t1", 2], ["t2", 1]]);
  assert.equal(reminderPath(groups[1]), "/messages?c=c2");
});

test("rows missing ids are ignored", () => {
  const groups = groupRemindersByTutor([{ conversation_id: "c1" }, { tutor_id: "t1" }]);
  assert.deepEqual(groups, []);
});
