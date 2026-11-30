function codeBlock(text) {
  return '```txt\n' + String(text || '').slice(0, 1900) + '\n```';
}

function rawBox(title, rows = [], footer = '') {
  const lines = [];
  if (title) lines.push(`╭─ ${title}`);
  for (const row of rows) {
    if (row === '') lines.push('│');
    else if (Array.isArray(row)) lines.push(`│ ${row[0]}: ${row[1] ?? '-'}`);
    else lines.push(`│ ${row}`);
  }
  if (footer) {
    lines.push('│');
    lines.push(`│ ${footer}`);
  }
  if (title) lines.push('╰──────────────');
  return lines.join('\n');
}

function box(title, rows = [], footer = '') {
  return codeBlock(rawBox(title, rows, footer));
}

function ok(title, rows = [], footer = '') {
  return box(`✅ ${title}`, rows, footer);
}

function fail(title, err) {
  return box(`❌ ${title}`, [['Error', err?.message || String(err || 'unknown')]]);
}

function wait(title, text = 'processing...') {
  return box(`⏳ ${title}`, [text]);
}

function usage(command, example) {
  return box('ℹ️ Usage', [['Command', command], ['Example', example]]);
}

function cleanName(s = 'file') {
  return String(s).replace(/[\\/:*?"<>|]/g, '').slice(0, 90) || 'file';
}

module.exports = { box, rawBox, codeBlock, ok, fail, wait, usage, cleanName };
