import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateTask,
  validateTaskState,
  TASK_STATUSES,
  TASK_PRIORITIES,
} from '../src/validation.js';

test('every specified status and priority is accepted; defaults remain optional', () => {
  assert.deepEqual(validateTaskState({}), {});
  for (const status of TASK_STATUSES)
    for (const priority of TASK_PRIORITIES)
      assert.deepEqual(validateTaskState({ status: status.value, priority: priority.value }), {});
});
test('unknown values and non-string states are rejected by the shared form/API validator', () => {
  for (const value of ['overdue', '', null, 7, {}, ['done']]) {
    assert.ok(validateTaskState({ status: value }).status);
    assert.ok(validateTaskState({ priority: value }).priority);
  }
  const valid = {
    title: 'Работа',
    subject_id: '11111111-1111-1111-1111-111111111111',
    due_date: '2030-05-01',
  };
  assert.deepEqual(validateTask(valid), {});
  assert.ok(validateTask({ ...valid, status: 'overdue' }).status);
  assert.ok(validateTask({ ...valid, priority: 'urgent' }).priority);
});
