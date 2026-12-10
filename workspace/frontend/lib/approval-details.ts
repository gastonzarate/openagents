/**
 * The details of an approval, as Markdown for the large reading view.
 *
 * Agents write details as "Label: text" lines (Auditor:, Bajada:, Qué pasó:,
 * Puntaje: …) and may close with a section whose heading is a bare label line
 * ("Texto:") followed by Markdown. Before that first section, each label line
 * becomes its own paragraph with the label in bold; a bare label line becomes
 * a heading. From the first section on, the text is left as written.
 */
const LABEL = /^([A-ZÁÉÍÓÚÑ][\p{L}\p{N} ()/·.-]{0,30}):\s*(.*)$/u;

export function approvalDetailsMarkdown(details: string): string {
  const out: string[] = [];
  let inSection = false;
  for (const raw of String(details || '').replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    const label = inSection ? null : LABEL.exec(line);
    if (label && !label[2]) {
      inSection = true;
      out.push('', '---', '', `### ${label[1]}`, '');
    } else if (label) {
      out.push(`**${label[1]}:** ${label[2]}`, '');
    } else {
      out.push(line);
    }
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
