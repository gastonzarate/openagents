import { describe, expect, it } from 'vitest';
import { approvalDetailsMarkdown } from './approval-details';

// What the Openews editor sends: the story first, then what is needed to decide.
const DETALLE = `Bajada: La reforma alcanza a 7.212 presos.

La noticia:
**Qué pasó**

El 2 de diciembre la Cámara dio media sanción [ev 5828].

Según el comunicado, lo votado incluye seis cambios:

1. Medios y redes: no podrán transmitir [ev 5829].

**En simple**

Ya estaba prohibido [ev 5844, 5871].

Para decidir:
Auditor: aprobada en la ronda 3.

Puntaje: 6/12 · Polémica: 1 (críticas aisladas, ev 5830)
Sale de: detective-web:121
Qué falta: el texto aprobado.

Completa en el Knowledge: Noticias/Finales.
Para rechazar, escribe en la nota qué hay que corregir.

[ev 5828]: <https://www.hcdmza.gob.ar/a#:~:text=Diputados%20dio,unanimidad.> "Cámara de Diputados · documento"
[ev 5844]: <https://x.ar/b(1)>`;

describe('approvalDetailsMarkdown', () => {
  const md = approvalDetailsMarkdown(DETALLE);

  it('bolds each label line before the first section and keeps it as its own paragraph', () => {
    expect(md.startsWith('**Bajada:** La reforma alcanza a 7.212 presos.\n\n---\n\n### La noticia')).toBe(true);
  });

  it('keeps a text section as written, with all-bold lines as subheadings', () => {
    expect(md).toContain('### La noticia\n\n#### Qué pasó\n\nEl 2 de diciembre');
    expect(md).toContain('\n\n#### En simple\n\n');
    expect(md).toContain('Según el comunicado, lo votado incluye seis cambios:');
    expect(md).toContain('1. Medios y redes: no podrán transmitir');
    expect(md).not.toContain('**Medios');
  });

  it('starts a new section at a bare label line inside a text section, read as fields when it opens with one', () => {
    expect(md).toContain('---\n\n### Para decidir\n\n**Auditor:** aprobada en la ronda 3.');
    expect(md).toContain('**Puntaje:** 6/12 · Polémica: 1 (críticas aisladas, ev 5830)\n\n**Sale de:** detective-web:121');
    expect(md).toContain('**Qué falta:** el texto aprobado.');
    expect(md).toContain('**Completa en el Knowledge:** Noticias/Finales.\n\nPara rechazar, escribe');
  });

  it('links each evidence mark to its source from the definitions, and hides the definitions', () => {
    expect(md).toContain('media sanción [ev 5828](<https://www.hcdmza.gob.ar/a#:~:text=Diputados%20dio,unanimidad.> "Cámara de Diputados · documento").');
    expect(md).toContain('Ya estaba prohibido [ev 5844](<https://x.ar/b(1)>)[ev 5871](#ev).');
    expect(md).toContain('transmitir [ev 5829](#ev).');
    expect(md).not.toMatch(/^\[ev \d+\]:/m);
    expect(md.endsWith('Para rechazar, escribe en la nota qué hay que corregir.')).toBe(true);
  });

  it('leaves links and other brackets alone', () => {
    expect(approvalDetailsMarkdown('see [ev 1](https://x) and [docs]')).toBe('see [ev 1](https://x) and [docs]');
    expect(approvalDetailsMarkdown('a [ev 2]\n\n[ev 2]: <javascript:alert(1)>')).toBe('a [ev 2](#ev)\n\n[ev 2]: <javascript:alert(1)>');
    expect(approvalDetailsMarkdown('el plan [ev 5898]: un sistema')).toBe('el plan [ev 5898](#ev): un sistema');
  });

  it('opens with a section without a leading rule', () => {
    expect(approvalDetailsMarkdown('Para decidir:\nAuditor: ok.')).toBe('### Para decidir\n\n**Auditor:** ok.');
  });

  it('leaves plain text without labels untouched', () => {
    expect(approvalDetailsMarkdown('just a sentence\nand another')).toBe('just a sentence\nand another');
    expect(approvalDetailsMarkdown('')).toBe('');
  });
});
