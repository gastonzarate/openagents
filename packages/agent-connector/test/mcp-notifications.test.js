'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { McpServer, buildToolDefs } = require('../src/mcp-server');
const { WorkspaceClient } = require('../src/workspace-client');

const completeMessage = `${'Observación editorial con citas y evidencia. '.repeat(40)}\nCorrección final de detective-web:65 y detective-web:66: conservar esta instrucción completa.`;
const notification = {
  id: 'editor-feedback-65', title: 'error en detective-web:65',
  message: completeMessage, created_by: 'openagents:editor',
  channel_name: 'routines:editor', status: 'dismissed', is_read: false,
  priority: 'normal', kind: null, action_ref: null, approval_status: null,
  created_at: '2026-11-26T12:08:21Z',
};
const server = (wsClient, disabled = []) => new McpServer({
  wsClient, workspaceId: 'workspace-v2', token: 'test-workspace-token',
  agentName: 'detective-web', channelName: 'routines:detective-web',
  disabledModules: new Set(disabled),
});
const call = async (mcp, name, args = {}) => JSON.parse((await mcp._dispatch(name, args)).content[0].text);

describe('notification MCP tools', () => {
  it('advertises bounded pages and an explicit complete-message reader', () => {
    const defs = buildToolDefs(new Set());
    const list = defs.find((t) => t.name === 'workspace_get_notifications');
    assert.equal(list.inputSchema.properties.limit.maximum, 50);
    assert.equal(list.inputSchema.properties.status.default, 'active');
    assert.deepEqual(list.inputSchema.properties.status.enum, ['active', 'dismissed']);
    assert.deepEqual(defs.find((t) => t.name === 'workspace_read_notification').inputSchema.required, ['notification_id']);
  });

  it('defaults to a single active page with IDs, origin, channel and preview only', async () => {
    let calls = 0;
    const mcp = server({ async listNotifications(workspace, token, opts) {
      calls++;
      assert.equal(workspace, 'workspace-v2');
      assert.equal(token, 'test-workspace-token');
      assert.deepEqual(opts, { limit: 20, offset: 0, status: 'active' });
      return { notifications: [{ ...notification, status: 'active' }] };
    } });
    const result = await call(mcp, 'workspace_get_notifications');
    assert.equal(calls, 1);
    assert.equal(result.next_offset, null);
    const [row] = result.notifications;
    for (const key of ['id', 'created_by', 'channel_name', 'is_read', 'priority']) assert.equal(row[key], notification[key]);
    assert.equal(row.status, 'active');
    assert.equal(row.message_preview, completeMessage.slice(0, 80));
    assert.equal(row.message_truncated, true);
    assert.equal(row.message, undefined);
  });

  it('fetches dismissed history only explicitly and returns a continuation without fetching it', async () => {
    const requested = [];
    const mcp = server({ async listNotifications(_workspace, _token, opts) {
      requested.push(opts);
      return { notifications: opts.offset === 0 ? [notification] : [] };
    } });
    const first = await call(mcp, 'workspace_get_notifications', { status: 'dismissed', limit: 1 });
    assert.equal(first.notifications[0].status, 'dismissed');
    assert.equal(first.next_offset, 1);
    assert.equal(requested.length, 1);
    const last = await call(mcp, 'workspace_get_notifications', { status: 'dismissed', limit: 1, offset: first.next_offset });
    assert.deepEqual(last.notifications, []);
    assert.equal(last.next_offset, null);
    assert.deepEqual(requested, [{ status: 'dismissed', limit: 1, offset: 0 }, { status: 'dismissed', limit: 1, offset: 1 }]);
  });

  it('bounds even an overlong API response to 50 short summaries', async () => {
    const mcp = server({ async listNotifications() { return { notifications: Array(75).fill(notification) }; } });
    const result = await call(mcp, 'workspace_get_notifications', { limit: 50 });
    assert.equal(result.notifications.length, 50);
    assert.equal(result.next_offset, 50);
    assert.ok(result.notifications.every((n) => n.message_preview.length === 80 && !('message' in n)));
  });

  it('handles missing message bodies without losing the notification ID', async () => {
    const mcp = server({ async listNotifications() { return { notifications: [{ ...notification, message: null }] }; } });
    const result = await call(mcp, 'workspace_get_notifications');
    assert.equal(result.notifications[0].id, notification.id);
    assert.equal(result.notifications[0].message_truncated, false);
  });

  it('rejects invalid limits, offsets and implicit all-history requests before HTTP', async () => {
    const mcp = server({});
    for (const limit of [0, -1, 51, 1.5, null, '20']) await assert.rejects(call(mcp, 'workspace_get_notifications', { limit }), /limit must/);
    for (const offset of [-1, 0.5, null, '0', Number.MAX_SAFE_INTEGER + 1]) await assert.rejects(call(mcp, 'workspace_get_notifications', { offset }), /offset must/);
    for (const status of ['', null, 'all', 'pending']) await assert.rejects(call(mcp, 'workspace_get_notifications', { status }), /status must/);
  });

  it('reads the full dismissed message by ID with the existing token and no mutation', async () => {
    const mcp = server({ async getNotification(token, id) {
      assert.equal(token, 'test-workspace-token');
      assert.equal(id, notification.id);
      return notification;
    } });
    const result = await call(mcp, 'workspace_read_notification', { notification_id: notification.id });
    assert.equal(result.message, completeMessage);
    assert.equal(result.status, 'dismissed');
    assert.equal(result.is_read, false);
    assert.equal(result.created_by, 'openagents:editor');
  });

  it('keeps null approval status unknown without resolving or changing a decision', async () => {
    const approval = { ...notification, kind: 'approval', action_ref: 'approval-1', approval_status: null };
    const mcp = server({ async getNotification() { return approval; } });
    const result = await call(mcp, 'workspace_read_notification', { notification_id: notification.id });
    assert.equal(result.approval_status, null);
    assert.equal(result.action_ref, 'approval-1');
    assert.match(result.approval_status_note, /unknown\/not included/);
    assert.match(result.approval_status_note, /workspace_check_approval/);
  });

  it('rejects absent or blank IDs before HTTP', async () => {
    for (const notification_id of [undefined, '', '  ', null, 65]) {
      await assert.rejects(call(server({}), 'workspace_read_notification', { notification_id }), /notification_id is required/);
    }
  });

  it('hides and blocks all notification tools when the module is disabled', async () => {
    const mcp = server({}, ['notifications']);
    for (const name of ['workspace_send_notification', 'workspace_get_notifications', 'workspace_read_notification']) {
      assert.ok(!mcp.tools.some((t) => t.name === name));
      await assert.rejects(mcp._dispatch(name, { notification_id: notification.id }), /disabled for this agent/);
    }
  });
});

