import assert from "node:assert/strict";
import { test } from "node:test";
import { stampHtml } from "./stamp-tools.mjs";

const page = '<link rel="stylesheet" href="a.css"><script type="module" src="/x/b.mjs"></script>';

test("the address changes only when the contents do", () => {
  const one = stampHtml(page, () => "1");
  assert.match(one, /href="a\.css\?v=[0-9a-f]{8}"/);
  assert.match(one, /src="\/x\/b\.mjs\?v=[0-9a-f]{8}"/);
  assert.equal(stampHtml(page, () => "1"), one);
  assert.notEqual(stampHtml(page, () => "2"), one);
});

test("missing and outside files are left alone", () => {
  assert.equal(stampHtml(page, () => null), page);
  const far = '<script src="https://example.com/a.js"></script><a href="a.css">x</a>';
  assert.equal(stampHtml(far, () => "1"), far);
});
