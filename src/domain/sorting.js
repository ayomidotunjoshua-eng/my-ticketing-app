// A stable merge sort, written by hand. Array.prototype.sort is not used.
//
// Time: O(n log n). We halve the list log n times, and each level of merging
// touches every item once.
// Space: O(n) for the new arrays.
//
// Stable means: if compare(a, b) is 0, a stays in front of b if it was in
// front to begin with. That is why merge() takes from the LEFT half on a tie.
// The input array is never modified. We always return a new array.

export function mergeSort(items, compare) {
  if (!Array.isArray(items)) throw new TypeError('mergeSort needs an array');
  if (typeof compare !== 'function') throw new TypeError('mergeSort needs a compare function');

  if (items.length <= 1) return items.slice();

  const middle = Math.floor(items.length / 2);
  const left = mergeSort(items.slice(0, middle), compare);
  const right = mergeSort(items.slice(middle), compare);
  return merge(left, right, compare);
}

function merge(left, right, compare) {
  const result = [];
  let i = 0;
  let j = 0;
  while (i < left.length && j < right.length) {
    // <= 0 (not < 0): on a tie the left item goes first. This is the stable part.
    if (compare(left[i], right[j]) <= 0) {
      result.push(left[i]);
      i += 1;
    } else {
      result.push(right[j]);
      j += 1;
    }
  }
  while (i < left.length) result.push(left[i++]);
  while (j < right.length) result.push(right[j++]);
  return result;
}
