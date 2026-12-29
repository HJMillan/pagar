from collections import defaultdict
from decimal import Decimal
from uuid import UUID

from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError, ErrorCode
from app.core.money import MONEY_QUANT, format_decimal_str, round_money, round_rate, today_ar
from app.models.card import InstallmentPlan
from app.models.expense import Expense, ExpenseCharge
from app.repositories.card_repository import CardRepository
from app.repositories.category_repository import CategoryRepository
from app.repositories.charge_rule_repository import ChargeRuleRepository
from app.repositories.exchange_rate_repository import ExchangeRateRepository
from app.repositories.expense_repository import ExpenseRepository
from app.repositories.installment_plan_repository import InstallmentPlanRepository
from app.repositories.tag_repository import TagRepository
from app.repositories.user_repository import UserRepository
from app.schemas.card import CardSummary
from app.schemas.expense import ExpenseCategorySummary
from app.schemas.installment_plan import (
    CommitmentCardBreakdown,
    InstallmentPlanCreateRequest,
    InstallmentPlanDetailResponse,
    InstallmentPlanResponse,
    MonthlyCommitmentResponse,
)
from app.services.card_calculator import compute_installment_schedule
from app.services.card_statement_service import CardStatementService
from app.services.expense_service import _to_expense_response
from app.services.tax_calculator import calculate_expense_taxes


def _to_plan_response(
    plan: InstallmentPlan, installments: list[Expense]
) -> InstallmentPlanResponse:
    paid_count = sum(1 for item in installments if item.status == "paid")
    cancelled_count = sum(1 for item in installments if item.status == "cancelled")
    pending_items = [
        item for item in installments if item.status not in ("paid", "cancelled")
    ]
    remaining_amount = round_money(
        sum((item.amount for item in pending_items), Decimal("0.00"))
    )
    remaining_ars = round_money(
        sum((item.total_ars for item in pending_items), Decimal("0.00"))
    )

    category_summary = None
    if plan.category is not None:
        category_summary = ExpenseCategorySummary(
            id=plan.category.id,
            name=plan.category.name,
            color_token=plan.category.color_token,
            icon=plan.category.icon,
            is_deleted=plan.category.deleted_at is not None,
        )

    return InstallmentPlanResponse(
        id=plan.id,
        card=CardSummary(
            id=plan.card.id,
            name=plan.card.name,
            closing_day=plan.card.closing_day,
            due_day=plan.card.due_day,
            color_token=plan.card.color_token,
            is_deleted=plan.card.deleted_at is not None,
        ),
        category=category_summary,
        concept=plan.concept,
        purchase_date=plan.purchase_date,
        currency=plan.currency,  # type: ignore[arg-type]
        input_mode=plan.input_mode,  # type: ignore[arg-type]
        total_amount=format_decimal_str(plan.total_amount, MONEY_QUANT),
        installment_amount=format_decimal_str(plan.installment_amount, MONEY_QUANT),
        total_installments=plan.total_installments,
        starting_installment=plan.starting_installment,
        first_statement_year=plan.first_statement_year,
        first_statement_month=plan.first_statement_month,
        expense_origin=plan.expense_origin,  # type: ignore[arg-type]
        usd_settlement=plan.usd_settlement,  # type: ignore[arg-type]
        status=plan.status,  # type: ignore[arg-type]
        paid_count=paid_count,
        pending_count=len(pending_items),
        cancelled_count=cancelled_count,
        remaining_amount=format_decimal_str(remaining_amount, MONEY_QUANT),
        remaining_ars_equivalent=format_decimal_str(remaining_ars, MONEY_QUANT),
        notes=plan.notes,
        created_at=plan.created_at,
        updated_at=plan.updated_at,
    )


