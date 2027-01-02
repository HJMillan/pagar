from datetime import date, datetime
from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Numeric,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.category import Category


class Card(Base):
    __tablename__ = "cards"
    __table_args__ = (
        CheckConstraint("closing_day BETWEEN 1 AND 31", name="ck_cards_closing_day"),
        CheckConstraint("due_day BETWEEN 1 AND 31", name="ck_cards_due_day"),
        Index(
            "uq_cards_user_name_active",
            "user_id",
            func.lower(text("name")),
            unique=True,
            postgresql_where=text("deleted_at IS NULL"),
        ),
    )

    id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    closing_day: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    due_day: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    color_token: Mapped[str] = mapped_column(
        String(50), nullable=False, default="card-neutral", server_default="card-neutral"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class CardStatement(Base):
    __tablename__ = "card_statements"
    __table_args__ = (
        CheckConstraint(
            "statement_month BETWEEN 1 AND 12", name="ck_card_statements_month"
        ),
        CheckConstraint(
            "status IN ('open', 'closed', 'paid')", name="ck_card_statements_status"
        ),
        CheckConstraint(
            "official_exchange_rate IS NULL OR official_exchange_rate > 0",
            name="ck_card_statements_rate_positive",
        ),
        UniqueConstraint(
            "card_id",
            "statement_year",
            "statement_month",
            name="uq_card_statements_card_period",
        ),
        Index("ix_card_statements_user_due_date", "user_id", "due_date"),
    )

    id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    card_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("cards.id", ondelete="RESTRICT"), nullable=False
    )
    statement_year: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    statement_month: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    closing_date: Mapped[date] = mapped_column(Date, nullable=False)
    due_date: Mapped[date] = mapped_column(Date, nullable=False)
    official_exchange_rate: Mapped[Decimal | None] = mapped_column(
        Numeric(14, 4), nullable=True
    )
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="open", server_default="open"
    )
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    card: Mapped[Card] = relationship("Card", lazy="joined")


class InstallmentPlan(Base):
    __tablename__ = "installment_plans"
    __table_args__ = (
        CheckConstraint("currency IN ('ARS', 'USD')", name="ck_installment_plans_currency"),
        CheckConstraint(
            "input_mode IN ('total', 'per_installment')",
            name="ck_installment_plans_input_mode",
        ),
        CheckConstraint("total_amount > 0", name="ck_installment_plans_total_positive"),
        CheckConstraint(
            "installment_amount > 0", name="ck_installment_plans_installment_positive"
        ),
        CheckConstraint(
            "total_installments >= 2", name="ck_installment_plans_total_installments"
        ),
        CheckConstraint(
            "starting_installment >= 1 AND starting_installment <= total_installments",
            name="ck_installment_plans_starting_installment",
        ),
        CheckConstraint(
            "first_statement_month BETWEEN 1 AND 12",
            name="ck_installment_plans_first_month",
        ),
        CheckConstraint(
            "expense_origin IS NULL OR expense_origin IN "
            "('local_usd', 'foreign_goods_travel', 'foreign_digital_service', 'foreign_game', "
            "'exempt')",
            name="ck_installment_plans_origin",
        ),
        CheckConstraint(
            "usd_settlement IS NULL OR usd_settlement IN ('own_usd', 'ars_card')",
            name="ck_installment_plans_usd_settlement",
        ),
        CheckConstraint(
            "status IN ('active', 'completed', 'cancelled')",
            name="ck_installment_plans_status",
        ),
        Index("ix_installment_plans_user_id", "user_id"),
    )

    id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    card_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("cards.id", ondelete="RESTRICT"), nullable=False
    )
    category_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("categories.id", ondelete="RESTRICT"), nullable=True
    )
    concept: Mapped[str] = mapped_column(String(160), nullable=False)
    purchase_date: Mapped[date] = mapped_column(Date, nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    input_mode: Mapped[str] = mapped_column(
        String(20), nullable=False, default="total", server_default="total"
    )
    total_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    installment_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    total_installments: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    starting_installment: Mapped[int] = mapped_column(
        SmallInteger, nullable=False, default=1, server_default="1"
    )
    first_statement_year: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    first_statement_month: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    expense_origin: Mapped[str | None] = mapped_column(String(30), nullable=True)
    usd_settlement: Mapped[str | None] = mapped_column(String(20), nullable=True)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="active", server_default="active"
    )
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    card: Mapped[Card] = relationship("Card", lazy="joined")
    category: Mapped[Category | None] = relationship("Category", lazy="joined")
