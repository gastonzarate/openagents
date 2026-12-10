import { describe, expect, it } from 'vitest';
import { approvalDetailsMarkdown } from './approval-details';

const DETALLE = `Auditor: aprobada en la ronda 3.

Bajada: La reforma alcanza a 7.212 presos.
Qué pasó: El 2/12/2026 la Cámara dio media sanción.
Puntaje: 6/12 · Polémica: 1 (críticas aisladas)
Sale de: detective-web:121

Texto:
**Qué pasó**

Según el comunicado, lo votado incluye seis cambios:

1. Medios y redes: no podrán transmitir.
Completa en el Knowledge: Noticias/Finales.`;

describe('approvalDetailsMarkdown', () => {
  const md = approvalDetailsMarkdown(DETALLE);

  it('bolds each label line and keeps it as its own paragraph', () => {
    expect(md).toContain('**Auditor:** aprobada en la ronda 3.');
    expect(md).toContain('**Bajada:** La reforma alcanza a 7.212 presos.\n\n**Qué pasó:** El 2/12/2026');
    expect(md).toContain('**Puntaje:** 6/12 · Polémica: 1 (críticas aisladas)');
    expect(md).toContain('**Sale de:** detective-web:121');
  });

  it('turns a bare label line into a section heading and leaves the section as written', () => {
    expect(md).toContain('---\n\n### Texto\n\n**Qué pasó**');
    expect(md).toContain('1. Medios y redes: no podrán transmitir.');
    expect(md).not.toContain('**Completa en el Knowledge:**');
    expect(md).not.toContain('**Según el comunicado');
  });

  it('leaves plain text without labels untouched', () => {
    expect(approvalDetailsMarkdown('just a sentence\nand another')).toBe('just a sentence\nand another');
    expect(approvalDetailsMarkdown('')).toBe('');
  });
});
