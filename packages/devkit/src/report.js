// Finding = { check, file, line?, message, severity: 'error' | 'warn' | 'info' }
const ghLevel = (s) => (s === 'warn' ? 'warning' : s === 'info' ? 'notice' : 'error');
const textMark = (s) => (s === 'warn' ? '⚠' : s === 'info' ? '·' : '✗');

export function format(findings, fmt, cwd) {
  const rel = (f) => (f ? f.replace(cwd + '/', '') : '');
  if (fmt === 'json') return JSON.stringify(findings.map((f) => ({ ...f, file: rel(f.file) })), null, 2);
  if (fmt === 'github') {
    return findings
      .map((f) => `::${ghLevel(f.severity)} file=${rel(f.file)}${f.line ? `,line=${f.line}` : ''},title=${f.check}::${f.message.replace(/\n/g, '%0A')}`)
      .join('\n');
  }
  return findings
    .map((f) => `${textMark(f.severity)} [${f.check}] ${rel(f.file)}${f.line ? `:${f.line}` : ''}\n    ${f.message}`)
    .join('\n');
}
