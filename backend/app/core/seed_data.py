from dataclasses import dataclass
from decimal import Decimal
from uuid import UUID

from app.core.provinces import PROVINCES_BY_CODE
from app.models.category import Category
from app.models.charge_rule import ChargeRule


@dataclass(frozen=True)
class StarterCategory:
    name: str
    color_token: str
    icon: str


STARTER_CATEGORIES: tuple[StarterCategory, ...] = (
    StarterCategory("Alimentación", "category-1", "utensils"),
    StarterCategory("Transporte", "category-2", "car"),
    StarterCategory("Servicios", "category-3", "zap"),
    StarterCategory("Suscripciones", "category-4", "repeat"),
    StarterCategory("Salud", "category-5", "heart-pulse"),
    StarterCategory("Hogar", "category-6", "home"),
    StarterCategory("Entretenimiento", "category-7", "film"),
    StarterCategory("Indumentaria", "category-8", "shirt"),
    StarterCategory("Educación", "category-9", "graduation-cap"),
    StarterCategory("Otros", "category-10", "tag"),
)


def build_initial_categories(user_id: UUID) -> list[Category]:
    return [
        Category(
            user_id=user_id,
            name=item.name,
            color_token=item.color_token,
            icon=item.icon,
        )
        for item in STARTER_CATEGORIES
    ]


def build_initial_charge_rules(user_id: UUID, province_code: str) -> list[ChargeRule]:
    province = PROVINCES_BY_CODE[province_code]
    return [
        ChargeRule(
            user_id=user_id,
            code="RG_5617",
            name="Percepción Ganancias (RG 5617)",
            percentage=Decimal("30.00"),
            calculation_base="BASE_AMOUNT",
            applies_to_currency="USD",
            applies_to_origins=["foreign_goods_travel", "foreign_digital_service"],
            applies_to_settlements=["ars_card"],
            sort_order=10,
            active=True,
        ),
        ChargeRule(
            user_id=user_id,
            code="IVA_DIGITAL",
            name="IVA Servicios Digitales",
            percentage=Decimal("21.00"),
            calculation_base="BASE_AMOUNT",
            applies_to_currency="USD",
            applies_to_origins=["foreign_digital_service", "foreign_game"],
            applies_to_settlements=["ars_card", "own_usd"],
            sort_order=20,
            active=True,
        ),
        ChargeRule(
            user_id=user_id,
            code="IIBB_DIGITAL",
            name=f"IIBB Servicios Digitales ({province.code})",
            percentage=province.default_iibb_percentage,
            calculation_base="BASE_AMOUNT",
            applies_to_currency="USD",
            applies_to_origins=["foreign_digital_service", "foreign_game"],
            applies_to_settlements=["ars_card", "own_usd"],
            sort_order=30,
            active=True,
        ),
    ]