class InstallmentPlanService:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db
        self._plans = InstallmentPlanRepository(db)
        self._cards = CardRepository(db)
        self._categories = CategoryRepository(db)
        self._tags = TagRepository(db)
        self._charge_rules = ChargeRuleRepository(db)
        self._exchange_rates = ExchangeRateRepository(db)
        self._users = UserRepository(db)
        self._expenses = ExpenseRepository(db)
        self._statements = CardStatementService(db)

    async def create_plan(
        self, user_id: UUID, payload: InstallmentPlanCreateRequest
    ) -> InstallmentPlanDetailResponse:
        card = await self._cards.get_by_id_for_user(payload.card_id, user_id)
        if card is None:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="Tarjeta no encontrada.",
                status_code=status.HTTP_404_NOT_FOUND,
            )

        if payload.currency == "ARS" and (
            payload.expense_origin is not None or payload.usd_settlement is not None
        ):
            raise AppError(
                code=ErrorCode.EXPENSE_INVALID_USD_FIELDS,
                message="Los planes en ARS no deben incluir origen ni liquidación USD.",
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            )
        if payload.currency == "USD" and (
            payload.expense_origin is None or payload.usd_settlement is None
        ):
            raise AppError(
                code=ErrorCode.EXPENSE_INVALID_USD_FIELDS,
                message="Los planes en USD requieren expense_origin y usd_settlement.",
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            )

        if payload.category_id is not None:
            category = await self._categories.get_by_id_for_user(payload.category_id, user_id)
            if category is None:
                raise AppError(
                    code=ErrorCode.COMMON_NOT_FOUND,
                    message="Categoría no encontrada.",
                    status_code=status.HTTP_404_NOT_FOUND,
                )

        unique_tag_ids = list(dict.fromkeys(payload.tag_ids))
        if unique_tag_ids:
            found_tags = await self._tags.get_many_by_ids_for_user(unique_tag_ids, user_id)
            if len(found_tags) != len(unique_tag_ids):
                raise AppError(
                    code=ErrorCode.COMMON_NOT_FOUND,
                    message="Una o más etiquetas no existen o no te pertenecen.",
                    status_code=status.HTTP_404_NOT_FOUND,
                )

        schedule = compute_installment_schedule(
            closing_day=card.closing_day,
            due_day=card.due_day,
            input_mode=payload.input_mode,
            total_amount=payload.total_amount,
            installment_amount=payload.installment_amount,
            total_installments=payload.total_installments,
            starting_installment=payload.starting_installment,
            first_statement_year=payload.first_statement_year,
            first_statement_month=payload.first_statement_month,
        )

        # Resolve estimated base USD rate without calling external scrapers.
        exchange_rate: Decimal | None = None
        quote_kind: str | None = None
        rate_side: str | None = None
        rate_source: str | None = None
        rate_date = None
        is_manual_rate = False

        if payload.currency == "USD":
            if payload.manual_exchange_rate is not None:
                exchange_rate = round_rate(payload.manual_exchange_rate)
                rate_source = "manual_user"
                rate_date = payload.purchase_date
                is_manual_rate = True
            else:
                user_settings = await self._users.get_settings_by_user_id(user_id)
                effective_kind = (
                    user_settings.default_quote_kind if user_settings else "billete"
                )
                effective_side = (
                    user_settings.default_rate_side if user_settings else "sell"
                )
                stored_rate = await self._exchange_rates.get_latest_on_or_before(
                    quote_kind=effective_kind,
                    target_date=payload.purchase_date,
                )
                if stored_rate is None:
                    raise AppError(
                        code=ErrorCode.RATE_NOT_AVAILABLE,
                        message=(
                            f"No hay cotización {effective_kind} disponible para "
                            f"{payload.purchase_date.isoformat()}. Cargá una cotización "
                            "manual o sincronizá la pizarra BNA."
                        ),
                        status_code=status.HTTP_404_NOT_FOUND,
                    )
                exchange_rate = round_rate(
                    stored_rate.buy if effective_side == "buy" else stored_rate.sell
                )
                quote_kind = stored_rate.quote_kind
                rate_side = effective_side
                rate_source = stored_rate.source
                rate_date = stored_rate.rate_date

        plan = InstallmentPlan(
            user_id=user_id,
            card_id=card.id,
            category_id=payload.category_id,
            concept=payload.concept.strip(),
            purchase_date=payload.purchase_date,
            currency=payload.currency,
            input_mode=payload.input_mode,
            total_amount=schedule.total_amount,
            installment_amount=schedule.base_installment_amount,
            total_installments=payload.total_installments,
            starting_installment=payload.starting_installment,
            first_statement_year=payload.first_statement_year,
            first_statement_month=payload.first_statement_month,
            expense_origin=payload.expense_origin if payload.currency == "USD" else None,
            usd_settlement=payload.usd_settlement if payload.currency == "USD" else None,
            status="active",
            notes=payload.notes.strip() if payload.notes else None,
        )
        await self._plans.create(plan)

        all_rules = await self._charge_rules.list_by_user(user_id)
        enabled_set = (
            set(payload.enabled_charge_rule_ids)
            if payload.enabled_charge_rule_ids is not None
            else None
        )
        today = today_ar()

        for entry in schedule.items:
            statement = await self._statements.get_or_create_statement(
                user_id=user_id,
                card=card,
                statement_year=entry.statement_year,
                statement_month=entry.statement_month,
                require_mutable=True,
            )
            calc = calculate_expense_taxes(
                amount=entry.amount,
                currency=payload.currency,
                expense_date=payload.purchase_date,
                rules=all_rules,
                exchange_rate=exchange_rate,
                expense_origin=payload.expense_origin,
                usd_settlement=payload.usd_settlement,
                enabled_rule_ids=enabled_set,
            )
            if payload.currency == "USD":
                item_status = "pending_confirmation"
            elif (
                entry.installment_number == payload.starting_installment
                or entry.due_date <= today
            ):
                item_status = "confirmed"
            else:
                item_status = "scheduled"

            expense = Expense(
                user_id=user_id,
                category_id=payload.category_id,
                card_id=card.id,
                statement_id=statement.id,
                installment_plan_id=plan.id,
                installment_number=entry.installment_number,
                concept=(
                    f"{plan.concept} ({entry.installment_number}/{plan.total_installments})"
                ),
                amount=entry.amount,
                currency=payload.currency,
                payment_method="credit_card",
                expense_origin=plan.expense_origin,
                usd_settlement=plan.usd_settlement,
                expense_date=entry.expense_date,
                exchange_rate=exchange_rate,
                quote_kind=quote_kind,
                rate_side=rate_side,
                rate_source=rate_source,
                rate_date=rate_date,
                is_manual_rate=is_manual_rate,
                base_amount_ars=calc.base_amount_ars,
                charges_ars=calc.charges_ars,
                total_ars=calc.total_ars,
                status=item_status,
                notes=plan.notes,
            )
            await self._expenses.create(expense)
            if unique_tag_ids:
                await self._expenses.replace_tags(expense.id, unique_tag_ids)
            charge_entities = [
                ExpenseCharge(
                    expense_id=expense.id,
                    charge_rule_id=charge.charge_rule_id,
                    name=charge.name,
                    percentage=charge.percentage,
                    calculation_base=charge.calculation_base,
                    amount_ars=charge.amount_ars,
                )
                for charge in calc.charges
                if charge.enabled
            ]
            if charge_entities:
                await self._expenses.replace_charges(expense.id, charge_entities)

        await self._db.commit()
        return await self.get_plan_detail(plan.id, user_id)

    async def list_plans(
        self,
        *,
        user_id: UUID,
        card_id: UUID | None = None,
        status_filter: str | None = None,
    ) -> list[InstallmentPlanResponse]:
        plans = await self._plans.list_for_user(
            user_id=user_id, card_id=card_id, status=status_filter
        )
        responses: list[InstallmentPlanResponse] = []
        for plan in plans:
            installments = await self._plans.list_expenses_by_plan(plan.id, user_id)
            responses.append(_to_plan_response(plan, installments))
        return responses

    async def get_plan_detail(
        self, plan_id: UUID, user_id: UUID
    ) -> InstallmentPlanDetailResponse:
        plan = await self._plans.get_by_id_for_user(plan_id, user_id)
        if plan is None:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="Plan de cuotas no encontrado.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        installments = await self._plans.list_expenses_by_plan(plan.id, user_id)
        base = _to_plan_response(plan, installments)
        return InstallmentPlanDetailResponse(
            **base.model_dump(),
            installments=[_to_expense_response(item) for item in installments],
        )

    async def cancel_plan(
        self, plan_id: UUID, user_id: UUID
    ) -> InstallmentPlanDetailResponse:
        plan = await self._plans.get_by_id_for_user(plan_id, user_id)
        if plan is None:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="Plan de cuotas no encontrado.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        if plan.status == "cancelled":
            raise AppError(
                code=ErrorCode.INSTALLMENT_ALREADY_CANCELLED,
                message="Este plan de cuotas ya fue anulado.",
                status_code=status.HTTP_409_CONFLICT,
            )

        installments = await self._plans.list_expenses_by_plan(plan.id, user_id)
        for item in installments:
            if item.status != "paid":
                item.status = "cancelled"

        plan.status = "cancelled"
        await self._db.commit()
        return await self.get_plan_detail(plan.id, user_id)

    async def get_commitments(
        self,
        *,
        user_id: UUID,
        card_id: UUID | None = None,
    ) -> list[MonthlyCommitmentResponse]:
        rows = await self._plans.list_pending_installments_with_statements(
            user_id=user_id, card_id=card_id
        )
        cards_by_id = {card.id: card for card in await self._cards.list_by_user(user_id)}

        buckets: dict[tuple[int, int], dict[UUID, dict[str, object]]] = defaultdict(dict)
        for expense, statement in rows:
            period_key = (statement.due_date.year, statement.due_date.month)
            if expense.card_id is None:
                continue
            card_bucket = buckets[period_key].setdefault(
                expense.card_id,
                {
                    "total_ars": Decimal("0.00"),
                    "total_usd": Decimal("0.00"),
                    "count": 0,
                    "card_name": (
                        cards_by_id[expense.card_id].name
                        if expense.card_id in cards_by_id
                        else "Tarjeta eliminada"
                    ),
                    "color_token": (
                        cards_by_id[expense.card_id].color_token
                        if expense.card_id in cards_by_id
                        else "card-neutral"
                    ),
                },
            )
            card_bucket["total_ars"] = card_bucket["total_ars"] + expense.total_ars  # type: ignore[operator]
            if expense.currency == "USD":
                card_bucket["total_usd"] = card_bucket["total_usd"] + expense.amount  # type: ignore[operator]
            card_bucket["count"] = int(card_bucket["count"]) + 1  # type: ignore[arg-type]

        results: list[MonthlyCommitmentResponse] = []
        for year, month in sorted(buckets.keys()):
            month_total_ars = Decimal("0.00")
            month_total_usd = Decimal("0.00")
            month_count = 0
            breakdown: list[CommitmentCardBreakdown] = []

            for c_id, data in buckets[(year, month)].items():
                c_ars = round_money(data["total_ars"])  # type: ignore[arg-type]
                c_usd = round_money(data["total_usd"])  # type: ignore[arg-type]
                c_count = int(data["count"])  # type: ignore[arg-type]
                month_total_ars += c_ars
                month_total_usd += c_usd
                month_count += c_count
                breakdown.append(
                    CommitmentCardBreakdown(
                        card_id=c_id,
                        card_name=str(data["card_name"]),
                        color_token=str(data["color_token"]),
                        total_ars=format_decimal_str(c_ars, MONEY_QUANT),
                        total_usd_capital=format_decimal_str(c_usd, MONEY_QUANT),
                        installment_count=c_count,
                    )
                )

            results.append(
                MonthlyCommitmentResponse(
                    year=year,
                    month=month,
                    total_ars=format_decimal_str(round_money(month_total_ars), MONEY_QUANT),
                    total_usd_capital=format_decimal_str(
                        round_money(month_total_usd), MONEY_QUANT
                    ),
                    installment_count=month_count,
                    by_card=sorted(breakdown, key=lambda item: item.card_name.lower()),
                )
            )

        return results
