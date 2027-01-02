from fastapi import APIRouter

from app.api.v1.routes import (
    account,
    auth,
    budgets,
    card_statements,
    cards,
    categories,
    charge_rules,
    dashboard,
    due_dates,
    exchange_rates,
    expense_templates,
    expenses,
    health,
    incomes,
    installment_plans,
    internal,
    recurring_expenses,
    reminders,
    reports,
    settings,
    statistics,
    tags,
)

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(health.router)
api_router.include_router(auth.router)
api_router.include_router(account.router)
api_router.include_router(settings.router)
api_router.include_router(categories.router)
api_router.include_router(tags.router)
api_router.include_router(cards.router)
api_router.include_router(card_statements.router)
api_router.include_router(installment_plans.router)
api_router.include_router(expenses.router)
api_router.include_router(expense_templates.router)
api_router.include_router(budgets.router)
api_router.include_router(incomes.router)
api_router.include_router(recurring_expenses.router)
api_router.include_router(reminders.router)
api_router.include_router(due_dates.router)
api_router.include_router(charge_rules.router)
api_router.include_router(exchange_rates.router)
api_router.include_router(dashboard.router)
api_router.include_router(statistics.router)
api_router.include_router(reports.router)
api_router.include_router(internal.router)
