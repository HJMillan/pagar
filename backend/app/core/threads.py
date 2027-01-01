import asyncio
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor

# Two at a time: each Argon2 hash takes 64 MB and the backend container has 384 MB.
_executor = ThreadPoolExecutor(max_workers=2, thread_name_prefix="blocking-work")


async def run_blocking[**P, T](
    function: Callable[P, T], *args: P.args, **kwargs: P.kwargs
) -> T:
    """Run slow synchronous work without freezing the other requests of the event loop."""
    return await asyncio.get_running_loop().run_in_executor(
        _executor, lambda: function(*args, **kwargs)
    )
