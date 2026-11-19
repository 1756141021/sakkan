import { useLayoutEffect, useRef } from 'react';
import { ArrowUp } from 'lucide-react';
export function CommentInput({
  value,
  onChange,
  onSend,
  placeholder,
  disabled,
  hint,
  focusKey,
}: {
  value: string;
  onChange: (text: string) => void;
  onSend: () => void;
  placeholder: string;
  disabled: boolean;
  hint?: string;
  focusKey?: unknown;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, [focusKey]);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.style.height = 'auto';
    el.style.height = Math.min(140, el.scrollHeight) + 'px';
  }, [value]);
  return (
    <>
      <textarea
        ref={ref}
        className="comment-input"
        rows={1}
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229) {
            e.preventDefault();
            if (!disabled && value.trim()) onSend();
          }
        }}
      />
      <div className="comment-footer">
        <small>{hint}</small>
        <button className="comment-send" aria-label="送出留言" disabled={disabled || !value.trim()} onClick={onSend}>
          <ArrowUp size={17} />
        </button>
      </div>
    </>
  );
}
