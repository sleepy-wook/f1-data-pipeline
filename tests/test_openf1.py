import httpx
import pytest

from f1_dashboard.openf1 import BASE_URL, OpenF1Client, OpenF1Error, RateLimiter


class FakeClock:
    def __init__(self) -> None:
        self.now = 0.0

    def __call__(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.now += seconds


class NoLimit:
    def acquire(self) -> None:
        pass


def most_calls_in_any_window(times: list[float], window: float) -> int:
    return max(sum(1 for u in times if t <= u < t + window) for t in times)


def test_rate_limiter_keeps_free_tier_limits_and_waits_no_longer_than_needed():
    clock = FakeClock()
    limiter = RateLimiter(clock=clock, sleep=clock.sleep)
    times = []
    for _ in range(31):
        limiter.acquire()
        times.append(clock.now)

    assert most_calls_in_any_window(times, 1.0) <= 3
    assert most_calls_in_any_window(times, 60.0) <= 30
    assert times[29] == 9.0  # 30 calls at 3 per second
    assert times[30] == 60.0  # the 31st waits for the first to leave the minute


def client_answering(answers, sleeps):
    """A client whose server replies with `answers` in order (a status, or an exception)."""
    replies = iter(answers)

    def handler(request: httpx.Request) -> httpx.Response:
        reply = next(replies)
        if reply == "timeout":
            raise httpx.ReadTimeout("timed out", request=request)
        status, body = reply
        return httpx.Response(status, json=body)

    http = httpx.Client(base_url=BASE_URL, transport=httpx.MockTransport(handler))
    return OpenF1Client(http=http, limiter=NoLimit(), sleep=sleeps.append)


def test_retries_429_and_timeouts_with_doubling_waits():
    sleeps = []
    client = client_answering(
        [(429, {}), "timeout", (429, {}), (200, [{"driver_number": 1}])], sleeps
    )

    assert client.get_json("drivers", session_key=1) == [{"driver_number": 1}]
    assert sleeps == [2.0, 4.0, 8.0]
    assert client.requests_sent == 4


def test_gives_up_after_max_retries():
    sleeps = []
    client = client_answering([(503, {})] * 6, sleeps)

    with pytest.raises(OpenF1Error, match="gave up after 6 attempts"):
        client.get_raw("laps", session_key=1)
    assert client.requests_sent == 6


def test_no_results_404_is_an_empty_list():
    client = client_answering([(404, {"detail": "No results found."})], [])

    assert client.get_raw("car_data", session_key=1, driver_number=999) == b"[]"


def test_other_client_errors_fail_without_retry():
    client = client_answering([(404, {"detail": "Not Found"})], [])

    with pytest.raises(OpenF1Error, match="HTTP 404"):
        client.get_raw("no_such_endpoint")
    assert client.requests_sent == 1
