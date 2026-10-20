import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeSort } from '../src/domain/sorting.js';

const byNumber = (a, b) => a - b;

test('mergeSort sorts numbers', () => {
  assert.deepEqual(mergeSort([5, 2, 9, 1, 5, 6, 0], byNumber), [0, 1, 2, 5, 5, 6, 9]);
});

test('mergeSort handles empty and single-item lists', () => {
  assert.deepEqual(mergeSort([], byNumber), []);
  assert.deepEqual(mergeSort([7], byNumber), [7]);
});

test('mergeSort returns a new array and leaves the input alone', () => {
  const input = [3, 1, 2];
  const output = mergeSort(input, byNumber);
  assert.notEqual(output, input);
  assert.deepEqual(input, [3, 1, 2]);
  const one = [1];
  assert.notEqual(mergeSort(one, byNumber), one);
});

test('mergeSort is stable: equal items keep their original order', () => {
  const items = [
    { key: 2, label: 'a' }, { key: 1, label: 'b' }, { key: 2, label: 'c' },
    { key: 1, label: 'd' }, { key: 2, label: 'e' }, { key: 1, label: 'f' },
  ];
  const sorted = mergeSort(items, (x, y) => x.key - y.key);
  assert.deepEqual(sorted.map((i) => i.label), ['b', 'd', 'f', 'a', 'c', 'e']);
});

test('mergeSort agrees with the built-in sort on random data', () => {
  for (let run = 0; run < 50; run += 1) {
    const data = Array.from({ length: Math.floor(Math.random() * 60) }, () => Math.floor(Math.random() * 20));
    assert.deepEqual(mergeSort(data, byNumber), [...data].sort(byNumber));
  }
});

test('mergeSort rejects bad arguments', () => {
  assert.throws(() => mergeSort('abc', byNumber), TypeError);
  assert.throws(() => mergeSort([1, 2]), TypeError);
});
