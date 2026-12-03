'use strict';

const { randomUUID } = require('node:crypto');
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const nonempty = value => typeof value === 'string' && value.length > 0;
const timestamp = value => Number.isInteger(value) && value >= 0 && value <= 8640000000000000;

function check(condition, message) {
  if (!condition) throw new Error('Invalid comments data: ' + message);
}

function checkRoot(data) {
  check(record(data) && Array.isArray(data.categories) && Array.isArray(data.tasks), 'root');
}

function checkTask(task) {
  check(record(task), 'task');
  check(own(task, 'comments') && Array.isArray(task.comments), 'comments');
  const ids = new Set();
  for (const comment of task.comments) {
    check(record(comment), 'comment');
    for (const key of ['id', 'text', 'createdAt', 'updatedAt', 'source']) {
      check(own(comment, key), 'missing comment ' + key);
    }
    check(nonempty(comment.id) && !ids.has(comment.id), 'comment id');
    ids.add(comment.id);
    check(comment.source === 'user' || comment.source === 'legacy-notes', 'comment source');
    check(typeof comment.text === 'string' && (comment.source === 'user' ? comment.text.trim().length > 0 : comment.text.length > 0), 'comment text');
    check(timestamp(comment.createdAt) || (comment.source === 'legacy-notes' && comment.createdAt === null), 'createdAt');
    check(comment.updatedAt === null || (timestamp(comment.updatedAt) && (comment.createdAt === null || comment.updatedAt >= comment.createdAt)), 'updatedAt');
  }
  check(own(task, 'commentDraft'), 'missing commentDraft');
  if (task.commentDraft !== null) {
    const draft = task.commentDraft;
    check(record(draft) && own(draft, 'id') && own(draft, 'text') && nonempty(draft.id) && !ids.has(draft.id) && typeof draft.text === 'string', 'commentDraft');
  }
  check(own(task, 'commentEditDraft'), 'missing commentEditDraft');
  if (task.commentEditDraft !== null) {
    const draft = task.commentEditDraft;
    check(record(draft) && own(draft, 'commentId') && own(draft, 'text') && nonempty(draft.commentId) && ids.has(draft.commentId) && typeof draft.text === 'string', 'commentEditDraft');
  }
}

// Strict publication boundary: no legacy defaults or lossy normalization here.
// Both exports throw on invalid input; callers must keep their save gate closed.
function validateData(data) {
  checkRoot(data);
  check(data.version === 2, 'version');
  for (const task of data.tasks) {
    checkTask(task);
    check(!own(task, 'notes'), 'unmigrated notes');
  }
  return true;
}

// Pure migration: never mutate the supplied object (including on failure).
// v2 tasks with notes are mixed legacy records; pure v2 records stay strict.
function migrateData(input) {
  checkRoot(input);
  const old = !own(input, 'version') || input.version === 1;
  check(old || input.version === 2, 'version');
  let migrated = old;
  const tasks = input.tasks.map(original => {
    check(record(original), 'task');
    const hasNotes = own(original, 'notes');
    const task = { ...original };
    if (old || hasNotes) {
      for (const [key, fallback] of [['comments', []], ['commentDraft', null], ['commentEditDraft', null]]) {
        if (!own(task, key)) task[key] = fallback;
      }
    }
    // Validate existing history/drafts BEFORE generating any legacy entry.
    checkTask(task);
    if (hasNotes) {
      check(typeof task.notes === 'string', 'notes');
      if (task.notes.length > 0 && !task.comments.some(comment => comment.source === 'legacy-notes' && comment.text === task.notes)) {
        const used = new Set(task.comments.map(comment => comment.id));
        if (task.commentDraft !== null) used.add(task.commentDraft.id);
        let id;
        do { id = 'legacy-' + randomUUID(); } while (used.has(id));
        task.comments = [{ id, text: task.notes, createdAt: null, updatedAt: null, source: 'legacy-notes' }, ...task.comments];
      }
      delete task.notes;
      migrated = true;
    }
    return task;
  });
  const data = { ...input, version: 2, tasks };
  validateData(data);
  return { data, migrated };
}

module.exports = { migrateData, validateData };
