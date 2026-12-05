import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Prevent the styling split that previously made guest, DJ, and TV views diverge.
const root = fileURLToPath(new URL('../', import.meta.url));
const stylesheet = 'public_html/static/style.css';
const stripComments = source => source.replace(/\/\*[\s\S]*?\*\//g, '');
function walk(directory) {
  return fs.readdirSync(path.join(root, directory), { withFileTypes: true }).flatMap(entry => {
    const name = path.posix.join(directory, entry.name);
    if (/\/static\/(vendor|images|fonts)(\/|$)/.test(name)) return [];
    return entry.isDirectory() ? walk(name) : [name];
  });
}
const files = [...walk('public_html'), ...walk('private')];
const errors = [];
const fail = (file, message) => errors.push(`${file}: ${message}`);
const literalColor = /#[\da-f]{3}(?:[\da-f]{3})?(?:[\da-f]{2})?\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\s*\(/i;
let pages = 0;
for (const file of files) {
  if (!/\.(css|html|php|js)$/.test(file)) continue;
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  if (/\.(html|php|js)$/.test(file)) {
    if (/<style\b|\bstyle\s*=/i.test(source)) fail(file, 'Use shared CSS classes; inline styling is prohibited.');
    if (/\.style\s*(?:\[|\.|=)|setAttribute\s*\(\s*['"]style['"]/i.test(source)) fail(file, 'Change classes or attributes instead of writing inline styles.');
  }
  if (file.endsWith('.js') && literalColor.test(source)) fail(file, 'Read color tokens from style.css; JavaScript must not carry its own palette.');
  if (file.endsWith('.html')) {
    pages++;
    const links = [...source.matchAll(/<link\b[^>]*>/gi)].map(match => match[0]);
    const styles = links.filter(link => /\brel\s*=\s*["']stylesheet["']/i.test(link));
    if (styles.length !== 1 || !/\bhref\s*=\s*["']\/static\/style\.css(?:\?[^"']*)?["']/i.test(styles[0] || '')) {
      fail(file, 'Every page must load only /static/style.css.');
    }
  }
  if (file.endsWith('.css') && file !== stylesheet && stripComments(source).trim()) {
    fail(file, 'Feature stylesheets are retired. Put shared appearance and responsive composition in style.css.');
  }
}
assert.ok(pages >= 4, 'Expected guest, DJ, QR, and TV pages to be checked.');
const css = stripComments(fs.readFileSync(path.join(root, stylesheet), 'utf8'));
const tokens = css.match(/^:root\s*\{[^}]*\}/m)?.[0];
assert.ok(tokens, 'Global design tokens must live in the first :root block.');
if (literalColor.test(css.replace(tokens, ''))) fail(stylesheet, 'Define color literals in the global token block and use var(--token) in components.');
if (/@import\b/.test(css)) fail(stylesheet, 'Do not import a second styling system.');
// A web manifest cannot consume CSS variables, so keep its platform colors in sync.
const navy = tokens.match(/--navy:\s*([^;]+);/)[1].trim();
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'public_html/static/dj.webmanifest'), 'utf8'));
for (const field of ['theme_color', 'background_color']) {
  if (manifest[field].toLowerCase() !== navy.toLowerCase()) fail('public_html/static/dj.webmanifest', `${field} must match the global navy token.`);
}

assert.equal(errors.length, 0, '\n' + errors.join('\n'));
console.log(`PASS: ${pages} pages share one stylesheet; no local stylesheets, inline styles, JavaScript palettes, or component color literals.`);