describe('notification HTTP requests', () => {
  it('uses the same agent identity and token for pages and full reads, preserving authorization errors', async (t) => {
    const requests = [];
    const api = http.createServer((req, res) => {
      requests.push({ method: req.method, url: req.url, token: req.headers['x-workspace-token'], agent: req.headers['x-agent-name'] });
      res.setHeader('Content-Type', 'application/json');
      if (req.url.endsWith('/forbidden')) {
        res.statusCode = 403;
        res.end(JSON.stringify({ code: 403, message: 'Not authorized' }));
      } else if (req.url.endsWith('/missing')) {
        res.statusCode = 404;
        res.end(JSON.stringify({ code: 404, message: 'Notification not found' }));
      } else {
        res.end(JSON.stringify({ data: req.url.includes('?') ? { notifications: [notification] } : notification }));
      }
    });
    await new Promise((resolve) => api.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise((resolve) => api.close(resolve)));
    const client = new WorkspaceClient(`http://127.0.0.1:${api.address().port}`, { agentName: 'detective-web' });
    const mcp = server(client);
    await call(mcp, 'workspace_get_notifications', { status: 'dismissed', limit: 5, offset: 10 });
    const full = await call(mcp, 'workspace_read_notification', { notification_id: 'editor/id?query#fragment' });
    assert.equal(full.message, completeMessage);
    assert.equal(requests[0].url, '/v1/notifications?network=workspace-v2&limit=5&offset=10&status=dismissed');
    assert.equal(requests[1].url, '/v1/notifications/editor%2Fid%3Fquery%23fragment');
    await assert.rejects(call(mcp, 'workspace_read_notification', { notification_id: 'forbidden' }), /Not authorized/);
    await assert.rejects(call(mcp, 'workspace_read_notification', { notification_id: 'missing' }), /Notification not found/);
    assert.equal(requests.length, 4, 'no retry with a different identity, token or fallback endpoint');
    for (const req of requests) {
      assert.equal(req.method, 'GET');
      assert.equal(req.token, 'test-workspace-token');
      assert.equal(req.agent, 'detective-web');
    }
  });
});
