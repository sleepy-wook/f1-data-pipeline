"""OpenF1 HTTP client: free-tier rate limit, retries, and empty results."""

from __future__ import annotations

import json
import time
from collections import deque
from collections.abc import Callable

import httpx

BASE_URL = "https://api.openf1.org/v1"
# Free tier: 3 requests per second and 30 per minute (openf1.org, checked 2026-12-07).
FREE_TIER_LIMITS = ((3, 1.0), (30, 60.0))
RETRY_STATUS = {429, 500, 502, 503, 504}


class RateLimiter:
    """Blocks until one more call fits every (max_calls, window_seconds) limit."""

    def __init__(
        self,
        limits: tuple[tuple[int, float], ...] = FREE_TIER_LIMITS,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self.limits = limits
        self.clock = clock
        self.sleep = sleep
        self.calls: deque[float] = deque()
        self.longest_window = max(window for _, window in limits)

    def acquire(self) -> None:
        while True:
            now = self.clock()
            while self.calls and now - self.calls[0] >= self.longest_window:
                self.calls.popleft()
            wait = 0.0
            for max_calls, window in self.limits:
                recent = [t for t in self.calls if now - t < window]
                if len(recent) >= max_calls:
                    wait = max(wait, recent[-max_calls] + window - now)
            if wait <= 0:
                self.calls.append(now)
                return
            self.sleep(wait)


class OpenF1Error(RuntimeError):
    pass


class OpenF1Client:
    def __init__(
        self,
        http: httpx.Client | None = None,
        limiter: RateLimiter | None = None,
        sleep: Callable[[float], None] = time.sleep,
        max_retries: int = 5,
        backoff_seconds: float = 2.0,
    ) -> None:
        self.http = http or httpx.Client(base_url=BASE_URL, timeout=60.0)
        self.limiter = limiter or RateLimiter()
        self.sleep = sleep
        self.max_retries = max_retries
        self.backoff_seconds = backoff_seconds
        self.requests_sent = 0

    def get_raw(self, endpoint: str, **params: object) -> bytes:
        """Response body exactly as served; b"[]" when OpenF1 says there are no results.

        429, 5xx and network errors are retried with doubling waits; any other
        status fails at once.
        """
        for attempt in range(self.max_retries + 1):
            self.limiter.acquire()
            self.requests_sent += 1
            try:
                response = self.http.get(f"/{endpoint}", params=params)
            except httpx.TransportError as error:
                problem = repr(error)
            else:
                if response.status_code == 200:
                    return response.content
                # OpenF1 answers an empty query with 404 {"detail": "No results found."}.
                if response.status_code == 404 and _says_no_results(response):
                    return b"[]"
                if response.status_code not in RETRY_STATUS:
                    raise OpenF1Error(
                        f"{endpoint} {params}: HTTP {response.status_code} {response.text[:200]}"
                    )
                problem = f"HTTP {response.status_code}"
            if attempt < self.max_retries:
                self.sleep(self.backoff_seconds * 2**attempt)
        raise OpenF1Error(
            f"{endpoint} {params}: gave up after {self.max_retries + 1} attempts ({problem})"
        )

    def get_json(self, endpoint: str, **params: object) -> list[dict]:
        return json.loads(self.get_raw(endpoint, **params))


def _says_no_results(response: httpx.Response) -> bool:
    try:
        return response.json().get("detail") == "No results found."
    except ValueError:
        return False
