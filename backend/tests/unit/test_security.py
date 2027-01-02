from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import uuid4

import jwt
import pytest
from starlette.requests import Request

from app.core.clock import reset_clock_provider, set_clock_provider
from app.core.config import Settings
from app.core.deps import extract_client_ip
from app.core.provinces import PROVINCES, get_province
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    extract_subject_from_token,
    generate_csrf_token,
    hash_password,
    hash_token,
    verify_csrf_token,
    verify_password,
)
from app.core.seed_data import STARTER_CATEGORIES, build_initial_charge_rules


def test_argon2_hash_and_verify() -> None:
    password_hash = hash_password("SecurePass123!")
    assert password_hash.startswith("$argon2")
    assert verify_password("SecurePass123!", password_hash) is True
    assert verify_password("WrongPass!", password_hash) is False
    assert verify_password("WrongPass!", "corrupted-hash-value") is False


def test_jwt_access_and_refresh_tokens_roundtrip() -> None:
    fixed_now = datetime.now(UTC).replace(microsecond=0)
    set_clock_provider(lambda: fixed_now)
    try:
        settings = Settings(jwt_secret="unit-test-secret-value-at-least-32-chars")
        user_id = uuid4()

        access = create_access_token(user_id, "admin", settings)
        refresh, meta = create_refresh_token(user_id, settings)

        decoded_access = decode_token(access, settings)
        decoded_refresh = decode_token(refresh, settings)

        assert decoded_access["sub"] == str(user_id)
        assert decoded_access["type"] == "access"
        assert decoded_access["role"] == "admin"
        assert decoded_refresh["sub"] == str(user_id)
        assert decoded_refresh["type"] == "refresh"
        assert meta["expires_at"] == fixed_now + timedelta(days=settings.refresh_token_expire_days)
    finally:
        reset_clock_provider()


def test_expired_jwt_is_rejected() -> None:
    past = datetime.now(UTC) - timedelta(hours=2)
    set_clock_provider(lambda: past)
    try:
        settings = Settings(
            jwt_secret="unit-test-secret-value-at-least-32-chars",
            access_token_expire_minutes=15,
        )
        token = create_access_token(uuid4(), "user", settings)
    finally:
        reset_clock_provider()

    with pytest.raises(jwt.ExpiredSignatureError):
        decode_token(token, settings)


def test_token_hash_and_csrf_verification() -> None:
    raw = "sample-refresh-token"
    assert hash_token(raw) == hash_token(raw)
    assert hash_token(raw) != raw

    secret = "unit-test-csrf-secret-value-32-bytes"
    csrf = generate_csrf_token(secret)
    assert "." in csrf
    assert verify_csrf_token(csrf, csrf, secret) is True
    assert verify_csrf_token(csrf, "different", secret) is False
    assert verify_csrf_token(csrf, csrf, "wrong-secret-value-at-least-32-bytes") is False
    # Forged matching unsigned token must be rejected
    assert verify_csrf_token("forged-token", "forged-token", secret) is False
    assert verify_csrf_token("forged.bad-sig", "forged.bad-sig", secret) is False
    assert verify_csrf_token(None, csrf, secret) is False
    assert verify_csrf_token(csrf, None, secret) is False

    # User-bound CSRF tokens must only verify for the matching user_id
    user_a = uuid4()
    user_b = uuid4()
    bound_csrf = generate_csrf_token(secret, user_id=user_a)
    assert verify_csrf_token(bound_csrf, bound_csrf, secret, user_id=user_a) is True
    assert verify_csrf_token(bound_csrf, bound_csrf, secret, user_id=user_b) is False
    assert verify_csrf_token(bound_csrf, bound_csrf, secret, user_id=None) is False


