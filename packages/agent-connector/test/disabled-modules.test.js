'use strict';

// Every workspace tool module can be switched off for an agent, the Knowledge
// can be left read-only, and a call to a tool of a disabled module is refused
// even if the client asks for it by name.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { buildToolDefs, McpServer, MODULES, disabledModulesFromFlags } = require('../src/mcp-server');
const { disabledModulesFor } = require('../src/skill-catalog');
const KiroAdapter = require('../src/adapters/kiro');

const names = (disabled) => buildToolDefs(new Set(disabled)).map((t) => t.name);
const ALL = names([]);

describe('workspace tool modules', () => {
  it('lists every module that can be switched off', () => {
    assert.deepEqual(MODULES, ['files', 'search', 'browser', 'tunnel', 'todos', 'timers', 'routines', 'notifications', 'knowledge', 'knowledge-write']);
  });

  it('drops the tools of each disabled module and nothing else', () => {
    const expected = {
      files: ['workspace_list_files', 'workspace_read_file', 'workspace_publish_project', 'workspace_write_file', 'workspace_delete_file'],
      routines: ['workspace_create_routine', 'workspace_list_routines', 'workspace_update_routine', 'workspace_cancel_routine'],
      timers: ['workspace_create_timer', 'workspace_list_timers', 'workspace_cancel_timer'],
      todos: ['workspace_put_todos', 'workspace_get_todos'],
      'knowledge-write': ['workspace_write_knowledge', 'workspace_delete_knowledge'],
    };
    for (const [mod, gone] of Object.entries(expected)) {
      assert.deepEqual(ALL.filter((n) => !names([mod]).includes(n)), gone, mod);
    }
    assert.ok(names(['browser']).every((n) => !/^workspace_(fetch_url|browser_)/.test(n)));
  });

  it('knowledge-write leaves the Knowledge readable', () => {
    const left = names(['knowledge-write']);
    assert.ok(left.includes('workspace_list_knowledge') && left.includes('workspace_read_knowledge'));
    assert.ok(!left.includes('workspace_write_knowledge') && !left.includes('workspace_delete_knowledge'));
    // The whole module off wins over the write switch.
    assert.ok(!names(['knowledge']).some((n) => /knowledge/.test(n)));
  });

  it('with every module off only the core, approval and v1.1 tools are left', () => {
    const left = names(MODULES);
    assert.ok(left.includes('workspace_get_history') && left.includes('workspace_request_approval'));
    for (const n of left) assert.doesNotMatch(n, /file|browser|fetch_url|image|tunnel|todo|timer|routine|notification|knowledge/, n);
  });
});

describe('mcp-server flags', () => {
  it('turns every --disable-<module> flag into a disabled module and ignores the rest', () => {
    const set = disabledModulesFromFlags({ 'disable-routines': true, 'disable-knowledge-write': true, 'disable-search': true, 'disable-nope': true, 'workspace-id': 'x' });
    assert.deepEqual([...set].sort(), ['knowledge-write', 'routines', 'search']);
    assert.deepEqual([...disabledModulesFromFlags({})], []);
    assert.deepEqual([...disabledModulesFromFlags({ 'disable-files': true, 'disable-browser': true, 'disable-knowledge': true })].sort(), ['browser', 'files', 'knowledge']);
  });
});

describe('calls to a disabled module', () => {
  const server = (disabled) => new McpServer({
    endpoint: 'https://example.test', workspaceId: 'ws-1', token: 'test-token', channelName: 'general', agentName: 'a',
    disabledModules: new Set(disabled),
    wsClient: {
      async createRoutine() { throw new Error('the routine must not be created'); },
      async writeKnowledge() { throw new Error('the Knowledge must not be written'); },
    },
  });

  it('are refused by name, even though the client never saw the tool listed', async () => {
    await assert.rejects(server(['routines'])._dispatch('workspace_create_routine', { name: 'x', message: 'y', interval_minutes: 5 }), /disabled for this agent/);
    await assert.rejects(server(['knowledge-write'])._dispatch('workspace_write_knowledge', { title: 't', content: 'c' }), /disabled for this agent/);
    await assert.rejects(server(['knowledge'])._dispatch('workspace_read_knowledge', { entry_id: '1' }), /disabled for this agent/);
  });

  it('keeps the old answer for a tool that does not exist', async () => {
    await assert.rejects(server(['routines'])._dispatch('workspace_no_such_tool', {}), /Unknown tool/);
  });
});

describe('agent config', () => {
  it('disabled_modules adds to what the skills switches disable; unknown names are ignored', () => {
    assert.deepEqual([...disabledModulesFor({})], []);
    assert.deepEqual([...disabledModulesFor(null)], []);
    assert.deepEqual([...disabledModulesFor({ skills: { browser: false } })], ['browser']);
    assert.deepEqual(
      [...disabledModulesFor({ skills: { browser: false }, disabled_modules: ['routines', 'knowledge-write', 'search', 'made-up', 7] })].sort(),
      ['browser', 'knowledge-write', 'routines', 'search'],
    );
    assert.deepEqual([...disabledModulesFor({ disabled_modules: 'routines' })], []);
  });
});

describe('kiro adapter', () => {
  it('passes every disabled module on to the workspace MCP server', () => {
    const adapter = new KiroAdapter({
      workspaceId: 'ws-1', channelName: 'general', token: 'tok', agentName: 'kiro-test', endpoint: 'https://example.test',
      disabledModules: new Set(['routines', 'knowledge-write', 'files', 'tunnel']),
    });
    const { args } = adapter._workspaceMcpServer('general');
    for (const m of ['routines', 'knowledge-write', 'files', 'tunnel']) assert.ok(args.includes(`--disable-${m}`), m);
    assert.ok(!args.includes('--disable-knowledge') && !args.includes('--disable-notifications'));
  });
});
