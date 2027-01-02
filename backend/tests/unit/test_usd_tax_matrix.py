from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal
from uuid import UUID, uuid4

import pytest

from app.core.seed_data import build_initial_charge_rules
from app.services.tax_calculator import calculate_expense_taxes, merge_saved_charges


@dataclass
class FakeChargeRule:
    code: str
    name: str
    percentage: Decimal
    calculation_base: str = "BASE_AMOUNT"
    applies_to_currency: str = "USD"
    applies_to_origins: list[str] = field(default_factory=list)
    applies_to_settlements: list[str] = field(default_factory=list)
    valid_from: date | None = None
    valid_to: date | None = None
    sort_order: int = 10
    active: bool = True
    id: UUID = field(default_factory=uuid4)


def _starter_rules(iibb_pct: Decimal = Decimal("2.00")) -> list[FakeChargeRule]:
    return [
        FakeChargeRule(
            code="RG_5617",
            name="Percepción Ganancias (RG 5617)",
            percentage=Decimal("30.00"),
            applies_to_origins=["foreign_goods_travel", "foreign_digital_service"],
            applies_to_settlements=["ars_card"],
            sort_order=10,
        ),
        FakeChargeRule(
            code="IVA_DIGITAL",
            name="IVA Servicios Digitales",
            percentage=Decimal("21.00"),
            applies_to_origins=["foreign_digital_service"],
            applies_to_settlements=["ars_card", "own_usd"],
            sort_order=20,
        ),
        FakeChargeRule(
            code="IIBB_DIGITAL",
            name="IIBB Servicios Digitales (AR-C)",
            percentage=iibb_pct,
            applies_to_origins=["foreign_digital_service"],
            applies_to_settlements=["ars_card", "own_usd"],
            sort_order=30,
        ),
    ]


@pytest.mark.parametrize(
    (
        "origin",
        "settlement",
        "expected_capital_currency",
        "expected_capital_amount",
        "expected_charges_ars",
        "expected_total_ars",
        "expected_codes",
    ),
    [
        (
            "local_usd",
            "own_usd",
            "USD",
            Decimal("100.00"),
            Decimal("0.00"),
            Decimal("100000.00"),
            [],
        ),
        (
            "local_usd",
            "ars_card",
            "ARS",
            Decimal("100000.00"),
            Decimal("0.00"),
            Decimal("100000.00"),
            [],
        ),
        (
            "foreign_goods_travel",
            "ars_card",
            "ARS",
            Decimal("100000.00"),
            Decimal("30000.00"),
            Decimal("130000.00"),
            ["RG_5617"],
        ),
        (
            "foreign_goods_travel",
            "own_usd",
            "USD",
            Decimal("100.00"),
            Decimal("0.00"),
            Decimal("100000.00"),
            [],
        ),
        (
            "foreign_digital_service",
            "ars_card",
            "ARS",
            Decimal("100000.00"),
            Decimal("53000.00"),
            Decimal("153000.00"),
            ["RG_5617", "IVA_DIGITAL", "IIBB_DIGITAL"],
        ),
        (
            "foreign_digital_service",
            "own_usd",
            "USD",
            Decimal("100.00"),
            Decimal("23000.00"),
            Decimal("123000.00"),
            ["IVA_DIGITAL", "IIBB_DIGITAL"],
        ),
        (
            "exempt",
            "ars_card",
            "ARS",
            Decimal("100000.00"),
            Decimal("0.00"),
            Decimal("100000.00"),
            [],
        ),
        (
            "exempt",
            "own_usd",
            "USD",
            Decimal("100.00"),
            Decimal("0.00"),
            Decimal("100000.00"),
            [],
        ),
    ],
)
def test_rn03_usd_legal_matrix(
    origin: str,
    settlement: str,
    expected_capital_currency: str,
    expected_capital_amount: Decimal,
    expected_charges_ars: Decimal,
    expected_total_ars: Decimal,
    expected_codes: list[str],
) -> None:
    rules = _starter_rules(Decimal("2.00"))
    result = calculate_expense_taxes(
        amount=Decimal("100.00"),
        currency="USD",
        expense_date=date(2026, 12, 28),
        rules=rules,
        exchange_rate=Decimal("1000.0000"),
        expense_origin=origin,
        usd_settlement=settlement,
    )

    assert result.exchange_rate == Decimal("1000.0000")
    assert result.base_amount_ars == Decimal("100000.00")
    assert result.capital_currency == expected_capital_currency
    assert result.capital_amount == expected_capital_amount
    assert result.charges_ars == expected_charges_ars
    assert result.total_ars == expected_total_ars
    assert [c.code for c in result.charges] == expected_codes
    assert all(c.enabled for c in result.charges)


