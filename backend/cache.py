from datetime import timedelta
from typing import Any

import redis
from redis.exceptions import RedisError

from .config import get_settings

FREQUENT_EMPLOYEES_KEY = "face_attendance:frequent_employees"
EMPLOYEE_CACHE_PREFIX = "face_attendance:employee:"
EMPLOYEE_CACHE_TTL = timedelta(days=30)

_client: redis.Redis | None = None


def get_redis_client() -> redis.Redis | None:
    global _client
    settings = get_settings()
    if not settings.redis_enabled:
        return None

    if _client is None:
        _client = redis.Redis(
            host=settings.redis_host,
            port=settings.redis_port,
            db=settings.redis_db,
            password=settings.redis_password or None,
            decode_responses=True,
            socket_connect_timeout=1,
            socket_timeout=1,
        )
    return _client


def redis_status() -> str:
    client = get_redis_client()
    if client is None:
        return "disabled"

    try:
        client.ping()
        return "ok"
    except RedisError:
        return "unavailable"


def cache_employee_checkin(employee: dict[str, Any]) -> None:
    client = get_redis_client()
    if client is None:
        return

    employee_id = employee["employeeId"]
    try:
        cache_key = f"{EMPLOYEE_CACHE_PREFIX}{employee_id}"
        fields = {
            "employeeId": employee_id,
            "employeeName": employee["employeeName"],
            "lastCheckedAt": employee["checkedAt"],
            "distance": str(employee["distance"]),
        }
        for field, value in fields.items():
            client.hset(cache_key, field, value)
        client.expire(cache_key, EMPLOYEE_CACHE_TTL)
        client.zincrby(FREQUENT_EMPLOYEES_KEY, 1, employee_id)
    except RedisError:
        return


def list_frequent_employees(limit: int | None = None) -> list[dict[str, Any]]:
    client = get_redis_client()
    if client is None:
        return []

    settings = get_settings()
    count = limit or settings.frequent_employee_limit
    try:
        ranked = client.zrevrange(FREQUENT_EMPLOYEES_KEY, 0, count - 1, withscores=True)
        result = []
        for employee_id, score in ranked:
            cached = client.hgetall(f"{EMPLOYEE_CACHE_PREFIX}{employee_id}")
            result.append(
                {
                    "employeeId": employee_id,
                    "employeeName": cached.get("employeeName", ""),
                    "lastCheckedAt": cached.get("lastCheckedAt", ""),
                    "distance": float(cached["distance"]) if cached.get("distance") else None,
                    "checkinCount": int(score),
                }
            )
        return result
    except RedisError:
        return []


def remove_employee_cache(employee_id: str) -> None:
    client = get_redis_client()
    if client is None:
        return

    try:
        client.delete(f"{EMPLOYEE_CACHE_PREFIX}{employee_id}")
        client.zrem(FREQUENT_EMPLOYEES_KEY, employee_id)
    except RedisError:
        return


def clear_employee_cache() -> None:
    client = get_redis_client()
    if client is None:
        return

    try:
        keys = list(client.scan_iter(f"{EMPLOYEE_CACHE_PREFIX}*"))
        if keys:
            client.delete(*keys)
        client.delete(FREQUENT_EMPLOYEES_KEY)
    except RedisError:
        return
