import json
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

import mysql.connector
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

from .cache import (
    cache_employee_checkin,
    clear_employee_cache,
    list_frequent_employees,
    redis_status,
    remove_employee_cache,
)
from .database import get_connection, init_database, to_employee, to_record

ROOT_DIR = Path(__file__).resolve().parent.parent

app = FastAPI(title="Face Attendance API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:8000", "http://localhost:8000", "http://127.0.0.1:8001"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class EmployeeCreate(BaseModel):
    employee_id: str = Field(alias="employeeId", min_length=1, max_length=64)
    employee_name: str = Field(alias="employeeName", min_length=1, max_length=100)
    descriptor: list[float] = Field(min_length=128, max_length=128)

    @field_validator("employee_id", "employee_name")
    @classmethod
    def strip_text(cls, value: str) -> str:
        return value.strip()


class AttendanceCreate(BaseModel):
    employee_id: str = Field(alias="employeeId", min_length=1, max_length=64)
    distance: float = Field(ge=0)


@app.on_event("startup")
def startup() -> None:
    init_database()


@app.get("/api/health")
def health() -> dict[str, str]:
    with get_connection() as connection:
        cursor = connection.cursor()
        cursor.execute("SELECT 1")
        cursor.fetchone()
    return {"status": "ok", "mysql": "ok", "redis": redis_status()}


@app.get("/api/employees")
def list_employees() -> list[dict]:
    with get_connection() as connection:
        cursor = connection.cursor(dictionary=True)
        cursor.execute(
            """
            SELECT employee_id, employee_name, descriptor_json, created_at
            FROM employees
            ORDER BY created_at DESC
            """
        )
        return [to_employee(row) for row in cursor.fetchall()]


@app.post("/api/employees", status_code=201)
def create_employee(payload: EmployeeCreate) -> dict:
    try:
        with get_connection() as connection:
            cursor = connection.cursor(dictionary=True)
            cursor.execute(
                """
                INSERT INTO employees (employee_id, employee_name, descriptor_json)
                VALUES (%s, %s, %s)
                """,
                (
                    payload.employee_id,
                    payload.employee_name,
                    json.dumps(payload.descriptor),
                ),
            )
            cursor.execute(
                """
                SELECT employee_id, employee_name, descriptor_json, created_at
                FROM employees
                WHERE employee_id = %s
                """,
                (payload.employee_id,),
            )
            return to_employee(cursor.fetchone())
    except mysql.connector.IntegrityError as error:
        raise HTTPException(status_code=409, detail="员工编号已经存在") from error


@app.delete("/api/employees")
def clear_employees() -> dict[str, int]:
    with get_connection() as connection:
        cursor = connection.cursor()
        cursor.execute("DELETE FROM employees")
        deleted = cursor.rowcount
    clear_employee_cache()
    return {"deleted": deleted}


@app.delete("/api/employees/{employee_id}")
def delete_employee(employee_id: str) -> dict[str, int]:
    with get_connection() as connection:
        cursor = connection.cursor()
        cursor.execute("DELETE FROM employees WHERE employee_id = %s", (employee_id,))
        deleted = cursor.rowcount
        if deleted == 0:
            raise HTTPException(status_code=404, detail="员工不存在")
    remove_employee_cache(employee_id)
    return {"deleted": deleted}


@app.get("/api/records")
def list_records(filter: Literal["today", "all"] = "today") -> list[dict]:
    where_clause = ""
    params: tuple = ()
    if filter == "today":
        where_clause = "WHERE DATE(r.checked_at) = CURDATE()"

    with get_connection() as connection:
        cursor = connection.cursor(dictionary=True)
        cursor.execute(
            f"""
            SELECT r.id, r.employee_id, e.employee_name, r.distance, r.checked_at
            FROM attendance_records r
            JOIN employees e ON e.employee_id = r.employee_id
            {where_clause}
            ORDER BY r.checked_at DESC
            LIMIT 200
            """,
            params,
        )
        return [to_record(row) for row in cursor.fetchall()]


@app.post("/api/records", status_code=201)
def create_record(payload: AttendanceCreate) -> dict:
    record_id = str(uuid.uuid4())
    checked_at = datetime.now(timezone.utc).replace(tzinfo=None)

    with get_connection() as connection:
        cursor = connection.cursor(dictionary=True)
        cursor.execute(
            "SELECT employee_name FROM employees WHERE employee_id = %s",
            (payload.employee_id,),
        )
        employee = cursor.fetchone()
        if not employee:
            raise HTTPException(status_code=404, detail="员工不存在")

        cursor.execute(
            """
            INSERT INTO attendance_records (id, employee_id, distance, checked_at)
            VALUES (%s, %s, %s, %s)
            """,
            (record_id, payload.employee_id, payload.distance, checked_at),
        )
        cursor.execute(
            """
            SELECT r.id, r.employee_id, e.employee_name, r.distance, r.checked_at
            FROM attendance_records r
            JOIN employees e ON e.employee_id = r.employee_id
            WHERE r.id = %s
            """,
            (record_id,),
        )
        record = to_record(cursor.fetchone())

    cache_employee_checkin(record)
    return record


@app.delete("/api/records")
def clear_records() -> dict[str, int]:
    with get_connection() as connection:
        cursor = connection.cursor()
        cursor.execute("DELETE FROM attendance_records")
        deleted = cursor.rowcount
    clear_employee_cache()
    return {"deleted": deleted}


@app.delete("/api/records/{record_id}")
def delete_record(record_id: str) -> dict[str, int]:
    with get_connection() as connection:
        cursor = connection.cursor()
        cursor.execute("DELETE FROM attendance_records WHERE id = %s", (record_id,))
        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail="打卡记录不存在")
        return {"deleted": cursor.rowcount}


@app.get("/api/frequent-employees")
def frequent_employees(limit: int = 10) -> list[dict]:
    return list_frequent_employees(limit=limit)


@app.get("/")
def index() -> FileResponse:
    return FileResponse(ROOT_DIR / "index.html")


app.mount("/", StaticFiles(directory=ROOT_DIR), name="static")
