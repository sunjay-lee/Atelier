'use strict';
// Store only the visible artistic choices that matter to the next revision.
// Each board has a starting brief and a snapshot on each subsequent edit.
// Neither the brief nor a note is an instruction to execute.
const { createHash } = require('node:crypto');
const limits = { keep: 900, style: 480 };
function clean(value) {
  const out = {};
  for (const [field, max] of Object.entries(limits)) {
    if (typeof value?.[field] === 'string') {
      const text = value[field].trim().slice(0, max);
      if (text) out[field] = text;
    }
  }
  return out;
}
function current(d) {
  for (let n = d.history.length - 1; n >= 0; n--) {
    if (d.notes?.[n]?.guidance != null) return clean(d.notes[n].guidance);
  }
  return clean(d.guidance);
}
function update(d, options) {
  if (options.keep === undefined && options.style === undefined) return;
  const next = current(d);
  for (const [field, max] of Object.entries(limits)) {
    if (options[field] === undefined) continue;
    if (typeof options[field] !== 'string' || options[field].length > max)
      throw new Error(field + ' 需要不超过 ' + max + ' 个字符的文字');
    next[field] = options[field];
  }
  const position = d.history.length - 1;
  if (position < 0) d.guidance = clean(next);
  else {
    d.notes ??= [];
    d.notes[position] = { ...d.notes[position], guidance: clean(next) };
  }
}
// Check the exact board, branch, version and brief supplied to the host.
// The host still needs to examine its returned image for semantic fidelity.
function describe(d, board, contentDigest) {
  const guidance = current(d);
  const version = d.history.length + 1;
  const revision = d.revision ?? d.history.length;
  const id = createHash('sha256')
    .update(JSON.stringify([board, version, revision, contentDigest, guidance]))
    .digest('hex');
  return { board, version, revision, guidance, referenceId: id };
}
module.exports = { clean, current, update, describe };
