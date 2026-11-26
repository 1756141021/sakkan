// A stream-json peer for the real SDK. No network, credentials or session files.
import { randomUUID } from 'node:crypto';
const session_id = '8ec62bb8-15a5-40d8-afbc-4c31158c4401';
const send = (data) => process.stdout.write(JSON.stringify(data) + '\n');
const respond = (request_id, response) =>
  send({ type: 'control_response', response: { subtype: 'success', request_id, response } });
const option = (flag) => process.argv.find((arg) => arg.startsWith(`${flag}=`))?.slice(flag.length + 1);
let model = option('--model') ?? 'fixture-claude';
let effort = option('--effort') ?? 'low';
const controls = [];
let user;
let configured = false;
function result(text, failed = false) {
  send({
    type: 'result',
    subtype: 'success',
    is_error: failed,
    result: text,
    session_id,
    uuid: randomUUID(),
    user_message_uuids: [user.uuid],
  });
}
let tail = '';
for await (const chunk of process.stdin.setEncoding('utf8')) {
  const lines = (tail + chunk).split('\n');
  tail = lines.pop();
  for (const line of lines) {
    const msg = JSON.parse(line);
    if (msg.type === 'control_request') {
      const req = msg.request;
      if (req.subtype === 'initialize') {
        respond(msg.request_id, {
          commands: [],
          agents: [],
          account: {},
          models: [
            {
              value: 'fixture-claude',
              displayName: 'Fixture Claude',
              description: 'Fixture model',
              supportedEffortLevels: ['low', 'high'],
            },
            { value: 'fixture-deep', displayName: 'Fixture Deep', supportedEffortLevels: ['low', 'high'] },
          ],
        });
      } else if (req.subtype === 'get_settings') {
        respond(msg.request_id, { applied: { model, effort } });
      } else if (req.subtype === 'set_model') {
        controls.push(req.subtype);
        model = req.model ?? 'fixture-claude';
        respond(msg.request_id, {});
      } else if (req.subtype === 'apply_flag_settings') {
        controls.push(req.subtype);
        if (model === 'fixture-claude' && req.settings.effortLevel === 'high') {
          send({
            type: 'control_response',
            response: { subtype: 'error', request_id: msg.request_id, error: 'fixture refusal' },
          });
        } else {
          effort = req.settings.effortLevel ?? 'low';
          respond(msg.request_id, {});
        }
      } else if (req.subtype === 'mcp_set_servers') {
        const header = req.servers.sakkan.headers.Authorization;
        const secret = header.slice(7);
        configured =
          header.startsWith('Bearer ') &&
          !!secret &&
          !process.argv.some((arg) => arg.includes(secret) || /--(permission-mode|setting-sources)/.test(arg));
        respond(msg.request_id, { added: ['sakkan'], removed: [], errors: {} });
      } else if (req.subtype === 'interrupt') {
        respond(msg.request_id, {});
        result('interrupted', true);
      } else respond(msg.request_id, {});
    } else if (msg.type === 'user') {
      user = msg;
      send({ type: 'system', subtype: 'init', session_id, uuid: randomUUID() });
      if (msg.message.content[0].text.includes('wait-for-interrupt')) continue;
      if (msg.message.content[0].text === 'model-state') {
        result(JSON.stringify({ model, effort, controls }));
        continue;
      }
      send({
        type: 'result',
        subtype: 'success',
        result: 'unrelated',
        user_message_uuids: [randomUUID()],
        session_id,
        uuid: randomUUID(),
      });
      send({
        type: 'control_request',
        request_id: randomUUID(),
        request: { subtype: 'can_use_tool', tool_name: 'Write', input: {}, tool_use_id: 'fake-tool' },
      });
    } else if (msg.type === 'control_response') {
      const permission = msg.response.response;
      result(JSON.stringify({ permission, configured, images: user.message.content.slice(1) }));
    }
  }
}
