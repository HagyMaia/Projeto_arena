from fastapi import APIRouter

from app.api.v1.endpoints import admin, arena_requests, auth, billing, bookings, manager, manager_operations, media, payments, realtime, venues

api_router = APIRouter()
api_router.include_router(auth.router)
api_router.include_router(venues.router)
api_router.include_router(bookings.router)
api_router.include_router(billing.router)
api_router.include_router(manager.router)
api_router.include_router(manager_operations.router)
api_router.include_router(admin.router)
api_router.include_router(payments.router)
api_router.include_router(arena_requests.router)
api_router.include_router(media.router)
api_router.include_router(realtime.router)
