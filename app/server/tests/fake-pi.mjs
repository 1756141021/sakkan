const send = (data) => process.stdout.write(JSON.stringify(data) + '\r\n');
const response = (id, command, data) => send({ type: 'response', id, command, success: true, data });
let tail = '';
let prompt;
for await (const chunk of process.stdin.setEncoding('utf8')) {
  const lines = (tail + chunk).split('\n');
  tail = lines.pop();
  for (const line of lines) {
    const cmd = JSON.parse(line);
    if (cmd.type === 'get_state') response(cmd.id, cmd.type, { sessionFile: 'example.jsonl' });
    if (cmd.type === 'prompt') {
      prompt = cmd;
      if (cmd.message === 'wait-for-interrupt') continue;
      response(cmd.id, cmd.type, { disposition: 'started' });
      const message = (text) =>
        send({ type: 'message_end', message: { role: 'assistant', content: [{ type: 'text', text }] } });
      message('discard');
      send({ type: 'agent_end', willRetry: true });
      send({ type: 'auto_retry_start' });
      setTimeout(() => {
        send({ type: 'auto_retry_end', success: true });
        message(JSON.stringify({ images: cmd.images, args: process.argv.slice(2), text: cmd.message }));
        send({ type: 'agent_end', willRetry: false });
        send({ type: 'agent_settled', aborted: false });
      }, 30);
    }
    if (cmd.type === 'abort') {
      response(cmd.id, cmd.type, {});
      response(prompt.id, 'prompt', { disposition: 'started' });
      send({ type: 'agent_settled', aborted: true });
    }
  }
}
