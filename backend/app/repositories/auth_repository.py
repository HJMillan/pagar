from datetime import datetime, timedelta
from uuid import UUID, uuid4

from sqlalchemy import case, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.auth import LoginAttempt, RateLimitBucket, RefreshToken


class AuthRepository:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def add_refresh_token(self, token: RefreshToken) -> RefreshToken:
        self._db.add(token)
        await self._db.flush()
        return token

    async def get_refresh_token_by_hash(self, token_hash: str) -> RefreshToken | None:
        stmt = select(RefreshToken).where(RefreshToken.token_hash == token_hash)
        result = await self._db.execute(stmt)
        return result.scalar_one_or_none()

    async def revoke_all_active_tokens(self, user_id: UUID, revoked_at: datetime) -> None:
        stmt = (
            update(RefreshToken)
            .where(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None))
            .values(revoked_at=revoked_at)
        )
        await self._db.execute(stmt)

    async def get_login_attempt(self, email: str, ip_address: str) -> LoginAttempt | None:
        stmt = select(LoginAttempt).where(
            LoginAttempt.email == email.lower().strip(),
            LoginAttempt.ip_address == ip_address,
        )
        result = await self._db.execute(stmt)
        return result.scalar_one_or_none()

    async def add_login_attempt(self, attempt: LoginAttempt) -> LoginAttempt:
        self._db.add(attempt)
        await self._db.flush()
        return attempt

    async def reset_login_attempt(self, email: str, ip_address: str, now: datetime) -> None:
        attempt = await self.get_login_attempt(email, ip_address)
        if attempt is not None:
            attempt.failed_count = 0
            attempt.locked_until = None
            attempt.last_attempt_at = now
            await self._db.flush()

    async def consume_rate_limit(
        self,
        bucket_key: str,
        *,
        window_seconds: int,
        now: datetime,
    ) -> tuple[int, datetime]:
        window_cutoff = now - timedelta(seconds=window_seconds)
        insert_stmt = pg_insert(RateLimitBucket).values(
            id=uuid4(),
            bucket_key=bucket_key,
            hit_count=1,
            window_started_at=now,
            updated_at=now,
        )
        expired_expr = RateLimitBucket.window_started_at <= window_cutoff
        upsert_stmt = insert_stmt.on_conflict_do_update(
            index_elements=[RateLimitBucket.bucket_key],
            set_={
                "hit_count": case(
                    (expired_expr, 1),
                    else_=RateLimitBucket.hit_count + 1,
                ),
                "window_started_at": case(
                    (expired_expr, now),
                    else_=RateLimitBucket.window_started_at,
                ),
                "updated_at": now,
            },
        ).returning(RateLimitBucket.hit_count, RateLimitBucket.window_started_at)

        row = (await self._db.execute(upsert_stmt)).one()
        await self._db.commit()
        return int(row.hit_count), row.window_started_at
