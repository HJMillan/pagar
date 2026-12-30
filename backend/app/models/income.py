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
    String,
    Text,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class Income(Base):
    __tablename__ = "incomes"
    __table_args__ = (
        CheckConstraint(
            "source_type IN ('salary', 'freelance', 'investment', 'rental', 'gift', 'other')",
            name="ck_incomes_source_type",
        ),
        CheckConstraint("amount > 0", name="ck_incomes_amount_positive"),
        CheckConstraint("currency IN ('ARS', 'USD')", name="ck_incomes_currency"),
        CheckConstraint(
            "exchange_rate IS NULL OR exchange_rate > 0",
            name="ck_incomes_exchange_rate_positive",
        ),
        CheckConstraint(
            "quote_kind IS NULL OR quote_kind IN ('billete', 'divisa')",
            name="ck_incomes_quote_kind",
        ),
        CheckConstraint(
            "rate_side IS NULL OR rate_side IN ('buy', 'sell')",
            name="ck_incomes_rate_side",
        ),
        CheckConstraint(
            "currency = 'ARS' OR exchange_rate IS NOT NULL",
            name="ck_incomes_usd_rate_required",
        ),
        CheckConstraint("amount_ars > 0", name="ck_incomes_amount_ars_positive"),
        Index(
            "ix_incomes_user_date_active",
            "user_id",
            text("income_date DESC"),
            postgresql_where=text("deleted_at IS NULL"),
        ),
    )

    id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    concept: Mapped[str] = mapped_column(String(160), nullable=False)
    source_type: Mapped[str] = mapped_column(
        String(30), nullable=False, default="salary", server_default="salary"
    )
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    currency: Mapped[str] = mapped_column(
        String(3), nullable=False, default="ARS", server_default="ARS"
    )
    income_date: Mapped[date] = mapped_column(Date, nullable=False)
    exchange_rate: Mapped[Decimal | None] = mapped_column(Numeric(14, 4), nullable=True)
    quote_kind: Mapped[str | None] = mapped_column(String(10), nullable=True)
    rate_side: Mapped[str | None] = mapped_column(String(10), nullable=True)
    rate_source: Mapped[str | None] = mapped_column(String(40), nullable=True)
    rate_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    is_manual_rate: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false")
    )
    amount_ars: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
