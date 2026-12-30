from datetime import datetime
from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Numeric,
    SmallInteger,
    Text,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.category import Category


class Budget(Base):
    __tablename__ = "budgets"
    __table_args__ = (
        CheckConstraint("period_year BETWEEN 2000 AND 2100", name="ck_budgets_period_year"),
        CheckConstraint("period_month BETWEEN 1 AND 12", name="ck_budgets_period_month"),
        CheckConstraint("limit_ars > 0", name="ck_budgets_limit_positive"),
        CheckConstraint(
            "alert_threshold_pct > 0 AND alert_threshold_pct <= 100",
            name="ck_budgets_alert_threshold",
        ),
        Index(
            "uq_budgets_user_period_general_active",
            "user_id",
            "period_year",
            "period_month",
            unique=True,
            postgresql_where=text("category_id IS NULL AND deleted_at IS NULL"),
        ),
        Index(
            "uq_budgets_user_period_category_active",
            "user_id",
            "period_year",
            "period_month",
            "category_id",
            unique=True,
            postgresql_where=text("category_id IS NOT NULL AND deleted_at IS NULL"),
        ),
        Index(
            "ix_budgets_user_period_active",
            "user_id",
            "period_year",
            "period_month",
            postgresql_where=text("deleted_at IS NULL"),
        ),
    )

    id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    category_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("categories.id", ondelete="RESTRICT"), nullable=True
    )
    period_year: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    period_month: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    limit_ars: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    alert_threshold_pct: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), nullable=False, default=Decimal("80.00"), server_default="80.00"
    )
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    category: Mapped[Category | None] = relationship(lazy="joined")