@pytest.mark.parametrize("settlement", ["ars_card", "own_usd"])
def test_foreign_games_never_pay_the_30_percent(settlement: str) -> None:
    # RG ARCA 5677/2025 leaves game platforms out of the RG 5617 perception
    result = calculate_expense_taxes(
        amount=Decimal("100.00"),
        currency="USD",
        expense_date=date(2026, 12, 28),
        rules=build_initial_charge_rules(uuid4(), "AR-C"),
        exchange_rate=Decimal("1000.0000"),
        expense_origin="foreign_game",
        usd_settlement=settlement,
    )
    assert [c.code for c in result.charges] == ["IVA_DIGITAL", "IIBB_DIGITAL"]
    assert result.charges_ars == Decimal("23000.00")
    assert result.total_ars == Decimal("123000.00")


def test_round_half_up_commercial_rounding() -> None:
    # 10.005 * 1.0000 -> 10.01 (not banker's rounding 10.00)
    rule = FakeChargeRule(
        code="HALF_UP_TEST",
        name="Test half up",
        percentage=Decimal("1.00"),
        applies_to_origins=["foreign_digital_service"],
        applies_to_settlements=["own_usd"],
    )
    result = calculate_expense_taxes(
        amount=Decimal("0.50"),
        currency="USD",
        expense_date=date(2026, 12, 28),
        rules=[rule],
        exchange_rate=Decimal("1.0100"),
        expense_origin="foreign_digital_service",
        usd_settlement="own_usd",
    )
    # 0.50 * 1.0100 = 0.505 -> ROUND_HALF_UP = 0.51
    assert result.base_amount_ars == Decimal("0.51")


def test_amount_with_tax_calculation_base() -> None:
    rules = [
        FakeChargeRule(
            code="BASE_TAX",
            name="Impuesto base",
            percentage=Decimal("30.00"),
            calculation_base="BASE_AMOUNT",
            sort_order=10,
        ),
        FakeChargeRule(
            code="COMPOUND_TAX",
            name="Impuesto compuesto",
            percentage=Decimal("10.00"),
            calculation_base="AMOUNT_WITH_TAX",
            sort_order=20,
        ),
    ]
    result = calculate_expense_taxes(
        amount=Decimal("100.00"),
        currency="USD",
        expense_date=date(2026, 12, 28),
        rules=rules,
        exchange_rate=Decimal("1000.0000"),
        expense_origin="foreign_digital_service",
        usd_settlement="ars_card",
    )
    # BASE_TAX: 30% of 100000 = 30000
    # COMPOUND_TAX: 10% of (100000 + 30000) = 13000
    assert result.charges[0].amount_ars == Decimal("30000.00")
    assert result.charges[1].amount_ars == Decimal("13000.00")
    assert result.charges_ars == Decimal("43000.00")
    assert result.total_ars == Decimal("143000.00")


def test_enabled_rule_ids_toggle_and_empty_set() -> None:
    rules = _starter_rules(Decimal("2.00"))
    iva_rule = next(r for r in rules if r.code == "IVA_DIGITAL")

    only_iva = calculate_expense_taxes(
        amount=Decimal("100.00"),
        currency="USD",
        expense_date=date(2026, 12, 28),
        rules=rules,
        exchange_rate=Decimal("1000.0000"),
        expense_origin="foreign_digital_service",
        usd_settlement="own_usd",
        enabled_rule_ids={iva_rule.id},
    )
    assert only_iva.charges_ars == Decimal("21000.00")
    assert only_iva.total_ars == Decimal("121000.00")
    assert [c.enabled for c in only_iva.charges] == [True, False]

    none_enabled = calculate_expense_taxes(
        amount=Decimal("100.00"),
        currency="USD",
        expense_date=date(2026, 12, 28),
        rules=rules,
        exchange_rate=Decimal("1000.0000"),
        expense_origin="foreign_digital_service",
        usd_settlement="own_usd",
        enabled_rule_ids=set(),
    )
    assert none_enabled.charges_ars == Decimal("0.00")
    assert none_enabled.total_ars == Decimal("100000.00")


