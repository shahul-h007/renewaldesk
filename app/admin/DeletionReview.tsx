import { useState, type FormEventHandler } from 'react';

export type Deletion = {
  kind: 'deletion';
  scope: 'business' | 'customer';
  shopId: string;
  target: string;
  result: {
    review: string | null;
    blocked: string | null;
    label: string;
    business: string;
    impact?: Record<string, number>;
  };
};

export function DeletionReview({
  request,
  busy,
  close,
  submit,
}: {
  request: Deletion;
  busy: boolean;
  close: () => void;
  submit: FormEventHandler<HTMLFormElement>;
}) {
  const [confirmation, setConfirmation] = useState('');
  const [reason, setReason] = useState('');
  const { scope, target, result } = request;
  const { impact, blocked } = result;
  const whole = scope === 'business';
  const id = target.slice(0, 8).toUpperCase();
  const phrase = 'DELETE ' + id;
  return (
    <form onSubmit={submit}>
      <h2>Delete {scope}?</h2>
      <p>
        <strong>
          {result.label} · #{id}
        </strong>
        {!whole && <> in {result.business}</>}
      </p>
      {blocked || !result.review || !impact ? (
        <p role="alert">{blocked || 'Review unavailable. Close and try again.'}</p>
      ) : (
        <>
          <div className="callout">
            <strong>This is permanent.</strong>
            {whole ? (
              <p>
                Removes the entire workspace, including {impact.customers} customer records (
                {impact.archived} archived), {impact.members} memberships, {impact.tickets} support
                cases, sticker packs and {impact.tags} SmartTags. Sign-in accounts remain.
              </p>
            ) : (
              <p>
                Removes only this customer and their history. Linked SmartTags will stop working (
                {impact.tags}). The business and its other customers stay.
              </p>
            )}
            <p>
              {impact.assets} assets · {impact.records} service records · {impact.schedules} schedules ·{' '}
              {impact.reminders} reminders
            </p>
          </div>
          <label>
            Reason for deletion
            <select name="reason" required value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="">Choose a reason</option>
              <option>Verified deletion request</option>
              <option>Duplicate record</option>
              <option>Created in error</option>
              <option>Test data</option>
            </select>
          </label>
          <label>
            Type {phrase} to confirm
            <input
              name="confirm"
              required
              autoComplete="off"
              spellCheck={false}
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
              maxLength={phrase.length}
            />
          </label>
          <small>This review expires in 3 minutes. Your action will be logged.</small>
        </>
      )}
      <div className="actions">
        <button type="button" onClick={close} disabled={busy}>
          Cancel
        </button>
        {!blocked && result.review && impact && (
          <button
            className="danger solid"
            type="submit"
            disabled={busy || !reason || confirmation.toUpperCase() !== phrase}
          >
            Permanently delete {scope}
          </button>
        )}
      </div>
    </form>
  );
}
