from datetime import datetime, timedelta
from uuid import UUID, uuid4

from sqlalchemy import case, delete, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.auth import LoginAttempt, RateLimitBucket, RefreshToken

# `login_attempts` row that adds up an account's failures from every address.
ACCOUNT_WIDE_IP = "*"
ACCOUNT_FAILURES_KEPT_FOR = timedelta(hours=24)


class AuthRepository:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def add_refresh_token(self, token: RefreshToken) -> RefreshToken:
        self._db.add(token)
        await self._db.flush()
        return token

    async def get_refresh_token_by_hash(
        self, token_hash: str, *, for_update: bool = False
    ) -> RefreshToken | None:
        stmt = select(RefreshToken).where(RefreshToken.token_hash == token_hash)
        if for_update:
            stmt = stmt.with_for_update()
        result = await self._db.execute(stmt)
        return result.scalar_one_or_none()

    async def revoke_renewed_tokens(self, token: RefreshToken, revoked_at: datetime) -> None:
        """Revoke the active token that came from renewing this one, however many times."""
        chain = (
            select(RefreshToken.id, RefreshToken.replaced_by_id)
            .where(RefreshToken.id == token.id)
            .cte("chain", recursive=True)
        )
        chain = chain.union(
            select(RefreshToken.id, RefreshToken.replaced_by_id).join(
                chain, RefreshToken.id == chain.c.replaced_by_id
            )
        )
        stmt = (
            update(RefreshToken)
            .where(
                RefreshToken.id.in_(select(chain.c.id)),
                RefreshToken.user_id == token.user_id,
                RefreshToken.revoked_at.is_(None),
            )
            .values(revoked_at=revoked_at)
            .execution_options(synchronize_session=False)
        )
        await self._db.execute(stmt)

    async def list_active_sessions(self, user_id: UUID, now: datetime) -> list[RefreshToken]:
        stmt = select(RefreshToken).where(
            RefreshToken.user_id == user_id,
            RefreshToken.revoked_at.is_(None),
            RefreshToken.expires_at > now,
        )
        return list((await self._db.execute(stmt)).scalars().all())

    async def revoke_sessions(
        self,
        user_id: UUID,
        now: datetime,
        *,
        only_id: UUID | None = None,
        keep_hash: str | None = None,
    ) -> int:
        """Close the user's open sessions: all, only one, or all but the current one."""
        stmt = update(RefreshToken).where(
            RefreshToken.user_id == user_id,
            RefreshToken.revoked_at.is_(None),
            RefreshToken.expires_at > now,
        )
        if only_id is not None:
            stmt = stmt.where(RefreshToken.id == only_id)
        if keep_hash is not None:
            stmt = stmt.where(RefreshToken.token_hash != keep_hash)
        result = await self._db.execute(
            stmt.values(revoked_at=now).execution_options(synchronize_session=False)
        )
        return int(result.rowcount or 0)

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

    async def record_failed_login_attempt(
        self,
        *,
        email: str,
        ip_address: str,
        max_attempts: int,
        lock_minutes: int,
        now: datetime,
    ) -> LoginAttempt:
        normalized_email = email.lower().strip()
        lock_delta = timedelta(minutes=lock_minutes)
        lock_expired = LoginAttempt.locked_until.is_not(None) & (
            LoginAttempt.locked_until <= now
        )
        next_count = case(
            (lock_expired, 1),
            else_=LoginAttempt.failed_count + 1,
        )
        insert_stmt = pg_insert(LoginAttempt).values(
            id=uuid4(),
            email=normalized_email,
            ip_address=ip_address,
            failed_count=1,
            locked_until=(now + lock_delta) if max_attempts <= 1 else None,
            last_attempt_at=now,
        )
        upsert_stmt = insert_stmt.on_conflict_do_update(
            index_elements=[LoginAttempt.email, LoginAttempt.ip_address],
            set_={
                "failed_count": next_count,
                "locked_until": case(
                    (next_count >= max_attempts, now + lock_delta),
                    (lock_expired, None),
                    else_=LoginAttempt.locked_until,
                ),
                "last_attempt_at": now,
            },
        ).returning(LoginAttempt)
        result = await self._db.execute(upsert_stmt)
        attempt = result.scalar_one()
        await self._db.commit()
        return attempt

    async def claim_account_attempt(
        self,
        *,
        email: str,
        max_attempts: int,
        delay_seconds: int,
        max_delay_seconds: int,
        now: datetime,
    ) -> datetime | None:
        """Count one attempt on the account, or return until when it has to wait.

        From `max_attempts` on, every attempt doubles the wait up to `max_delay_seconds`.
        """
        next_count = case(
            (LoginAttempt.last_attempt_at < now - ACCOUNT_FAILURES_KEPT_FOR, 1),
            else_=LoginAttempt.failed_count + 1,
        )
        # The cap on the exponent only avoids overflowing after thousands of attempts.
        wait_seconds = func.least(
            delay_seconds * func.power(2, func.least(next_count - max_attempts, 20)),
            max_delay_seconds,
        )
        stmt = (
            pg_insert(LoginAttempt)
            .values(
                id=uuid4(),
                email=email,
                ip_address=ACCOUNT_WIDE_IP,
                failed_count=1,
                locked_until=now + timedelta(seconds=delay_seconds) if max_attempts <= 1 else None,
                last_attempt_at=now,
            )
            .on_conflict_do_update(
                index_elements=[LoginAttempt.email, LoginAttempt.ip_address],
                set_={
                    "failed_count": next_count,
                    "locked_until": case(
                        (next_count >= max_attempts, now + wait_seconds * timedelta(seconds=1)),
                        else_=None,
                    ),
                    "last_attempt_at": now,
                },
                where=or_(LoginAttempt.locked_until.is_(None), LoginAttempt.locked_until <= now),
            )
            .returning(LoginAttempt.id)
        )
        claimed = (await self._db.execute(stmt)).scalar_one_or_none()
        await self._db.commit()
        if claimed is not None:
            return None
        attempt = await self.get_login_attempt(email, ACCOUNT_WIDE_IP)
        return attempt.locked_until if attempt is not None else None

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

    async def cleanup_expired_auth_records(
        self,
        *,
        now: datetime,
        retention_days: int = 7,
    ) -> dict[str, int]:
        cutoff = now - timedelta(days=retention_days)

        stale_ids_stmt = select(RefreshToken.id).where(
            or_(
                RefreshToken.expires_at < cutoff,
                RefreshToken.revoked_at.is_not(None) & (RefreshToken.revoked_at < cutoff),
            )
        )
        stale_ids = list((await self._db.execute(stale_ids_stmt)).scalars().all())
        deleted_tokens = 0
        if stale_ids:
            await self._db.execute(
                update(RefreshToken)
                .where(RefreshToken.replaced_by_id.in_(stale_ids))
                .values(replaced_by_id=None)
            )
            token_result = await self._db.execute(
                delete(RefreshToken).where(RefreshToken.id.in_(stale_ids))
            )
            deleted_tokens = int(token_result.rowcount or 0)

        attempts_result = await self._db.execute(
            delete(LoginAttempt).where(
                or_(LoginAttempt.locked_until.is_(None), LoginAttempt.locked_until < now),
                LoginAttempt.last_attempt_at < cutoff,
            )
        )
        buckets_result = await self._db.execute(
            delete(RateLimitBucket).where(RateLimitBucket.updated_at < cutoff)
        )
        await self._db.commit()
        return {
            "refresh_tokens": deleted_tokens,
            "login_attempts": int(attempts_result.rowcount or 0),
            "rate_limit_buckets": int(buckets_result.rowcount or 0),
        }
