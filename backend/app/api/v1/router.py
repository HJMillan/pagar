from fastapi import APIRouter

from app.api.v1.routes import auth, categories, charge_rules, health, settings

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(health.router)
api_router.include_router(auth.router)
api_router.include_router(settings.router)
api_router.include_router(categories.router)
api_router.include_router(charge_rules.router)