def test_rule_validity_dates_and_inactive_flag() -> None:
    rules = [
        FakeChargeRule(
            code="EXPIRED",
            name="Expirada",
            percentage=Decimal("10.00"),
            valid_from=date(2025, 1, 1),
            valid_to=date(2025, 12, 31),
        ),
        FakeChargeRule(
            code="FUTURE",
            name="Futura",
            percentage=Decimal("10.00"),
            valid_from=date(2027, 1, 1),
        ),
        FakeChargeRule(
            code="INACTIVE",
            name="Inactiva",
            percentage=Decimal("10.00"),
            active=False,
        ),
        FakeChargeRule(
            code="VALID",
            name="Vigente",
            percentage=Decimal("5.00"),
            valid_from=date(2026, 1, 1),
            valid_to=date(2026, 12, 31),
        ),
    ]
    result = calculate_expense_taxes(
        amount=Decimal("100.00"),
        currency="USD",
        expense_date=date(2026, 12, 28),
        rules=rules,
        exchange_rate=Decimal("1000.0000"),
        expense_origin="foreign_digital_service",
        usd_settlement="own_usd",
    )
    assert [c.code for c in result.charges] == ["VALID"]
    assert result.charges_ars == Decimal("5000.00")


def test_ars_rules_disabled_by_default_and_applied_when_selected() -> None:
    stamp_rule = FakeChargeRule(
        code="SELLOS",
        name="Impuesto de Sellos",
        percentage=Decimal("1.20"),
        applies_to_currency="ARS",
    )
    default_ars = calculate_expense_taxes(
        amount=Decimal("10000.00"),
        currency="ARS",
        expense_date=date(2026, 12, 28),
        rules=[stamp_rule],
    )
    assert default_ars.exchange_rate is None
    assert default_ars.charges_ars == Decimal("0.00")
    assert default_ars.total_ars == Decimal("10000.00")
    assert default_ars.charges[0].enabled is False

    enabled_ars = calculate_expense_taxes(
        amount=Decimal("10000.00"),
        currency="ARS",
        expense_date=date(2026, 12, 28),
        rules=[stamp_rule],
        enabled_rule_ids={stamp_rule.id},
    )
    assert enabled_ars.charges_ars == Decimal("120.00")
    assert enabled_ars.total_ars == Decimal("10120.00")


@dataclass
class FakeSavedCharge:
    charge_rule_id: UUID | None
    name: str
    percentage: Decimal
    calculation_base: str = "BASE_AMOUNT"


def test_saved_charges_replace_current_rules() -> None:
    edited = FakeChargeRule(code="EDITED", name="Editada", percentage=Decimal("1.00"))
    other = FakeChargeRule(code="OTHER", name="Otra", percentage=Decimal("50.00"))
    saved = [
        # Its rule was deleted, and it goes over the previous taxes
        FakeSavedCharge(None, "Sobre impuestos", Decimal("10.00"), "AMOUNT_WITH_TAX"),
        FakeSavedCharge(edited.id, "Editada", Decimal("30.00")),
        FakeSavedCharge(None, "Borrada", Decimal("21.00")),
    ]

    def total(enabled: set[UUID], live: set[UUID | None]) -> Decimal:
        return calculate_expense_taxes(
            amount=Decimal("100.00"),
            currency="USD",
            expense_date=date(2026, 12, 28),
            rules=merge_saved_charges(
                rules=[edited, other], saved_charges=saved, currency="USD", live_rule_ids=live
            ),
            exchange_rate=Decimal("1000.0000"),
            expense_origin="foreign_digital_service",
            usd_settlement="ars_card",
            enabled_rule_ids=enabled,
        ).total_ars

    # 100000 * (1 + 0.30 + 0.21) * 1.10
    assert total({edited.id}, set()) == Decimal("166100.00")
    # Live rules keep their current percentage: 100000 * (1 + 0.01 + 0.21) * 1.10
    assert total({edited.id}, {edited.id}) == Decimal("134200.00")
    # Charges without a rule stay on: 100000 * (1 + 0.21) * 1.10
    assert total(set(), set()) == Decimal("133100.00")
