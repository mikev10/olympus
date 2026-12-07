/**
 * A recording endpoint on the host (R82), which the driver's own relay can be
 * pointed at in place of the API. It records every request it is sent and
 * answers a `POST /v1/responses` with a scripted tool call, or with text once
 * every scripted call's result has arrived. It calls no model, so what it
 * shows is what the CLI sent, never what a model chose.
 *
 * The capture endpoint in `src/capture.ts` cannot stand in for it: that one
 * ends the turn at once, so no tool ever runs under it.
 */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

/** One request the CLI sent, as the endpoint received it through the relay. */
export interface RecordedRequest {
  readonly method: string;
  readonly url: string;
  readonly body: string;
}

/**
 * A tool call the endpoint answers a turn with. The pinned CLI offers
 * `apply_patch` as a `custom` tool, which takes free text, and every other
 * tool as a `function`, which takes JSON arguments.
 */
export type ScriptedCall =
  | { readonly kind: 'function'; readonly name: string; readonly arguments: Readonly<Record<string, unknown>> }
  | { readonly kind: 'custom'; readonly name: string; readonly input: string };

/** What the endpoint ends a turn with. */
export const RECORDED_ANSWER = 'recorded';

/** The id the endpoint gives the scripted call at `index`, which the CLI returns on that call's result. */
export function recordedCallId(index: number): string {
  return `call_recorded_${String(index)}`;
}

function field(value: unknown, key: string): unknown {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined;
}

/**
 * The result the request carries for each scripted call it holds one for, by
 * call id, as the JSON of the item's `output`. Read from the request alone,
 * so the endpoint counts no turns.
 */
export function toolOutputsIn(body: string): ReadonlyMap<string, string> {
  const outputs = new Map<string, string>();
  let input: unknown;
  try {
    input = field(JSON.parse(body), 'input');
  } catch {
    return outputs;
  }
  for (const item of Array.isArray(input) ? (input as unknown[]) : []) {
    const type = field(item, 'type');
    const callId = field(item, 'call_id');
    if (typeof type === 'string' && type.endsWith('_output') && typeof callId === 'string') outputs.set(callId, JSON.stringify(field(item, 'output')));
  }
  return outputs;
}

/** Whether the request offers a tool of this name. A call for a tool the session does not hold is never sent. */
function offers(body: string, name: string): boolean {
  let tools: unknown;
  try {
    tools = field(JSON.parse(body), 'tools');
  } catch {
    return false;
  }
  return Array.isArray(tools) && tools.some((tool: unknown) => field(tool, 'name') === name);
}

/** One server-sent event, framed as the Responses API frames it. */
function sse(name: string, data: unknown): string {
  return `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
}

export interface Recorder {
  readonly port: number;
  readonly recorded: readonly RecordedRequest[];
  /** The calls every later turn is answered with, in order, one per request, before the turn ends with text. */
  answerWithToolCalls(calls: readonly ScriptedCall[]): void;
  close(): Promise<void>;
}

export async function startRecorder(): Promise<Recorder> {
  const recorded: RecordedRequest[] = [];
  let script: readonly ScriptedCall[] = [];
  const server = createServer((q, s) => {
    const parts: Buffer[] = [];
    q.on('data', (c: Buffer) => parts.push(c));
    q.on('end', () => {
      const body = Buffer.concat(parts).toString('utf8');
      const url = q.url ?? '';
      recorded.push({ method: q.method ?? '', url, body });
      if (q.method !== 'POST' || (url.split('?')[0] ?? '') !== '/v1/responses') {
        s.writeHead(404, { 'content-type': 'application/json' });
        s.end(JSON.stringify({ error: { message: 'the recording endpoint answers responses only' } }));
        return;
      }
      // Which call comes next is read from the history a request carries. One that names an earlier response
      // instead carries only what is new, and would be answered with the first call for ever (codex-6, gemini-3).
      let linked: unknown;
      try {
        linked = field(JSON.parse(body), 'previous_response_id');
      } catch {
        linked = undefined;
      }
      if (linked !== undefined && linked !== null) {
        s.writeHead(400, { 'content-type': 'application/json' });
        s.end(JSON.stringify({ error: { message: 'the recording endpoint reads a request that carries its whole history, and this one names previous_response_id' } }));
        return;
      }
      const done = toolOutputsIn(body);
      const next = script.findIndex((call, i) => !done.has(recordedCallId(i)) && offers(body, call.name));
      const call = script[next];
      const item =
        call === undefined
          ? { type: 'message', id: 'msg_recorded', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: RECORDED_ANSWER, annotations: [] }] }
          : call.kind === 'custom'
            ? { type: 'custom_tool_call', id: `ctc_recorded_${String(next)}`, call_id: recordedCallId(next), name: call.name, input: call.input, status: 'completed' }
            : { type: 'function_call', id: `fc_recorded_${String(next)}`, call_id: recordedCallId(next), name: call.name, arguments: JSON.stringify(call.arguments), status: 'completed' };
      // The relay's meter reads a usage from every completed response, so one is given (D-P13-06).
      const usage = { input_tokens: 10, input_tokens_details: { cached_tokens: 0 }, output_tokens: 1, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 11 };
      s.writeHead(200, { 'content-type': 'text/event-stream' });
      s.end(
        sse('response.created', { type: 'response.created', response: { id: 'resp_recorded', status: 'in_progress', output: [], usage: null } }) +
          sse('response.output_item.done', { type: 'response.output_item.done', output_index: 0, item }) +
          sse('response.completed', { type: 'response.completed', response: { id: 'resp_recorded', status: 'completed', output: [item], usage } }),
      );
    });
  });
  // Every interface: on a Linux engine the host gateway is the bridge's address, not loopback.
  await new Promise<void>((done) => server.listen(0, '0.0.0.0', done));
  const { port } = server.address() as AddressInfo;
  return {
    port,
    recorded,
    answerWithToolCalls: (calls) => {
      script = [...calls];
    },
    close: () =>
      new Promise<void>((done) =>
        server.close(() => {
          done();
        }),
      ),
  };
}
