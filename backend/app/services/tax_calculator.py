from collections.abc import Collection, Sequence
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal
from sys import maxsize
from typing import Protocol
from uuid import UUID

from app.core.money import ensure_storable_total, round_money, round_percentage, round_rate


class ChargeRuleLike(Protocol):
    id: UUID | None
    code: str
    name: str
    percentage: Decimal
    calculation_base: str
    applies_to_currency: str
    applies_to_origins: list[str]
    applies_to_settlements: list[str]
    valid_from: date | None
    valid_to: date | None
    sort_order: int
    active: bool


class SavedChargeLike(Protocol):
    charge_rule_id: UUID | None
    name: str
    percentage: Decimal
    calculation_base: str


@dataclass
class SavedChargeRule:
    """A charge frozen in an expense, seen as a rule so it can be applied to new amounts."""

    id: UUID | None
    code: str
    name: str
    percentage: Decimal
    calculation_base: str
    applies_to_currency: str
    sort_order: int
    applies_to_origins: list[str] = field(default_factory=list)
    applies_to_settlements: list[str] = field(default_factory=list)
    valid_from: date | None = None
    valid_to: date | None = None
    active: bool = True


@dataclass(frozen=True)
class ComputedCharge:
    charge_rule_id: UUID | None
    code: str
    name: str
    percentage: Decimal
    calculation_base: str
    amount_ars: Decimal
    enabled: bool


@dataclass(frozen=True)
class TaxCalculationResult:
    amount: Decimal
    currency: str
    exchange_rate: Decimal | None
    base_amount_ars: Decimal
    charges: list[ComputedCharge]
    charges_ars: Decimal
    total_ars: Decimal
    capital_amount: Decimal
    capital_currency: str


def rule_is_valid_on(rule: ChargeRuleLike, target_date: date) -> bool:
    if not rule.active:
        return False
    if rule.valid_from is not None and target_date < rule.valid_from:
        return False
    return not (rule.valid_to is not None and target_date > rule.valid_to)


def filter_applicable_rules(
    *,
    rules: Sequence[ChargeRuleLike],
    currency: str,
    expense_date: date,
    expense_origin: str | None = None,
    usd_settlement: str | None = None,
) -> list[ChargeRuleLike]:
    """Return active rules matching currency, validity window, and (for USD) origin/settlement."""
    sorted_rules = sorted(rules, key=lambda r: (r.sort_order, r.name.lower()))
    applicable: list[ChargeRuleLike] = []
    for rule in sorted_rules:
        if rule.applies_to_currency != currency:
            continue
        if not rule_is_valid_on(rule, expense_date):
            continue
        if currency == "USD":
            if rule.applies_to_origins and expense_origin not in rule.applies_to_origins:
                continue
            if rule.applies_to_settlements and usd_settlement not in rule.applies_to_settlements:
                continue
        applicable.append(rule)
    return applicable


def merge_saved_charges(
    *,
    rules: Sequence[ChargeRuleLike],
    saved_charges: Sequence[SavedChargeLike],
    currency: str,
    live_rule_ids: Collection[UUID | None] = (),
) -> list[ChargeRuleLike]:
    """
    Replace each rule by what the expense saved of it, except those in `live_rule_ids`.

    The snapshot does not store the position of a charge. If its rule was deleted, charges over
    the base go first and those over previous taxes go last.
    """
    rules_by_id = {rule.id: rule for rule in rules}
    saved: list[ChargeRuleLike] = []
    for charge in saved_charges:
        if charge.charge_rule_id is not None and charge.charge_rule_id in live_rule_ids:
            continue
        rule = rules_by_id.get(charge.charge_rule_id) if charge.charge_rule_id else None
        if rule is not None:
            sort_order = rule.sort_order
        else:
            sort_order = -1 if charge.calculation_base == "BASE_AMOUNT" else maxsize
        saved.append(
            SavedChargeRule(
                id=charge.charge_rule_id,
                code=rule.code if rule is not None else "",
                name=charge.name,
                percentage=charge.percentage,
                calculation_base=charge.calculation_base,
                applies_to_currency=currency,
                sort_order=sort_order,
            )
        )
    saved_ids = {rule.id for rule in saved}
    return [rule for rule in rules if rule.id not in saved_ids] + saved


def calculate_expense_taxes(
    *,
    amount: Decimal,
    currency: str,
    expense_date: date,
    rules: Sequence[ChargeRuleLike],
    exchange_rate: Decimal | None = None,
    expense_origin: str | None = None,
    usd_settlement: str | None = None,
    enabled_rule_ids: set[UUID] | None = None,
) -> TaxCalculationResult:
    """
    Pure tax calculation engine implementing RN-01 and RN-03.

    Invariant: exchange_rate is ALWAYS the base rate without taxes (never includes RG 5617 30%).
    All rounding uses ROUND_HALF_UP via Decimal helpers.
    """
    rounded_amount = round_money(amount)

    if currency == "ARS":
        rounded_rate: Decimal | None = None
        base_amount_ars = rounded_amount
    elif currency == "USD":
        if exchange_rate is None or exchange_rate <= Decimal("0"):
            raise ValueError("USD calculations require a positive base exchange_rate.")
        rounded_rate = round_rate(exchange_rate)
        base_amount_ars = round_money(rounded_amount * rounded_rate)
    else:
        raise ValueError(f"Unsupported currency: {currency}")

    candidate_rules = filter_applicable_rules(
        rules=rules,
        currency=currency,
        expense_date=expense_date,
        expense_origin=expense_origin,
        usd_settlement=usd_settlement,
    )

    if enabled_rule_ids is not None:
        effective_enabled_ids = enabled_rule_ids
    elif currency == "USD":
        effective_enabled_ids = {rule.id for rule in candidate_rules if rule.id is not None}
    else:
        effective_enabled_ids = set()

    computed_charges: list[ComputedCharge] = []
    running_charges = Decimal("0.00")

    for rule in candidate_rules:
        pct = round_percentage(rule.percentage)
        # Only saved charges whose rule was deleted lack an id, and they cannot be switched off.
        is_enabled = rule.id is None or rule.id in effective_enabled_ids
        if is_enabled:
            base_for_tax = (
                base_amount_ars
                if rule.calculation_base == "BASE_AMOUNT"
                else base_amount_ars + running_charges
            )
            charge_amount = round_money(base_for_tax * (pct / Decimal("100")))
            running_charges += charge_amount
        else:
            charge_amount = Decimal("0.00")

        computed_charges.append(
            ComputedCharge(
                charge_rule_id=rule.id,
                code=rule.code,
                name=rule.name,
                percentage=pct,
                calculation_base=rule.calculation_base,
                amount_ars=charge_amount,
                enabled=is_enabled,
            )
        )

    charges_ars = round_money(running_charges)
    total_ars = ensure_storable_total(round_money(base_amount_ars + charges_ars))

    capital_currency = "USD" if currency == "USD" and usd_settlement == "own_usd" else "ARS"
    capital_amount = rounded_amount if capital_currency == "USD" else base_amount_ars

    return TaxCalculationResult(
        amount=rounded_amount,
        currency=currency,
        exchange_rate=rounded_rate,
        base_amount_ars=base_amount_ars,
        charges=computed_charges,
        charges_ars=charges_ars,
        total_ars=total_ars,
        capital_amount=capital_amount,
        capital_currency=capital_currency,
    )
