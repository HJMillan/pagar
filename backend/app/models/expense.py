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
from app.models.category import Category
from app.models.tag import Tag


class ExpenseTag(Base):
    __tablename__ = "expense_tags"
    __table_args__ = (Index("ix_expense_tags_tag_id", "tag_id"),)

    expense_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("expenses.id", ondelete="CASCADE"),
        primary_key=True,
    )
    tag_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("tags.id", ondelete="RESTRICT"),
        primary_key=True,
    )


class ExpenseCharge(Base):
    __tablename__ = "expense_charges"
    __table_args__ = (
        CheckConstraint(
            "calculation_base IN ('BASE_AMOUNT', 'AMOUNT_WITH_TAX')",
            name="ck_expense_charges_calculation_base",
        ),
        Index("ix_expense_charges_expense_id", "expense_id"),
    )

    id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid4)
    expense_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("expenses.id", ondelete="CASCADE"), nullable=False
    )
    charge_rule_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("charge_rules.id", ondelete="SET NULL"), nullable=True
    )
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    percentage: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False)
    calculation_base: Mapped[str] = mapped_column(
        String(20), nullable=False, default="BASE_AMOUNT", server_default="BASE_AMOUNT"
    )
    amount_ars: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class Expense(Base):
    __tablename__ = "expenses"
    __table_args__ = (
        CheckConstraint("amount > 0", name="ck_expenses_amount_positive"),
        CheckConstraint("currency IN ('ARS', 'USD')", name="ck_expenses_currency"),
        CheckConstraint(
            "payment_method IN ('cash', 'debit', 'transfer_wallet', 'credit_card')",
            name="ck_expenses_payment_method",
        ),
        CheckConstraint(
            "expense_origin IS NULL OR expense_origin IN "
            "('local_usd', 'foreign_goods_travel', 'foreign_digital_service', 'foreign_game', "
            "'exempt')",
            name="ck_expenses_origin",
        ),
        CheckConstraint(
            "usd_settlement IS NULL OR usd_settlement IN ('own_usd', 'ars_card')",
            name="ck_expenses_usd_settlement",
        ),
        CheckConstraint(
            "status IN ('scheduled', 'pending_confirmation', 'confirmed', 'paid', 'cancelled')",
            name="ck_expenses_status",
        ),
        CheckConstraint(
            "entry_type IN ('expense', 'refund')",
            name="ck_expenses_entry_type",
        ),
        CheckConstraint(
            "parent_expense_id IS NULL OR parent_expense_id != id",
            name="ck_expenses_parent_not_self",
        ),
        CheckConstraint(
            "currency = 'ARS' OR (expense_origin IS NOT NULL AND usd_settlement IS NOT NULL "
            "AND exchange_rate IS NOT NULL)",
            name="ck_expenses_usd_required_fields",
        ),
        Index(
            "ix_expenses_user_date_active",
            "user_id",
            text("expense_date DESC"),
            postgresql_where=text("deleted_at IS NULL"),
        ),
        Index(
            "ix_expenses_user_category_date_active",
            "user_id",
            "category_id",
            "expense_date",
            postgresql_where=text("deleted_at IS NULL"),
        ),
        Index(
            "ix_expenses_user_statement_active",
            "user_id",
            "statement_id",
            postgresql_where=text("deleted_at IS NULL"),
        ),
        Index(
            "ix_expenses_plan_installment",
            "installment_plan_id",
            "installment_number",
        ),
        Index(
            "uq_expenses_recurring_due_date_active",
            "recurring_expense_id",
            "recurring_due_date",
            unique=True,
            postgresql_where=text("recurring_expense_id IS NOT NULL AND deleted_at IS NULL"),
        ),
        Index(
            "ix_expenses_parent_expense_id",
            "parent_expense_id",
            postgresql_where=text("parent_expense_id IS NOT NULL"),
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
    statement_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("card_statements.id", ondelete="RESTRICT"),
        nullable=True,
    )
    installment_plan_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("installment_plans.id", ondelete="RESTRICT"),
        nullable=True,
    )
    installment_number: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    recurring_expense_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("recurring_expenses.id", ondelete="SET NULL"),
        nullable=True,
    )
    recurring_due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    entry_type: Mapped[str] = mapped_column(
        String(20), nullable=False, default="expense", server_default="expense"
    )
    parent_expense_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("expenses.id", ondelete="SET NULL"),
        nullable=True,
    )

    concept: Mapped[str] = mapped_column(String(160), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    payment_method: Mapped[str] = mapped_column(String(20), nullable=False)
    expense_origin: Mapped[str | None] = mapped_column(String(30), nullable=True)
    usd_settlement: Mapped[str | None] = mapped_column(String(20), nullable=True)
    expense_date: Mapped[date] = mapped_column(Date, nullable=False)

    exchange_rate: Mapped[Decimal | None] = mapped_column(Numeric(14, 4), nullable=True)
    quote_kind: Mapped[str | None] = mapped_column(String(10), nullable=True)
    rate_side: Mapped[str | None] = mapped_column(String(10), nullable=True)
    rate_source: Mapped[str | None] = mapped_column(String(40), nullable=True)
    rate_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    is_manual_rate: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )

    base_amount_ars: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    charges_ars: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), nullable=False, default=Decimal("0.00"), server_default="0.00"
    )
    total_ars: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    status: Mapped[str] = mapped_column(
        String(25), nullable=False, default="confirmed", server_default="confirmed"
    )
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    category: Mapped[Category | None] = relationship("Category", lazy="joined")
    tags: Mapped[list[Tag]] = relationship("Tag", secondary="expense_tags", lazy="selectin")
    charges: Mapped[list[ExpenseCharge]] = relationship(
        "ExpenseCharge", cascade="all, delete-orphan", lazy="selectin"
    )
