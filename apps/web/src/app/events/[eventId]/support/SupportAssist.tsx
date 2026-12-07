import { useEffect, useRef, useState } from 'react';
import { ClipboardCopy, ClipboardList, Sparkles } from 'lucide-react';
import type { SupportAssistInput } from '@cyris/contracts';
import { apiClient } from '@/lib/api-client';
import type { SupportLocale } from './support-copy';
import { supportAssistCopy } from './support-assist-copy';
import styles from './support.module.css';

type State =
  | { kind: 'idle' | 'busy' }
  | { kind: 'error'; status?: number }
  | { kind: 'ready'; text: string };

interface Props {
  eventId: string;
  displayLocale: SupportLocale;
  input: SupportAssistInput;
  applyReply?: (suggestion: string) => void;
  hasDraft?: boolean;
}

// Callers key this component by the input context, including the draft edit and ticket revision.
export function SupportAssist({ eventId, displayLocale, input, applyReply, hasDraft }: Props) {
  const copy = supportAssistCopy[displayLocale];
  const isReply = input.action === 'REPLY';
  const [state, setState] = useState<State>({ kind: 'idle' });
  const [copyStatus, setCopyStatus] = useState('');
  const handover = useRef<HTMLTextAreaElement>(null);
  const sequence = useRef(0);
  useEffect(() => () => { sequence.current++; }, []);

  async function generate() {
    if (state.kind === 'busy') return;
    const request = ++sequence.current;
    setCopyStatus('');
    setState({ kind: 'busy' });
    try {
      const response = await apiClient.assistSupport(eventId, input);
      if (request !== sequence.current) return;
      const text = response.data?.text.trim();
      setState(response.ok && text ? { kind: 'ready', text } : { kind: 'error', status: response.status });
    } catch {
      if (request === sequence.current) setState({ kind: 'error' });
    }
  }

  async function copyHandover() {
    if (!handover.current) return;
    try {
      await navigator.clipboard.writeText(handover.current.value);
      setCopyStatus(copy.copied);
    } catch {
      handover.current?.focus();
      handover.current?.select();
      setCopyStatus(copy.selected);
    }
  }

  const action = isReply ? copy.suggestReply : copy.prepareHandover;
  const title = isReply ? copy.replyTitle : copy.handoverTitle;
  const Icon = isReply ? Sparkles : ClipboardList;
  return (
    <div className={styles.assistance}>
      <button type="button" onClick={() => void generate()} disabled={state.kind === 'busy'}>
        <Icon size={16} aria-hidden="true" />{action}
      </button>
      {state.kind === 'busy' && <span role="status">{copy.preparing}</span>}
      {state.kind === 'error' && (
        <p role="alert" className={styles.feedback}>
          {state.status === 429 ? copy.busy
            : state.status === 409 ? copy.stale
            : isReply ? copy.replyError : copy.handoverError}
        </p>
      )}
      {state.kind === 'ready' && (
        <section className={styles.suggestion} aria-label={title}>
          {isReply ? (
            <>
              <h3>{title}</h3>
              <p className={styles.suggestionText}>{state.text}</p>
            </>
          ) : (
            <label>
              {copy.handoverNotes}
              <textarea ref={handover} readOnly rows={5} value={state.text} />
            </label>
          )}
          <div className={styles.actions}>
            {isReply ? (
              <button type="button" onClick={() => applyReply?.(state.text)}>
                {hasDraft ? copy.appendReply : copy.insertReply}
              </button>
            ) : (
              <button type="button" onClick={() => void copyHandover()}><ClipboardCopy size={15} aria-hidden="true" />{copy.copy}</button>
            )}
            <button type="button" className="btn-ghost" onClick={() => setState({ kind: 'idle' })}>{copy.dismiss}</button>
            {copyStatus && <span role="status">{copyStatus}</span>}
          </div>
        </section>
      )}
    </div>
  );
}
