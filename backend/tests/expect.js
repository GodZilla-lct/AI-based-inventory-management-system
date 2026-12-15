// Tiny Jest-style expect() on top of node:assert, so the suite runs on the built-in `node --test` runner
// (the Jest sandbox breaks the MongoDB driver's handshake, see README).
const assert = require('node:assert/strict');
const { mock } = require('node:test');

function expect(actual) {
  const api = {
    toBe: (v) => assert.strictEqual(actual, v),
    toEqual: (v) => assert.deepStrictEqual(JSON.parse(JSON.stringify(actual)), JSON.parse(JSON.stringify(v))),
    toBeTruthy: () => assert.ok(actual),
    toBeUndefined: () => assert.strictEqual(actual, undefined),
    toMatch: (re) => assert.match(actual, re),
    toBeGreaterThan: (n) => assert.ok(actual > n, `${actual} > ${n}`),
    not: { toBe: (v) => assert.notStrictEqual(actual, v) },
    rejects: { toThrow: (re) => assert.rejects(actual, re) },
  };
  return api;
}
const jest = { spyOn: (obj, name) => { const m = mock.method(obj, name); return { mockRejectedValueOnce: (err) => { m.mock.mockImplementationOnce(async () => { throw err; }); return { mockRestore: () => m.mock.restore() }; } }; } };
module.exports = { expect, jest };
