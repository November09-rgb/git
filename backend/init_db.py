from mysql.connector import Error

from .database import init_database


def main() -> None:
    try:
        init_database()
    except Error as error:
        print(f"MySQL 初始化失败：{error}")
        print("请检查 .env 中的 MYSQL_USER 和 MYSQL_PASSWORD 是否正确。")
        raise SystemExit(1) from error

    print("MySQL 数据库和表已准备就绪。")


if __name__ == "__main__":
    main()
