// ============================================================================
// Week-old unread message reminders: pure helpers (no @/ imports, so plain
// `node --test` can load this file; see tests/messageReminders.test.mjs).
// ----------------------------------------------------------------------------
// claim_unread_message_reminders (0089) returns one row per stale
// conversation. A tutor with several stale threads gets ONE reminder, so the
// cron route groups the rows by tutor first.
// ============================================================================

/**
 * @param rows [{ conversation_id, tutor_id, student_id, oldest_unread_at }]
 * @returns [{ tutorId, conversationIds, studentIds, count, oldestUnreadAt }],
 *          in first-seen order (the RPC orders by oldest unread message).
 */
export function groupRemindersByTutor(rows) {
  const byTutor = new Map();
  for (const row of rows ?? []) {
    if (!row?.tutor_id || !row?.conversation_id) continue;
    let group = byTutor.get(row.tutor_id);
    if (!group) {
      group = {
        tutorId: row.tutor_id,
        conversationIds: [],
        studentIds: [],
        count: 0,
        oldestUnreadAt: row.oldest_unread_at ?? null,
      };
      byTutor.set(row.tutor_id, group);
    }
    group.conversationIds.push(row.conversation_id);
    group.studentIds.push(row.student_id ?? null);
    group.count += 1;
    if (
      row.oldest_unread_at &&
      (!group.oldestUnreadAt || new Date(row.oldest_unread_at) < new Date(group.oldestUnreadAt))
    ) {
      group.oldestUnreadAt = row.oldest_unread_at;
    }
  }
  return [...byTutor.values()];
}

/** Path the reminder opens: the thread itself when there is only one. */
export function reminderPath(group) {
  return group.count === 1 ? `/messages?c=${group.conversationIds[0]}` : "/messages";
}
