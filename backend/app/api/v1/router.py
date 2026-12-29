from fastapi import APIRouter

from app.api.v1.routes import (
    auth,
    categories,
    charge_rules,
    exchange_rates,
    expense_templates,
    expenses,
    health,
    internal,
    settings,
    tags,
)

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(health.router)
api_router.include_router(auth.router)
api_router.include_router(settings.router)
api_router.include_router(categories.router)
api_router.include_router(tags.router)
api_router.include_router(expenses.router)
api_router.include_router(expense_templates.router)
api_router.include_router(charge_rules.router)
api_router.include_router(exchange_rates.router)
api_router.include_router(internal.router)