def test_extract_subject_from_token_respects_expiry_and_secret() -> None:
    user_id = uuid4()
    settings = Settings(
        jwt_secret="unit-test-secret-value-at-least-32-chars",
        access_token_expire_minutes=15,
    )
    other_settings = Settings(jwt_secret="other-test-secret-value-at-least-32-chars")

    valid_token = create_access_token(user_id, "user", settings)
    assert extract_subject_from_token(valid_token, settings) == str(user_id)
    assert extract_subject_from_token(valid_token, other_settings) is None
    assert extract_subject_from_token(None, settings) is None

    past = datetime.now(UTC) - timedelta(hours=2)
    set_clock_provider(lambda: past)
    try:
        expired_token = create_access_token(user_id, "user", settings)
    finally:
        reset_clock_provider()

    assert extract_subject_from_token(expired_token, settings, allow_expired=False) is None
    assert extract_subject_from_token(expired_token, settings, allow_expired=True) == str(user_id)


def test_extract_client_ip_uses_trusted_rightmost_proxy_hop() -> None:
    def make_request(xff: str | None, client_host: str = "10.0.0.1") -> Request:
        headers = []
        if xff is not None:
            headers.append((b"x-forwarded-for", xff.encode("latin-1")))
        return Request(
            {
                "type": "http",
                "method": "POST",
                "path": "/api/v1/auth/login",
                "headers": headers,
                "client": (client_host, 12345),
            }
        )

    # Attacker prepends fake IP on leftmost position; trusted 1-hop proxy appends real IP rightmost
    req_spoofed = make_request("1.2.3.4, 203.0.113.55")
    assert extract_client_ip(req_spoofed, trusted_proxy_hops=1) == "203.0.113.55"
    assert extract_client_ip(req_spoofed, trusted_proxy_hops=2) == "1.2.3.4"
    assert extract_client_ip(req_spoofed, trusted_proxy_hops=0) == "10.0.0.1"
    assert extract_client_ip(make_request(None, "192.0.2.9"), trusted_proxy_hops=1) == "192.0.2.9"


def test_provinces_registry_has_24_jurisdictions_with_decimal_rates() -> None:
    assert len(PROVINCES) == 24
    codes = {province.code for province in PROVINCES}
    assert len(codes) == 24

    for province in PROVINCES:
        assert isinstance(province.default_iibb_percentage, Decimal)
        assert not isinstance(province.default_iibb_percentage, float)

    assert get_province("AR-C").default_iibb_percentage == Decimal("2.00")  # type: ignore[union-attr]
    assert get_province("AR-S").default_iibb_percentage == Decimal("3.00")  # type: ignore[union-attr]
    assert get_province("AR-H").default_iibb_percentage == Decimal("5.50")  # type: ignore[union-attr]
    assert get_province("AR-R").default_iibb_percentage == Decimal("5.00")  # type: ignore[union-attr]
    # Checked against the provincial rules in force in January 2027 (RN-04)
    assert get_province("AR-X").default_iibb_percentage == Decimal("3.00")  # type: ignore[union-attr]
    assert get_province("AR-Q").default_iibb_percentage == Decimal("4.00")  # type: ignore[union-attr]
    assert get_province("AR-J").default_iibb_percentage == Decimal("3.00")  # type: ignore[union-attr]
    assert get_province("AR-M").default_iibb_percentage == Decimal("0.00")  # type: ignore[union-attr]


def test_initial_seed_builds_10_categories_and_3_legal_charge_rules() -> None:
    assert len(STARTER_CATEGORIES) == 10
    user_id = uuid4()
    rules = build_initial_charge_rules(user_id, "AR-S")

    assert len(rules) == 3
    by_code = {rule.code: rule for rule in rules}
    assert by_code["RG_5617"].percentage == Decimal("30.00")
    assert by_code["IVA_DIGITAL"].percentage == Decimal("21.00")
    assert by_code["IIBB_DIGITAL"].percentage == Decimal("3.00")
    for rule in rules:
        assert rule.user_id == user_id
        assert rule.calculation_base == "BASE_AMOUNT"
        assert rule.applies_to_currency == "USD"
