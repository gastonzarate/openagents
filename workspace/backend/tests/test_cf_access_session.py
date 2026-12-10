# -*- coding: utf-8 -*-
"""Cloudflare Access sign-in: Cf-Access-Jwt-Assertion -> workspace session."""

import time
from unittest.mock import patch

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa

from app import firebase_auth

SECRET = "test-session-secret-0123456789abcdef0123456789abcdef"
TEAM = "elparte.cloudflareaccess.com"
ISS = "https://" + TEAM
AUD = "aud-tag-0123456789"
KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
OTHER_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)


class _Key:
    def __init__(self, key):
        self.key = key


class _JWKClient:
    def __init__(self, key):
        self._key = key

    def get_signing_key_from_jwt(self, _token):
        return _Key(self._key)


def _assertion(**over):
    payload = {"iss": ISS, "aud": [AUD], "email": "Gaston@Example.com", "sub": "u1",
               "iat": int(time.time()), "exp": int(time.time()) + 600}
    payload.update(over)
    payload = {k: v for k, v in payload.items() if v is not None}
    return jwt.encode(payload, KEY, algorithm="RS256")


@pytest.fixture
def access(monkeypatch):
    monkeypatch.setattr(firebase_auth.config, "WORKSPACE_SESSION_SECRET", SECRET)
    monkeypatch.setattr(firebase_auth.config, "CF_ACCESS_TEAM_DOMAIN", TEAM)
    monkeypatch.setattr(firebase_auth.config, "CF_ACCESS_AUD", AUD)
    with patch("app.firebase_auth._get_cf_access_jwk_client",
               return_value=_JWKClient(KEY.public_key())) as jwk:
        yield jwk


class TestVerify:
    def test_valid_assertion(self, access):
        claims = firebase_auth.verify_cf_access_claims(_assertion())
        assert claims == {"provider": "cf_access", "email": "gaston@example.com",
                          "display_name": None, "email_verified": True}
        access.assert_called_once_with(ISS)

    def test_disabled_without_config(self, access, monkeypatch):
        monkeypatch.setattr(firebase_auth.config, "CF_ACCESS_AUD", "")
        assert firebase_auth.verify_cf_access_claims(_assertion()) is None

    @pytest.mark.parametrize("over", [
        {"aud": ["another-app"]},
        {"iss": "https://evil.cloudflareaccess.com"},
        {"exp": int(time.time()) - 10},
        {"email": None},
    ])
    def test_rejected_claims(self, access, over):
        assert firebase_auth.verify_cf_access_claims(_assertion(**over)) is None

    def test_wrong_signature(self, access):
        access.return_value = _JWKClient(OTHER_KEY.public_key())
        assert firebase_auth.verify_cf_access_claims(_assertion()) is None

    def test_hs256_forgery_rejected(self, access):
        forged = jwt.encode({"iss": ISS, "aud": AUD, "email": "a@b.co",
                             "exp": int(time.time()) + 60}, SECRET, algorithm="HS256")
        assert firebase_auth.verify_cf_access_claims(forged) is None


class TestEndpoint:
    def test_disabled_returns_503(self, client, monkeypatch):
        monkeypatch.setattr(firebase_auth.config, "CF_ACCESS_TEAM_DOMAIN", "")
        resp = client.post("/v1/auth/cf-access-session",
                           headers={"Cf-Access-Jwt-Assertion": "x"})
        assert resp.status_code == 503

    def test_missing_header_401(self, client, access):
        assert client.post("/v1/auth/cf-access-session").status_code == 401

    def test_bad_assertion_401(self, client, access):
        resp = client.post("/v1/auth/cf-access-session",
                           headers={"Cf-Access-Jwt-Assertion": _assertion(aud=["x"])})
        assert resp.status_code == 401

    def test_success_issues_usable_bearer(self, client, access):
        resp = client.post("/v1/auth/cf-access-session",
                           headers={"Cf-Access-Jwt-Assertion": _assertion()})
        assert resp.status_code == 200
        data = resp.json()["data"]
        assert data["email"] == "gaston@example.com"
        claims = firebase_auth.verify_identity_claims(data["session_token"])
        assert claims["email"] == "gaston@example.com"
        assert claims["provider"] == "workspace_session"
