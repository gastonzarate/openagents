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
 * Evidence marks such as "[ev 5828]" or "[ev 5844, 5871]" become one link per
 * id, which the reading view draws as small superscripts. When the details end
 * with definitions (`[ev 5828]: <https://…> "Author · type"`), each link opens
 * its source; the definition lines are not shown. Without one, the link points
 * to `#ev` and is drawn as plain text.
 */
const LABEL = /^([A-ZÁÉÍÓÚÑ][\p{L}\p{N} ()/·.-]{0,30}):\s*(.*)$/u;
const BOLD_LINE = /^\*\*([^*]+)\*\*$/;
// Not when already a link or a definition ("[ev 3]: <https://…>"); "[ev 3]: the plan…" is a mark.
const EVIDENCE = /\[ev ([^\]\n]+)\](?![([]|:\s*<?[a-z][a-z0-9+.-]*:)/gi;
const DEFINITION = /^\[ev (\d+)\]:\s*<?(https?:\/\/[^\s<>]+)>?(?:\s+"([^"]*)")?\s*$/;

export const EVIDENCE_HREF = '#ev';

export function approvalDetailsMarkdown(details: string): string {
  const out: string[] = [];
  const sources = new Map<string, { url: string; title?: string }>();
  const lines = String(details || '').replace(/\r\n/g, '\n').split('\n').filter((raw) => {
    const def = DEFINITION.exec(raw.trim());
    if (def) sources.set(def[1], { url: def[2], title: def[3] || undefined });
    return !def;
  });
  // 'fields' before the first section; a section decides on its first line.
  let mode: 'fields' | 'text' | 'pending' = 'fields';
  for (const raw of lines) {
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
    .replace(EVIDENCE, (mark, ids: string) => {
      const found = ids.match(/\d+/g);
      if (!found) return mark;
      return found.map((id) => {
        const source = sources.get(id);
        if (!source) return `[ev ${id}](${EVIDENCE_HREF})`;
        const title = source.title ? ` "${source.title.replace(/"/g, ' ')}"` : '';
        return `[ev ${id}](<${source.url}>${title})`;
      }).join('');
    })
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n*---\n+/, '')
    .trim();
}

const WORKSPACE_FILE_HREF = /^\/v1\/files\/([A-Za-z0-9-]+)$/;
const VIDEO_NAME = /\.(mp4|webm|mov|m4v)$/i;

/**
 * The workspace file id behind a link to a video in the details
 * ("Video: [noticia-234-9x16.mp4](/v1/files/3f2a…)"), which the reading view
 * plays inline; null for any other link.
 */
export function workspaceVideoFileId(href: string | undefined, text: string): string | null {
  const match = WORKSPACE_FILE_HREF.exec(href || '');
  if (!match || !VIDEO_NAME.test(text.trim())) return null;
  return match[1];
}
