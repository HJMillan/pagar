from datetime import date, datetime
from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    Index,
    Numeric,
    String,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class ExchangeRate(Base):
    __tablename__ = "exchange_rates"
    __table_args__ = (
        CheckConstraint("quote_kind IN ('billete', 'divisa')", name="ck_exchange_rates_quote_kind"),
        CheckConstraint("buy > 0", name="ck_exchange_rates_buy_positive"),
        CheckConstraint("sell > 0", name="ck_exchange_rates_sell_positive"),
        UniqueConstraint(
            "source",
            "quote_kind",
            "rate_date",
            name="uq_exchange_rates_source_kind_date",
        ),
        Index(
            "ix_exchange_rates_kind_date_desc",
            "quote_kind",
            text("rate_date DESC"),
        ),
    )

    id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid4)
    source: Mapped[str] = mapped_column(String(40), nullable=False)
    quote_kind: Mapped[str] = mapped_column(String(10), nullable=False)
    buy: Mapped[Decimal] = mapped_column(Numeric(14, 4), nullable=False)
    sell: Mapped[Decimal] = mapped_column(Numeric(14, 4), nullable=False)
    rate_date: Mapped[date] = mapped_column(Date, nullable=False)
    fetched_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
