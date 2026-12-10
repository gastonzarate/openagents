'use client';

import { memo, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Separator } from '@/components/ui/separator';
import { workspaceApi } from '@/lib/api';
import { approvalDetailsMarkdown, EVIDENCE_HREF, workspaceVideoFileId } from '@/lib/approval-details';
import { useT } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const remarkPlugins = [remarkGfm];

function plainText(children: ReactNode): string {
  if (typeof children === 'string' || typeof children === 'number') return String(children);
  if (Array.isArray(children)) return children.map(plainText).join('');
  return '';
}

/**
 * A workspace video linked from the details (the reel to approve), played in
 * place. Spans with block display, since the link sits inside a paragraph.
 */
function WorkspaceVideo({ fileId }: { fileId: string }) {
  const t = useT();
  const url = workspaceApi.getFileUrl(fileId);
  return (
    <span className="my-3 block">
      <video
        src={url}
        controls
        playsInline
        preload="metadata"
        className="block max-h-[70vh] w-auto max-w-full rounded-md bg-black"
      />
      <a href={url} download target="_blank" rel="noopener noreferrer" className="mt-1.5 inline-block text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground">
        {t('approvals.downloadVideo')}
      </a>
    </span>
  );
}

/**
 * Article typography for long approval details (a full news story): a
 * readable line length, real spacing between paragraphs, section headings as
 * small caps labels and evidence marks ("[ev 5828]") as small superscripts
 * that keep the source visible without breaking the sentence; a mark with a
 * source opens it in a new tab. A link to a workspace video is played inline.
 */
const components: Components = {
  h3: ({ children }) => (
    <h3 className="mt-7 mb-2.5 text-xs font-semibold tracking-wider text-muted-foreground uppercase first:mt-0">{children}</h3>
  ),
  h4: ({ children }) => <h4 className="mt-5 mb-1.5 text-base font-semibold text-foreground first:mt-0">{children}</h4>,
  p: ({ children }) => <p className="mb-3 leading-relaxed last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="mb-3 ml-5 flex list-disc flex-col gap-1">{children}</ul>,
  ol: ({ children }) => <ol className="mb-3 ml-5 flex list-decimal flex-col gap-1">{children}</ol>,
  li: ({ children }) => <li className="pl-1 leading-relaxed">{children}</li>,
  hr: () => <Separator className="my-6" />,
  strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
  blockquote: ({ children }) => <blockquote className="mb-4 border-l-2 border-border pl-4 text-muted-foreground">{children}</blockquote>,
  a: ({ href, title, children }) => {
    const text = plainText(children);
    if (/^ev \d+$/.test(text)) {
      const id = text.slice(3);
      if (href === EVIDENCE_HREF || !href) {
        return <sup className="ml-1 text-[0.7em] text-muted-foreground tabular-nums" title={text}>{id}</sup>;
      }
      // An evidence mark with its source: opens the page, at the quoted passage where the browser supports it.
      return (
        <sup className="ml-1 text-[0.7em] tabular-nums">
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            title={title ? `${text} · ${title}` : text}
            className="rounded px-0.5 text-primary/80 underline decoration-primary/30 underline-offset-2 hover:text-primary hover:decoration-primary focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            {id}
          </a>
        </sup>
      );
    }
    const videoId = workspaceVideoFileId(href, text);
    if (videoId) return <WorkspaceVideo fileId={videoId} />;
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2 hover:text-primary/80">
        {children}
      </a>
    );
  },
  code: ({ children }) => <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.9em]">{children}</code>,
};

/** `compact`: the preview inside the approval card, in a smaller type. */
export const ApprovalReading = memo(function ApprovalReading({ details, compact = false }: { details: string; compact?: boolean }) {
  return (
    <article className={cn('max-w-[100ch] wrap-anywhere text-foreground/90', compact ? 'text-sm' : 'text-[0.9375rem]')} data-testid="approval-reading">
      <ReactMarkdown remarkPlugins={remarkPlugins} components={components}>
        {approvalDetailsMarkdown(details)}
      </ReactMarkdown>
    </article>
  );
});
