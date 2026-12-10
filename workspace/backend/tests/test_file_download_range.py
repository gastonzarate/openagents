# -*- coding: utf-8 -*-
"""
HTTP Range support on GET /v1/files/{file_id}.

Safari / iOS only play a <video> whose source answers Range requests with
206 Partial Content, so the download route serves single byte ranges.
"""

import base64

DATA = b"0123456789"


def _create_workspace(client):
    resp = client.post("/v1/workspaces", json={
        "name": "Range Test Workspace",
        "agent_name": "agent-range",
        "creator_email": "test@example.com",
    })
    assert resp.status_code == 200
    data = resp.json()["data"]
    return {"id": data["workspaceId"], "token": data["token"]}


def _upload(client, workspace, filename="clip.mp4", content_type="video/mp4", data=DATA):
    resp = client.post("/v1/files/base64", json={
        "filename": filename,
        "content_base64": base64.b64encode(data).decode(),
        "content_type": content_type,
        "network": workspace["id"],
        "source": "openagents:agent-range",
    }, headers={"X-Workspace-Token": workspace["token"]})
    assert resp.status_code == 200, resp.json()
    return resp.json()["data"]["id"]


def _download(client, workspace, file_id, range_header=None):
    headers = {"X-Workspace-Token": workspace["token"]}
    if range_header is not None:
        headers["Range"] = range_header
    return client.get(f"/v1/files/{file_id}", headers=headers)


class TestDownloadRange:

    def test_full_download_advertises_ranges(self, client):
        workspace = _create_workspace(client)
        fid = _upload(client, workspace)
        resp = _download(client, workspace, fid)
        assert resp.status_code == 200
        assert resp.content == DATA
        assert resp.headers["accept-ranges"] == "bytes"
        assert resp.headers["content-length"] == str(len(DATA))
        assert "content-range" not in resp.headers

    def test_closed_range(self, client):
        workspace = _create_workspace(client)
        fid = _upload(client, workspace)
        resp = _download(client, workspace, fid, "bytes=0-3")
        assert resp.status_code == 206
        assert resp.content == b"0123"
        assert resp.headers["content-range"] == "bytes 0-3/10"
        assert resp.headers["content-length"] == "4"
        assert resp.headers["accept-ranges"] == "bytes"
        # The rest of the download headers survive on a partial response.
        assert resp.headers["content-type"].startswith("video/mp4")
        assert resp.headers["x-content-type-options"] == "nosniff"
        assert "clip.mp4" in resp.headers["content-disposition"]

    def test_open_ended_range(self, client):
        workspace = _create_workspace(client)
        fid = _upload(client, workspace)
        resp = _download(client, workspace, fid, "bytes=4-")
        assert resp.status_code == 206
        assert resp.content == b"456789"
        assert resp.headers["content-range"] == "bytes 4-9/10"
        assert resp.headers["content-length"] == "6"

    def test_suffix_range(self, client):
        workspace = _create_workspace(client)
        fid = _upload(client, workspace)
        resp = _download(client, workspace, fid, "bytes=-2")
        assert resp.status_code == 206
        assert resp.content == b"89"
        assert resp.headers["content-range"] == "bytes 8-9/10"
        assert resp.headers["content-length"] == "2"

    def test_end_past_size_is_clamped(self, client):
        workspace = _create_workspace(client)
        fid = _upload(client, workspace)
        resp = _download(client, workspace, fid, "bytes=8-100")
        assert resp.status_code == 206
        assert resp.content == b"89"
        assert resp.headers["content-range"] == "bytes 8-9/10"

    def test_start_past_end_is_unsatisfiable(self, client):
        workspace = _create_workspace(client)
        fid = _upload(client, workspace)
        resp = _download(client, workspace, fid, "bytes=10-")
        assert resp.status_code == 416
        assert resp.headers["content-range"] == "bytes */10"
        assert resp.content == b""

    def test_multiple_ranges_fall_back_to_full(self, client):
        workspace = _create_workspace(client)
        fid = _upload(client, workspace)
        resp = _download(client, workspace, fid, "bytes=0-1,4-5")
        assert resp.status_code == 200
        assert resp.content == DATA
        assert resp.headers["accept-ranges"] == "bytes"

    def test_malformed_range_falls_back_to_full(self, client):
        workspace = _create_workspace(client)
        fid = _upload(client, workspace)
        for header in ("bytes=5-2", "items=0-3", "bytes=abc", "bytes=-"):
            resp = _download(client, workspace, fid, header)
            assert resp.status_code == 200, header
            assert resp.content == DATA, header

    def test_range_does_not_bypass_auth(self, client):
        workspace = _create_workspace(client)
        fid = _upload(client, workspace)
        resp = client.get(f"/v1/files/{fid}", headers={"Range": "bytes=0-3"})
        assert resp.status_code != 206
        assert resp.content != b"0123"
