import { Info } from 'lucide-react';
import { PARALLEL_AUTHOR, type Agent, type Message } from '@parallel/shared';
export function MessageText({ message, agent }: { message: Message; agent: Agent }) {
  if (message.role === 'agent' && message.author === PARALLEL_AUTHOR)
    return (
      <div className="parallel-message">
        <small>
          <Info size={14} aria-hidden="true" />
          {PARALLEL_AUTHOR}
        </small>
        <p>{message.text}</p>
      </div>
    );
  return (
    <>
      <small className={message.role === 'agent' ? `author-${agent.kind}` : ''}>
        {message.role === 'user' ? '妹妹' : (message.author ?? agent.name)}
      </small>
      <p>{message.text}</p>
    </>
  );
}
