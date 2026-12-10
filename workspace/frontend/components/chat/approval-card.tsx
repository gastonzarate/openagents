'use client';

import { useEffect, useState } from 'react';
import { Check, Lock, Maximize2, ShieldAlert, Undo2, X } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Item, ItemActions, ItemContent, ItemDescription, ItemFooter, ItemMedia, ItemTitle } from '@/components/ui/item';
import { Spinner } from '@/components/ui/spinner';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ApprovalReading } from '@/components/chat/approval-reading';
import { workspaceApi } from '@/lib/api';
import { useWorkspace } from '@/lib/workspace-context';
import { useTeamRoster } from '@/hooks/use-team-roster';
import { useMe } from '@/hooks/use-me';
import { useFormatters, useT } from '@/lib/i18n';
import { approvalActionBlockedReason, canActOnApproval, normalizePolicyRequirements } from '@/lib/approvals';
import { roleLabel } from '@/lib/roles';
import { queueDecision, queuedDecision, subscribeQueuedDecisions, undoDecision, UNDO_WINDOW_MS, type QueuedDecision } from '@/lib/approval-undo';
import type { MessageKey } from '@/lib/i18n/translate';
import type { ApprovalRequest } from '@/lib/types';

const KIND_KEYS: Record<string, MessageKey> = {
  service_request: 'approvals.kinds.service_request',
  agent_sharing_request: 'approvals.kinds.agentAccess',
  public_share_request: 'approvals.kinds.publicShare',
  thread_agent_request: 'approvals.kinds.agentAccess',
  issue_agent_request: 'approvals.kinds.agentAccess',
  deploy: 'approvals.kinds.deploy',
  spend: 'approvals.kinds.spend',
  external_send: 'approvals.kinds.external_send',
  repo_read: 'approvals.kinds.repo_read',
  repo_write: 'approvals.kinds.repo_write',
  data_delete: 'approvals.kinds.data_delete',
  shell: 'approvals.kinds.shell',
  other: 'approvals.kinds.generic',
};

type Busy = 'approve' | 'reject' | null;

/**
 * The approval gate, rendered where the work is — inline in the thread, and
 * (v1.1) expanded from an inbox row.
 *
 * The card starts from the snapshot the agent's message carried, then tracks
 * the live record: while the workspace still lists this id as pending it stays
 * actionable; the moment it disappears from that list (someone else decided,
 * or policy did) the card refetches once and shows the verdict.
 */
