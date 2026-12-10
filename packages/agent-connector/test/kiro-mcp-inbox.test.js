'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const KiroAdapter = require('../src/adapters/kiro');

// Only simulated subprocesses run. No real CLI, credentials, MCP, or model.
const SCRIPT = String.raw`
const fs = require('node:fs');
const readline = require('node:readline');
const mode = process.env.MCP_CASE;
const sid = 'current-session';
const out = (m) => process.stdout.write(JSON.stringify({jsonrpc:'2.0',...m})+'\n');
const ok = (id,result) => out({id,result});
const note = (method,params) => out({method,params});
const ready = (name, sessionId=sid) => note('_kiro.dev/mcp/server_initialized',{serverName:name,sessionId});
const fail = (name, sessionId=sid) => note('_kiro.dev/mcp/server_init_failure',{serverName:name,sessionId,error:'initialize timed out PRIVATE_ERROR https://private.invalid/?token=PRIVATE_KEY'});
const all = () => {ready('openagents-workspace');ready('opendb');};
readline.createInterface({input:process.stdin}).on('line',line=>{
 const m=JSON.parse(line);
 fs.appendFileSync(process.env.CAPTURE,JSON.stringify({method:m.method})+'\n');
 if(m.method==='initialize') {
  if(mode==='handshake_timeout') return;
  return ok(m.id,{protocolVersion:1,agentCapabilities:{loadSession:true,mcpCapabilities:{http:true,sse:false}}});
 }
 if(m.method==='session/new'||m.method==='session/load') {
  if(mode==='session_timeout') return;
  if(mode==='oidc') return out({id:m.id,error:{code:-32603,message:'Internal error',data:'Could not load your login: dispatch failure (io error): error sending request for url (https://oidc.us-east-2.amazonaws.com/token) PRIVATE_KEY'}});
  if(mode==='signed_out') return out({id:m.id,error:{code:-32603,message:'You are not logged in, please log in'}});
  if(mode==='failure'||mode==='oauth'||mode==='after_creation') ready('openagents-workspace');
  else if(!['unobserved','foreign','malformed','unknown_schema'].includes(mode)) all();
  if(mode==='failure') fail('opendb');
  if(mode==='workspace_failure') fail('openagents-workspace');
  if(mode==='oauth') note('_kiro.dev/mcp/oauth_request',{sessionId:sid,serverName:'opendb',oauthUrl:'https://auth.invalid/?token=PRIVATE_KEY&code=PRIVATE_OAUTH'});
  if(mode==='optional') fail('optional');
  if(mode==='disabled') fail('disabled');
  if(mode==='recovered') {fail('opendb');ready('opendb');}
  if(mode==='foreign') {ready('opendb','other-session');fail('openagents-workspace','other-session');}
  if(mode==='malformed') note('_kiro.dev/mcp/server_init_failure',{sessionId:{bad:true},serverName:'opendb'});
  if(mode==='unknown_schema') note('_kiro/mcp/status',{sessionId:sid,servers:[{name:'opendb',status:'failed'}]});
  if(mode==='load_replay') {
   note('_kiro.dev/mcp/server_init_failure',{sessionId:sid,serverName:'opendb',_meta:{kiro:{replay:true}}});
   note('session/update',{sessionId:sid,update:{sessionUpdate:'agent_thought_chunk',content:{type:'text',text:'PRIVATE_REPLAY_REASONING'},_meta:{kiro:{replay:true}}}});
  }
  if(mode==='privacy') {
   process.stdout.write('PRIVATE_RAW_REASONING PRIVATE_KEY\n');
   ready('https://secret.invalid/?oauth=PRIVATE_OAUTH');
   process.stderr.write('PRIVATE_STDERR_REASONING PRIVATE_KEY\n');
  }
  if(mode==='recovered_oidc') process.stderr.write('dispatch failure sending request https://oidc.us-east-2.amazonaws.com/token\n');
  ok(m.id,m.method==='session/new'?{sessionId:sid}:{});
  if(mode==='after_creation') setTimeout(()=>fail('opendb'),8);
  if(mode==='foreign') setTimeout(all,8);
  return;
 }
 if(m.method==='session/prompt') {
  if(mode==='watchdog') return;
  note('session/update',{sessionId:sid,update:{sessionUpdate:'agent_thought_chunk',content:{type:'text',text:'PRIVATE_REASONING PRIVATE_KEY'}}});
  note('session/update',{sessionId:sid,update:{sessionUpdate:'tool_call',toolCallId:'q1',kind:'execute',rawInput:{sql:'PRIVATE_SQL'},_meta:{kiro:{mcpServerName:'opendb',toolName:'query'}},title:'PRIVATE_TOOL_LABEL'}});
  if(mode==='late_failure') {
   fs.appendFileSync(process.env.CAPTURE,JSON.stringify({mutation:true})+'\n');
   fail('opendb');
   return out({id:m.id,error:{code:-32603,message:'Internal error',data:'dispatch failure: error in response stream PRIVATE_KEY'}});
  }
  note('session/update',{sessionId:sid,update:{sessionUpdate:'tool_call_update',toolCallId:'q1',status:'completed',rawOutput:{text:'PRIVATE_QUERY_RESULT'}}});
  if(mode==='foreign_late') {
   fail('opendb','other-session');
   note('session/update',{sessionId:'other-session',update:{sessionUpdate:'tool_call',toolCallId:'foreign',_meta:{kiro:{mcpServerName:'opendb'}}}});
   note('session/update',{sessionId:'other-session',update:{sessionUpdate:'tool_call_update',toolCallId:'foreign',status:'completed'}});
  }
  note('session/update',{sessionId:sid,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'ok'}}});
  return ok(m.id,{stopReason:'end_turn'});
 }
});
`;

