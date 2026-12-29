from dataclasses import dataclass
from decimal import Decimal


@dataclass(frozen=True)
class ProvinceReference:
    code: str
    name: str
    default_iibb_percentage: Decimal


PROVINCES: tuple[ProvinceReference, ...] = (
    ProvinceReference("AR-C", "Ciudad Autónoma de Buenos Aires (CABA)", Decimal("2.00")),
    ProvinceReference("AR-B", "Buenos Aires (PBA)", Decimal("2.00")),
    ProvinceReference("AR-X", "Córdoba", Decimal("2.00")),
    ProvinceReference("AR-S", "Santa Fe", Decimal("3.00")),
    ProvinceReference("AR-M", "Mendoza", Decimal("2.00")),
    ProvinceReference("AR-A", "Salta", Decimal("3.60")),
    ProvinceReference("AR-Q", "Neuquén", Decimal("3.00")),
    ProvinceReference("AR-R", "Río Negro", Decimal("5.00")),
    ProvinceReference("AR-L", "La Pampa", Decimal("1.00")),
    ProvinceReference("AR-H", "Chaco", Decimal("5.50")),
    ProvinceReference("AR-V", "Tierra del Fuego", Decimal("3.00")),
    ProvinceReference("AR-K", "Catamarca", Decimal("0.00")),
    ProvinceReference("AR-U", "Chubut", Decimal("0.00")),
    ProvinceReference("AR-W", "Corrientes", Decimal("0.00")),
    ProvinceReference("AR-E", "Entre Ríos", Decimal("0.00")),
    ProvinceReference("AR-P", "Formosa", Decimal("0.00")),
    ProvinceReference("AR-Y", "Jujuy", Decimal("0.00")),
    ProvinceReference("AR-F", "La Rioja", Decimal("0.00")),
    ProvinceReference("AR-N", "Misiones", Decimal("0.00")),
    ProvinceReference("AR-J", "San Juan", Decimal("0.00")),
    ProvinceReference("AR-D", "San Luis", Decimal("0.00")),
    ProvinceReference("AR-Z", "Santa Cruz", Decimal("0.00")),
    ProvinceReference("AR-G", "Santiago del Estero", Decimal("0.00")),
    ProvinceReference("AR-T", "Tucumán", Decimal("0.00")),
)

PROVINCES_BY_CODE: dict[str, ProvinceReference] = {p.code: p for p in PROVINCES}


def get_province(code: str) -> ProvinceReference | None:
    return PROVINCES_BY_CODE.get(code)