export function ApprovalCard({
  approval: initial,
  onResolved,
}: {
  approval: ApprovalRequest;
  /** Called with the fresh record after this card records a decision. */
  onResolved?: (approval: ApprovalRequest) => void;
}) {
  const t = useT();
  const { formatTime } = useFormatters();
  const { workspace, pendingApprovals, refreshApprovals } = useWorkspace();
  const team = useTeamRoster();
  const personName = (email: string) => team.find(person => person.email.toLowerCase() === email.replace(/^human:/, '').toLowerCase())?.displayName || email;
  const me = useMe(workspace?.slug || workspace?.workspaceId);

  const [approval, setApproval] = useState(initial);
  const [note, setNote] = useState('');
  const [showNote, setShowNote] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [large, setLarge] = useState(false);
  // A decision held for the undo window (lib/approval-undo): not sent yet.
  const [queued, setQueued] = useState<QueuedDecision | null>(() => queuedDecision(initial.id));
  useEffect(() => {
    setQueued(queuedDecision(approval.id));
    return subscribeQueuedDecisions(() => setQueued(queuedDecision(approval.id)));
  }, [approval.id]);

  // Live status: pending list is the cheap signal; the record is the truth.
  const stillPending = pendingApprovals.some((a) => a.id === approval.id);
  useEffect(() => {
    if (approval.status !== 'pending') return;
    const pending = pendingApprovals.find((a) => a.id === approval.id);
    if (pending) {
      setApproval(pending);
      return;
    }
    let cancelled = false;
    workspaceApi.getApproval(approval.id)
      .then((fresh) => { if (!cancelled && fresh.status !== 'pending') setApproval(fresh); })
      .catch(() => {});
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingApprovals, stillPending, approval.status, approval.id]);

  const requireLogin = Boolean(workspace?.requireLogin);
  const canDecide = canActOnApproval(me, approval, requireLogin);
  const blocked = approvalActionBlockedReason(me, approval, requireLogin);

  const baseRoleText = approval.requiredRole === 'admin'
    ? t('approvals.roleAdmin')
    : approval.requiredRole === 'owner' ? t('approvals.roleOwner') : t('approvals.roleAny');

  const requirements = normalizePolicyRequirements(approval.policyRequirements);
  const roleText = requirements?.members.length ? requirements.members.map(personName).join(', ') + (requirements.role_required ? ` + ${baseRoleText}` : '') : baseRoleText;

  // Who this is for: the named assignee, else the agent's owner, else the role.
  const addressee = approval.assigneeEmail ?? approval.ownerEmail ?? null;
  const addresseeText = addressee ? personName(addressee) : roleText;
  const myEmail = me?.email?.trim().toLowerCase() ?? null;

  const whoResolved = approval.resolvedBy === 'token' ? t('approvals.tokenHolder') : personName(approval.resolvedBy || '');

  const finish = (fresh: ApprovalRequest) => {
    setApproval(fresh);
    setNote('');
    setShowNote(false);
    setLarge(false);
    refreshApprovals().catch(() => {});
    onResolved?.(fresh);
  };

  const fail = (e: unknown) => {
    const msg = e instanceof Error ? e.message : '';
    toast.error(msg.includes('requires')
      ? t('approvals.roleHint', { role: roleText, yours: roleLabel(t, me?.role) || '—' })
      : t('approvals.failed'));
  };

  const send = async (decision: QueuedDecision, sentNote: string | undefined, keepalive: boolean) => {
    setBusy(decision);
    try {
      finish(await workspaceApi.resolveApproval(approval.id, decision, sentNote, { keepalive }));
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const undoToastId = `approval-undo-${approval.id}`;

  const undo = () => {
    toast.dismiss(undoToastId);
    if (undoDecision(approval.id)) toast(t('approvals.undone'), { duration: 3000 });
  };

  // Approve and Reject wait UNDO_WINDOW_MS before reaching the server; the toast offers the undo meanwhile.
  const decide = (decision: QueuedDecision) => {
    const sentNote = note.trim() || undefined;
    setLarge(false);
    queueDecision(approval.id, decision, (keepalive) => send(decision, sentNote, keepalive));
    const title = approval.action.length > 120 ? `${approval.action.slice(0, 119)}…` : approval.action;
    toast(t(decision === 'approve' ? 'approvals.undoApproved' : 'approvals.undoRejected', { seconds: String(UNDO_WINDOW_MS / 1000) }), {
      id: undoToastId,
      description: title,
      duration: UNDO_WINDOW_MS,
      action: { label: t('approvals.undo'), onClick: undo },
    });
  };

  const kindLabel = t(KIND_KEYS[approval.kind] ?? 'approvals.kinds.generic');

  const isPending = approval.status === 'pending';
  const verdictTone = approval.status === 'approved'
    ? 'text-success'
    : approval.status === 'rejected' ? 'text-destructive' : 'text-muted-foreground';

  // ---- Header ----------------------------------------------------------------
  const headerText = `${t('approvals.requested')} · ${approval.action}`;

  // ---- Verdict line ------------------------------------------------------------
  const verdictText = (() => {
    if (isPending) return null;
    if (approval.resolvedBy === 'policy') {
      return approval.status === 'approved' ? t('approvals.autoApproved') : t('approvals.autoRejected');
    }
    if (approval.status === 'expired') return t('approvals.expired');
    const ok = approval.status === 'approved';
    return ok ? t('approvals.approvedBy', { who: whoResolved }) : t('approvals.rejectedBy', { who: whoResolved });
  })();

  const blockedHint = requirements?.approved_by.includes(myEmail || '')
    ? t('approvals.yourApprovalRecorded')
    : requirements?.members.length && blocked
    ? t('approvals.waitingReviewers', { people: roleText })
    : blocked === 'signIn'
    ? t('approvals.signInHint')
    : blocked === 'assignee'
      ? t('approvals.assigneeHint', { who: addresseeText })
      : t('approvals.roleHint', { role: roleText, yours: roleLabel(t, me?.role) || '—' });

  // Pending cards always have a footer (the note button or the blocked hint).
  const hasFooter = isPending
    || Boolean(approval.details)
    || Boolean(approval.note && approval.resolvedBy !== 'policy')
    || Boolean(requirements?.approved_by.length);

  const riskVariant = approval.risk === 'high' ? 'destructive' : approval.risk === 'medium' ? 'warning' : 'secondary';

  return (
    <Item
      variant="outline"
      size="sm"
      className={cn('mt-1.5 max-w-xl items-start', isPending && 'border-warning/60')}
      data-testid="approval-card"
      data-kind-class="approval"
    >
      <ItemMedia variant="icon" className={cn(isPending ? 'text-warning' : 'text-muted-foreground')}>
        <Lock aria-hidden="true" />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="line-clamp-none flex-wrap">
          <span className="min-w-0 wrap-break-word">{headerText}</span>
          <Badge variant="outline" className="text-muted-foreground">{kindLabel}</Badge>
          {approval.risk && (
            <Badge variant={riskVariant}>{approval.risk} {t('approvals.risk')}</Badge>
          )}
        </ItemTitle>
        <ItemDescription className="line-clamp-none flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span className="inline-flex items-center gap-1">
            <ShieldAlert aria-hidden="true" className="size-3.5" />
            {t('approvals.needs', { role: roleText })}
          </span>
          {approval.requesterEmail && (
            <span>{t('approvals.onBehalfOf', { who: personName(approval.requesterEmail) })}</span>
          )}
          {isPending && queued && (
            <span className="font-medium text-warning" data-testid="approval-queued">
              {t(queued === 'approve' ? 'approvals.queuedApprove' : 'approvals.queuedReject')}
            </span>
          )}
          {verdictText && (
            <span className={cn('font-medium', verdictTone)}>
              {verdictText}
              {approval.resolvedAt && <span className="font-normal text-muted-foreground"> · {formatTime(approval.resolvedAt)}</span>}
            </span>
          )}
        </ItemDescription>
      </ItemContent>

      {/* Decision — Deny then Approve, as in shadcn AI Elements Confirmation */}
      {isPending && canDecide && queued && busy === null && (
        <ItemActions>
          <Button size="sm" variant="outline" onClick={undo} data-testid="approval-undo">
            <Undo2 data-icon="inline-start" />
            {t('approvals.undo')}
          </Button>
        </ItemActions>
      )}
      {isPending && canDecide && !queued && (
        <ItemActions>
          <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => decide('reject')}>
            {busy === 'reject' ? <Spinner data-icon="inline-start" /> : <X data-icon="inline-start" />}
            {busy === 'reject' ? t('approvals.sending') : t('approvals.reject')}
          </Button>
          <Button size="sm" disabled={busy !== null} onClick={() => decide('approve')}>
            {busy === 'approve' ? <Spinner data-icon="inline-start" /> : <Check data-icon="inline-start" />}
            {busy === 'approve' ? t('approvals.sending') : t('approvals.approve')}
          </Button>
        </ItemActions>
      )}

      {hasFooter && (
        // min-w-0: a long unbreakable line in the details (a source URL) must not widen the footer past the card,
        // which pushed the "view large" button off screen.
        <ItemFooter className="min-w-0 flex-col items-stretch">
          {approval.details && (
            <>
              <Button variant="ghost" size="xs" className="self-end text-muted-foreground" onClick={() => setLarge(true)} data-testid="approval-view-large">
                <Maximize2 data-icon="inline-start" />
                {t('approvals.viewLarge')}
              </Button>
              {/* The same reading as the large view, smaller and scrollable: no raw markdown in monospace. */}
              <div className="max-h-64 min-w-0 overflow-y-auto overscroll-contain rounded-lg border border-input px-3 py-2.5 dark:bg-input/30" data-testid="approval-preview">
                <ApprovalReading details={approval.details} compact />
              </div>
            </>
          )}
          {!isPending && approval.note && approval.resolvedBy !== 'policy' && (
            <p className="text-xs text-muted-foreground italic">“{approval.note}”</p>
          )}
          {!!requirements?.approved_by.length && <p className="text-xs text-muted-foreground">{t('approvals.reviewedBy', { people: requirements.approved_by.map(personName).join(', ') })}</p>}
          {isPending && canDecide && !queued && (showNote ? (
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t('approvals.notePlaceholder')}
              rows={2}
            />
          ) : (
            <Button variant="ghost" size="xs" className="self-start text-muted-foreground" onClick={() => setShowNote(true)}>
              {t('approvals.addNote')}
            </Button>
          ))}
          {isPending && !canDecide && (
            <p className="text-xs text-muted-foreground">{blockedHint}</p>
          )}
        </ItemFooter>
      )}
      {approval.details && (
        <Dialog open={large} onOpenChange={setLarge}>
          <DialogContent className="max-h-[92vh] sm:max-w-5xl">
            <DialogHeader>
              <DialogTitle className="text-lg leading-snug">{approval.action}</DialogTitle>
              <DialogDescription>{kindLabel} · {t('approvals.needs', { role: roleText })}</DialogDescription>
            </DialogHeader>
            <DialogBody>
              <ApprovalReading details={approval.details} />
            </DialogBody>
            {isPending && canDecide && !queued && (
              <DialogFooter className="flex-col items-stretch gap-2 sm:flex-col">
                <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('approvals.notePlaceholder')} rows={2} />
                <div className="flex justify-end gap-2">
                  <Button variant="outline" disabled={busy !== null} onClick={() => decide('reject')}>
                    {busy === 'reject' ? <Spinner data-icon="inline-start" /> : <X data-icon="inline-start" />}
                    {busy === 'reject' ? t('approvals.sending') : t('approvals.reject')}
                  </Button>
                  <Button disabled={busy !== null} onClick={() => decide('approve')}>
                    {busy === 'approve' ? <Spinner data-icon="inline-start" /> : <Check data-icon="inline-start" />}
                    {busy === 'approve' ? t('approvals.sending') : t('approvals.approve')}
                  </Button>
                </div>
              </DialogFooter>
            )}
          </DialogContent>
        </Dialog>
      )}
    </Item>
  );
}
