import json
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

import mysql.connector
from mysql.connector.pooling import MySQLConnectionPool

from .config import get_settings

_pool: MySQLConnectionPool | None = None


def get_pool() -> MySQLConnectionPool:
    global _pool
    if _pool is None:
        settings = get_settings()
        _pool = MySQLConnectionPool(
            pool_name=settings.mysql_pool_name,
            pool_size=settings.mysql_pool_size,
            host=settings.mysql_host,
            port=settings.mysql_port,
            user=settings.mysql_user,
            password=settings.mysql_password,
            database=settings.mysql_database,
            charset="utf8mb4",
            collation="utf8mb4_unicode_ci",
            autocommit=False,
        )
    return _pool


@contextmanager
def get_connection() -> Iterator[mysql.connector.MySQLConnection]:
    connection = get_pool().get_connection()
    try:
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()


def init_database() -> None:
    settings = get_settings()
    schema_path = Path(__file__).resolve().parent.parent / "schema.sql"

    bootstrap_connection = mysql.connector.connect(
        host=settings.mysql_host,
        port=settings.mysql_port,
        user=settings.mysql_user,
        password=settings.mysql_password,
        charset="utf8mb4",
        collation="utf8mb4_unicode_ci",
        autocommit=True,
    )
    try:
        cursor = bootstrap_connection.cursor()
        cursor.execute(
            f"CREATE DATABASE IF NOT EXISTS `{settings.mysql_database}` "
            "CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
        )
        cursor.execute(f"USE `{settings.mysql_database}`")
        statements = [item.strip() for item in schema_path.read_text(encoding="utf-8").split(";")]
        for statement in statements:
            if statement:
                cursor.execute(statement)
    finally:
        bootstrap_connection.close()


def to_employee(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "employeeId": row["employee_id"],
        "employeeName": row["employee_name"],
        "descriptor": json.loads(row["descriptor_json"]),
        "createdAt": isoformat(row["created_at"]),
    }


def to_record(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": row["id"],
        "employeeId": row["employee_id"],
        "employeeName": row["employee_name"],
        "distance": float(row["distance"]),
        "checkedAt": isoformat(row["checked_at"]),
    }


def isoformat(value: datetime) -> str:
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.isoformat()
