from datetime import date, datetime
from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Numeric,
    SmallInteger,
    String,
    Text,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.card import Card
from app.models.category import Category


class RecurringExpense(Base):
    __tablename__ = "recurring_expenses"
    __table_args__ = (
        CheckConstraint(
            "kind IN ('recurring', 'subscription')",
            name="ck_recurring_expenses_kind",
        ),
        CheckConstraint("amount > 0", name="ck_recurring_expenses_amount_positive"),
        CheckConstraint("currency IN ('ARS', 'USD')", name="ck_recurring_expenses_currency"),
        CheckConstraint(
            "payment_method IN ('cash', 'debit', 'transfer_wallet', 'credit_card')",
            name="ck_recurring_expenses_payment_method",
        ),
        CheckConstraint(
            "expense_origin IS NULL OR expense_origin IN "
            "('local_usd', 'foreign_goods_travel', 'foreign_digital_service', 'foreign_game', "
            "'exempt')",
            name="ck_recurring_expenses_origin",
        ),
        CheckConstraint(
            "usd_settlement IS NULL OR usd_settlement IN ('own_usd', 'ars_card')",
            name="ck_recurring_expenses_usd_settlement",
        ),
        CheckConstraint(
            "currency = 'ARS' OR (expense_origin IS NOT NULL AND usd_settlement IS NOT NULL)",
            name="ck_recurring_expenses_usd_fields",
        ),
        CheckConstraint(
            "payment_method != 'credit_card' OR card_id IS NOT NULL",
            name="ck_recurring_expenses_card_required",
        ),
        CheckConstraint(
            "frequency IN ('weekly', 'biweekly', 'monthly', 'quarterly', 'semiannual', 'annual')",
            name="ck_recurring_expenses_frequency",
        ),
        CheckConstraint(
            "day_of_month IS NULL OR day_of_month BETWEEN 1 AND 31",
            name="ck_recurring_expenses_day_of_month",
        ),
        CheckConstraint(
            "end_date IS NULL OR end_date >= start_date",
            name="ck_recurring_expenses_end_date",
        ),
        CheckConstraint(
            "remind_days_before BETWEEN 0 AND 60",
            name="ck_recurring_expenses_remind_days",
        ),
        Index(
            "ix_recurring_expenses_user_next_due_active",
            "user_id",
            "next_due_date",
            postgresql_where=text("deleted_at IS NULL"),
        ),
        Index(
            "ix_recurring_expenses_auto_due",
            "next_due_date",
            postgresql_where=text("active = true AND auto_create = true AND deleted_at IS NULL"),
        ),
    )

    id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    category_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("categories.id", ondelete="RESTRICT"), nullable=True
    )
    card_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("cards.id", ondelete="RESTRICT"), nullable=True
    )

    concept: Mapped[str] = mapped_column(String(160), nullable=False)
    kind: Mapped[str] = mapped_column(
        String(20), nullable=False, default="recurring", server_default="recurring"
    )
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    currency: Mapped[str] = mapped_column(
        String(3), nullable=False, default="ARS", server_default="ARS"
    )
    payment_method: Mapped[str] = mapped_column(String(20), nullable=False)
    expense_origin: Mapped[str | None] = mapped_column(String(30), nullable=True)
    usd_settlement: Mapped[str | None] = mapped_column(String(20), nullable=True)

    frequency: Mapped[str] = mapped_column(
        String(20), nullable=False, default="monthly", server_default="monthly"
    )
    day_of_month: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    next_due_date: Mapped[date] = mapped_column(Date, nullable=False)
    end_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    auto_create: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false")
    )
    remind_days_before: Mapped[int] = mapped_column(
        SmallInteger, nullable=False, default=3, server_default="3"
    )
    active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=text("true")
    )
    last_generated_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    category: Mapped[Category | None] = relationship("Category", lazy="joined")
    card: Mapped[Card | None] = relationship("Card", lazy="joined")
