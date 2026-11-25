const send = (data) => process.stdout.write(JSON.stringify(data) + '\r\n');
const response = (id, command, data) => send({ type: 'response', id, command, success: true, data });
let tail = '';
let prompt;
const dialogs = new Map();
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
      if (cmd.message === 'dialogs') {
        for (const [method, fields] of Object.entries({
          confirm: { title: 'Clear?', message: 'All messages', timeout: 5000 },
          select: { title: 'Pick', options: ['One', 'Two'] },
          input: { title: 'Input' },
          editor: { title: 'Editor' },
          notify: { title: '', message: 'No reply needed' },
          cancel: { title: 'Cancel?', message: 'Ignore' },
        }))
          send({
            type: 'extension_ui_request',
            id: method,
            method: method === 'cancel' ? 'confirm' : method,
            ...fields,
          });
        continue;
      }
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
    if (cmd.type === 'extension_ui_response') {
      dialogs.set(cmd.id, cmd);
      if (dialogs.size === 5) {
        send({
          type: 'message_end',
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: JSON.stringify(Object.fromEntries(dialogs)) }],
          },
        });
        send({ type: 'agent_settled', aborted: false });
      }
    }
    if (cmd.type === 'abort') {
      response(cmd.id, cmd.type, {});
      response(prompt.id, 'prompt', { disposition: 'started' });
      send({ type: 'agent_settled', aborted: true });
    }
  }
}
