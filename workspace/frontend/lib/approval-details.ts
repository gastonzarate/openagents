/**
 * The details of an approval, as Markdown for the large reading view.
 *
 * Agents write details as "Label: text" lines (Bajada:, Puntaje:, Qué falta: …)
 * and bare label lines ("La noticia:", "Para decidir:") that start a section.
 * Each section (any bare label line, also inside a text section) becomes a
 * heading after a rule. What follows depends on the
 * section's first line:
 *   - a label line: a list of fields — each label line is its own paragraph
 *     with the label in bold (the text before the first section is read the
 *     same way);
 *   - anything else: text kept as written, except that a line that is all bold
 *     ("**Qué pasó**") becomes a subheading.
 * Evidence marks such as "[ev 5828]" become `[ev 5828](#ev)` links, which the
 * reading view draws as small superscripts.
 */
const LABEL = /^([A-ZÁÉÍÓÚÑ][\p{L}\p{N} ()/·.-]{0,30}):\s*(.*)$/u;
const BOLD_LINE = /^\*\*([^*]+)\*\*$/;
const EVIDENCE = /\[(ev [^\]\n]+)\](?![([:])/g;

export const EVIDENCE_HREF = '#ev';

export function approvalDetailsMarkdown(details: string): string {
  const out: string[] = [];
  // 'fields' before the first section; a section decides on its first line.
  let mode: 'fields' | 'text' | 'pending' = 'fields';
  for (const raw of String(details || '').replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    if (mode === 'pending' && line.trim()) mode = LABEL.exec(line)?.[2] ? 'fields' : 'text';
    const match = LABEL.exec(line);
    const section = match && !match[2] ? match : null;
    const label = mode === 'fields' && !section ? match : null;
    if (section) {
      mode = 'pending';
      out.push('', '---', '', `### ${section[1]}`, '');
    } else if (label) {
      out.push(`**${label[1]}:** ${label[2]}`, '');
    } else if (mode === 'text' && BOLD_LINE.test(line.trim())) {
      out.push('', `#### ${BOLD_LINE.exec(line.trim())![1].trim()}`, '');
    } else {
      out.push(line);
    }
  }
  return out.join('\n')
    .replace(EVIDENCE, `[$1](${EVIDENCE_HREF})`)
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n*---\n+/, '')
    .trim();
}