function harness(t, mode = 'ready', options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kiro-mcp-inbox-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const script = path.join(dir, 'fake-cli.js');
  const capture = path.join(dir, 'requests.jsonl');
  fs.writeFileSync(script, SCRIPT);
  const profileDir = path.join(dir, '.kiro', 'agents');
  fs.mkdirSync(profileDir, { recursive: true });
  fs.writeFileSync(path.join(profileDir, 'required.json'), JSON.stringify({
    includeMcpJson: false,
    mcpServers: {
      opendb: { waitForReady: true, url: 'https://private.invalid', headers: { Authorization: 'Bearer PRIVATE_KEY' } },
      optional: { waitForReady: false }, disabled: { waitForReady: true, disabled: true },
    },
  }));
  const a = new KiroAdapter({ workspaceId: `mcp-test-${path.basename(dir)}`, channelName: 'thread', agentName: 'bot',
    token: 'PRIVATE_WORKSPACE_TOKEN', endpoint: 'https://backend.invalid', workingDir: dir,
    agentEnv: { ...process.env, KIRO_AGENT: 'required', MCP_CASE: mode, CAPTURE: capture, OPENDB_TOKEN: 'PRIVATE_KEY' },
  });
  a._sessionsFile = path.join(dir, 'sessions.json');
  a._mcpObservationMs = 25;
  a._handshakeTimeoutMs = 500;
  const logs = [], errors = [], responses = [];
  a._log = (line) => logs.push(String(line));
  a.sendThinking = a.sendStatus = a.sendTodos = async () => {};
  a.sendError = async (channel, text) => errors.push(text);
  a.sendResponse = async (channel, text) => responses.push(text);
  a.getBrowserEnabled = async () => false;
  a.client = { getSession: async () => ({ title: 'Test', titleManuallySet: true }), getRecentMessages: async () => [] };
  a._findKiroBinary = () => process.execPath;
  a._readVersionRaw = () => 'kiro-cli 3.6.2';
  a._spawnKiro = (bin, args, opts) => spawn(process.execPath, [script, ...args], { ...opts, stdio: ['pipe', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
  Object.assign(a, options);
  const frames = () => fs.existsSync(capture) ? fs.readFileSync(capture, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
  const diagnostics = () => logs.filter((s) => s.startsWith('Kiro diagnostic ')).map((s) => JSON.parse(s.slice('Kiro diagnostic '.length)));
  const run = (resumeId = null) => a._runTurn({ channel: 'thread', bin: process.execPath, args: ['acp', '--agent', 'required'], cwd: dir,
    env: a.agentEnv, resumeId, mcpServers: [{ name: 'openagents-workspace', command: 'not-started', args: [], env: [] }],
    blocks: [{ type: 'text', text: 'PRIVATE_PROMPT' }], secrets: ['PRIVATE_KEY', 'PRIVATE_WORKSPACE_TOKEN'],
  });
  return { a, dir, logs, errors, responses, frames, diagnostics, run };
}
const prompts = (h) => h.frames().filter((f) => f.method === 'session/prompt');
const last = (h) => h.diagnostics().filter((d) => d.event === 'finished').at(-1);

test('MCP real observado en frames habilita el prompt sin gastar el margen adicional', async (t) => {
  const h = harness(t, 'ready', { _mcpObservationMs: 1000 });
  const result = await h.run();
  assert.equal(result.diagnostic.readiness, 'observed');
  assert.equal(prompts(h).length, 1);
  assert.equal(last(h).mcpToolsStarted, 1);
  assert.equal(last(h).mcpToolsCompleted, 1);
  const d = h.diagnostics();
  const start = d.find((x) => x.stage === 'mcp_readiness' && x.event === 'stage');
  const finish = d.find((x) => x.event === 'mcp_readiness');
  assert.ok(finish.elapsedMs - start.elapsedMs < 500);
  assert.deepEqual(last(h).servers.filter((s) => s.required).map((s) => s.server).sort(), ['openagents-workspace', 'opendb']);
});

for (const scenario of ['failure', 'workspace_failure', 'oauth', 'after_creation']) {
  test(`${scenario}: falla explícita de requerido aborta antes del prompt, sin reintentos`, async (t) => {
    const h = harness(t, scenario);
    await h.a._handleMessage({ content: 'PRIVATE_PROMPT', sessionId: 'thread' });
    assert.equal(prompts(h).length, 0);
    assert.equal(h.frames().filter((f) => f.method === 'session/new').length, 1);
    assert.equal(last(h).category, 'required_mcp_unavailable');
    assert.equal(last(h).promptSent, false);
    assert.equal(h.errors.length, 1);
    assert.match(h.errors[0], /prompt was not sent/);
    assert.ok(!JSON.stringify(h.logs.concat(h.errors)).includes('PRIVATE_OAUTH'));
    assert.ok(!JSON.stringify(h.logs.concat(h.errors)).includes('PRIVATE_KEY'));
  });
}

test('MCP init timeout queda separado del handshake ACP', async (t) => {
  const h = harness(t, 'failure');
  await h.run();
  assert.equal(h.diagnostics().find((d) => d.event === 'mcp' && d.server === 'opendb').category, 'mcp_init_timeout');
  assert.equal(last(h).stage, 'mcp_readiness');
});

for (const scenario of ['optional', 'disabled', 'recovered']) {
  test(`${scenario}: solo el estado actual de requeridos bloquea, sin inferir ausencia por configuración`, async (t) => {
    const h = harness(t, scenario);
    const result = await h.run();
    assert.equal(result.mcpBlocked, null);
    assert.equal(prompts(h).length, 1);
    assert.equal(result.diagnostic.readiness, 'observed');
  });
}

for (const scenario of ['unobserved', 'malformed', 'unknown_schema']) {
  test(`${scenario}: configuración y silencio no prueban carga ni ausencia; no se inventa RPC`, async (t) => {
    const h = harness(t, scenario);
    const result = await h.run();
    assert.equal(result.diagnostic.readiness, 'unobserved');
    assert.equal(prompts(h).length, 1);
    assert.deepEqual(h.frames().map((f) => f.method), ['initialize', 'session/new', 'session/prompt']);
    const gate = h.diagnostics().find((d) => d.event === 'mcp_readiness');
    const began = h.diagnostics().find((d) => d.stage === 'mcp_readiness' && d.event === 'stage');
    assert.ok(gate.elapsedMs - began.elapsedMs >= 20);
    if (scenario === 'unknown_schema') assert.equal(last(h).unknownMcpEvents, 1);
  });
}

test('eventos antes de session/new se asocian por ID y los de otra sesión no contaminan', async (t) => {
  const h = harness(t, 'foreign');
  const result = await h.run();
  assert.equal(result.diagnostic.readiness, 'observed');
  assert.equal(last(h).ignoredSessions, 2);
  assert.equal(last(h).servers.some((s) => s.state === 'failed'), false);
  assert.equal(prompts(h).length, 1);
});

test('estado MCP no se hereda entre procesos o vueltas del mismo adaptador', async (t) => {
  const h = harness(t);
  await h.run();
  h.a.agentEnv.MCP_CASE = 'unobserved';
  await h.run();
  const done = h.diagnostics().filter((d) => d.event === 'finished');
  assert.equal(done[0].readiness, 'observed');
  assert.equal(done[1].readiness, 'unobserved');
  assert.notEqual(done[0].runId, done[1].runId);
  assert.equal(prompts(h).length, 2);
});

test('session/load no toma eventos replay por fallos actuales', async (t) => {
  const h = harness(t, 'load_replay');
  const result = await h.run('current-session');
  assert.equal(result.diagnostic.readiness, 'observed');
  assert.equal(result.mcpBlocked, null);
  assert.equal(prompts(h).length, 1);
  assert.ok(!h.logs.join('\n').includes('PRIVATE_REPLAY_REASONING'));
});

test('late failure se registra en fase prompt y no reenvía trabajo tras la mutación', async (t) => {
  const h = harness(t, 'late_failure');
  await h.a._handleMessage({ content: 'PRIVATE_PROMPT', sessionId: 'thread' });
  assert.equal(prompts(h).length, 1);
  assert.equal(h.frames().filter((f) => f.mutation).length, 1);
  const failure = h.diagnostics().find((d) => d.event === 'mcp' && d.state === 'failed');
  assert.equal(failure.stage, 'prompt');
  assert.equal(failure.promptSent, true);
  assert.equal(last(h).category, 'upstream_stream_failure');
});

test('late failure de otra sesión no altera el estado de la sesión activa', async (t) => {
  const h = harness(t, 'foreign_late');
  await h.run();
  assert.equal(last(h).readiness, 'observed');
  assert.equal(last(h).ignoredSessions, 3);
  assert.equal(last(h).mcpToolsStarted, 1);
  assert.equal(last(h).mcpToolsCompleted, 1);
});

for (const scenario of ['handshake_timeout', 'session_timeout', 'signed_out', 'oidc']) {
  test(`${scenario}: diagnóstico distingue etapa y causa, sin prompt ni reintento`, async (t) => {
    const h = harness(t, scenario, { _handshakeTimeoutMs: 80 });
    await h.a._handleMessage({ content: 'PRIVATE_PROMPT', sessionId: 'thread' });
    const expected = { handshake_timeout: 'acp_initialize_timeout', session_timeout: 'session_new_timeout', signed_out: 'auth_required', oidc: 'auth_oidc_transport' }[scenario];
    assert.equal(last(h).category, expected);
    assert.equal(prompts(h).length, 0);
    assert.equal(h.frames().filter((f) => f.method === 'initialize').length, 1);
    if (scenario === 'oidc') {
      assert.match(h.errors[0], /does not establish invalid credentials/);
      assert.ok(!h.errors[0].includes('kiro-cli login'));
    }
  });
}

test('watchdog se mantiene, con etapa prompt y sin reintentar el turno', async (t) => {
  const h = harness(t, 'watchdog');
  assert.equal(h.a._watchdogIntervalMs, 15000);
  assert.equal(h.a._watchdogMax, 20);
  h.a._watchdogIntervalMs = 20;
  h.a._watchdogMax = 8;
  await h.run();
  assert.equal(last(h).category, 'watchdog_silence');
  assert.equal(last(h).stage, 'prompt');
  assert.equal(prompts(h).length, 1);
});

test('diagnóstico excluye secretos, OAuth, prompt, stderr, output no JSON y razonamientos', async (t) => {
  const h = harness(t, 'privacy');
  await h.a._handleMessage({ content: 'PRIVATE_PROMPT', sessionId: 'thread' });
  const logs = h.logs.join('\n');
  for (const value of ['PRIVATE_', 'https://', 'Bearer ', 'private.invalid']) assert.ok(!logs.includes(value), logs);
  assert.equal(last(h).unparsedLines, 1);
  assert.equal(last(h).category, 'completed');
});

test('un fallo OIDC recuperado en stderr no transforma una sesión completada en fallo de auth', async (t) => {
  const h = harness(t, 'recovered_oidc');
  await h.run();
  assert.equal(last(h).category, 'completed');
});

test('configuración efectiva usa perfil local habilitado y solo workspace explícito es requerido por el cliente', (t) => {
  const h = harness(t);
  const c = h.a._mcpConfiguration(h.dir, ['acp', '--agent', 'required'], [{ name: 'openagents-workspace' }, { name: 'extra' }]);
  assert.equal(c.profileSource, 'local_profile');
  assert.equal(c.servers.get('opendb').required, true);
  assert.equal(c.servers.get('optional').required, false);
  assert.equal(c.servers.has('disabled'), false);
  assert.equal(c.servers.get('extra').required, false);
  assert.equal(c.servers.get('openagents-workspace').required, true);
});

test('perfil local prevalece sobre global, y uno local ilegible no inventa un fallback cargado', (t) => {
  const h = harness(t);
  const home = path.join(h.dir, 'home');
  const globalDir = path.join(home, '.kiro', 'agents');
  fs.mkdirSync(globalDir, { recursive: true });
  fs.writeFileSync(path.join(globalDir, 'required.json'), JSON.stringify({ mcpServers: { globalOnly: { waitForReady: true } } }));
  t.mock.method(os, 'homedir', () => home);
  const config = () => h.a._mcpConfiguration(h.dir, ['acp', '--agent', 'required'], []);
  assert.equal(config().profileSource, 'local_profile');
  assert.equal(config().servers.has('globalOnly'), false);
  const local = path.join(h.dir, '.kiro', 'agents', 'required.json');
  fs.rmSync(local);
  assert.equal(config().profileSource, 'global_profile');
  assert.equal(config().servers.get('globalOnly').required, true);
  fs.writeFileSync(local, '{');
  assert.equal(config().profileSource, 'unreadable');
  assert.equal(config().servers.has('globalOnly'), false);
});

test('un perfil ilegible conserva incertidumbre aun si se observa el MCP workspace', async (t) => {
  const h = harness(t);
  fs.writeFileSync(path.join(h.dir, '.kiro', 'agents', 'required.json'), '{');
  await h.run();
  assert.equal(last(h).profileSource, 'unreadable');
  assert.equal(last(h).readiness, 'unobserved');
  assert.equal(prompts(h).length, 1);
});

test('fallo de spawn queda diagnosticado sin publicar el mensaje crudo', async (t) => {
  const h = harness(t);
  h.a._spawnKiro = () => { throw new Error('PRIVATE_KEY PRIVATE_RAW_REASONING'); };
  await h.run();
  assert.equal(last(h).category, 'spawn_failed');
  assert.equal(last(h).stage, 'spawn');
  assert.ok(!h.logs.join('\n').includes('PRIVATE_'));
  assert.equal(h.frames().length, 0);
});
