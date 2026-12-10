// Removes CSS declarations that can never apply: a later rule with the very same selector, in the very same
// @media/@supports context, sets the same property again (with at least the same !important). Same selector
// and context means same specificity, so the later one always wins; the earlier declaration is dead weight.
// Rules left empty are removed. Nothing else is touched (no reordering, no merging, no shorthand reasoning).
// A later value that an older browser may not understand (color-mix, container/dynamic viewport units, `clip`,
// newer colour spaces) keeps the earlier declaration: there it is the fallback.
// Usage: node scripts/prune-dead-css.mjs src/styles.css [--dry]
import { readFileSync, writeFileSync } from 'node:fs';
import postcss from 'postcss';

const [file, flag] = process.argv.slice(2);
const root = postcss.parse(readFileSync(file, 'utf8'), { from: file });
const context = (node) => {
  const parts = [];
  for (let p = node.parent; p && p.type !== 'root'; p = p.parent) parts.unshift(p.type === 'atrule' ? `@${p.name} ${p.params.replace(/\s+/g, ' ').trim()}` : p.selector ?? p.type);
  return parts.join(' > ');
};
const norm = (sel) => sel.split(',').map((s) => s.replace(/\s+/g, ' ').trim()).join(', ');
const rules = [];
root.walkRules((r) => {
  if (r.parent.type === 'atrule' && /keyframes$/i.test(r.parent.name)) return;
  rules.push({ r, key: `${context(r)} || ${norm(r.selector)}` });
});
// walk backwards: remember the properties a later rule of the same key already sets
const MODERN = /color-mix\(|\d(cqi|cqw|cqh|cqb|cqmin|cqmax|dvh|svh|lvh|dvw|svw|lvw)\b|\bclip\b|oklch\(|oklab\(|lab\(|lch\(|light-dark\(/i;
const later = new Map(); // key -> Map(prop -> { plain, plainImportant }): later declarations every browser accepts
let removed = 0, emptied = 0;
for (let i = rules.length - 1; i >= 0; i--) {
  const { r, key } = rules[i];
  const seen = later.get(key) ?? new Map();
  const prop = (d) => (d.prop.startsWith('--') ? d.prop : d.prop.toLowerCase());
  r.each((d) => {
    if (d.type !== 'decl') return;
    const l = seen.get(prop(d));
    if (l && (d.important ? l.plainImportant : l.plain)) {
      d.remove();
      removed++;
    }
  });
  r.each((d) => {
    if (d.type !== 'decl' || MODERN.test(d.value)) return;
    const l = seen.get(prop(d)) ?? { plain: false, plainImportant: false };
    seen.set(prop(d), { plain: true, plainImportant: l.plainImportant || d.important });
  });
  later.set(key, seen);
  if (!r.nodes.some((n) => n.type === 'decl')) { r.remove(); emptied++; }
}
// at-rules that lost all their rules
root.walkAtRules((a) => { if (/media|supports/.test(a.name) && a.nodes && a.nodes.length === 0) a.remove(); });
console.log(`removed ${removed} dead declarations, ${emptied} empty rules`);
if (flag !== '--dry') writeFileSync(file, root.toString());
