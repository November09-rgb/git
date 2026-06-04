# AI 人脸识别打卡系统

这是一个浏览器端人脸识别打卡 MVP。前端负责人脸采集、特征提取和本地匹配，后端使用 FastAPI 将员工人脸特征和打卡记录保存到 MySQL。

## 功能

- 摄像头实时采集
- 员工编号、姓名和人脸特征登记
- MySQL 持久化员工库
- MySQL 持久化打卡记录
- Redis 缓存经常打卡员工
- 今日/全部打卡记录筛选
- 打卡记录 CSV 导出

## 准备 MySQL

1. 启动 MySQL 服务。
2. 复制 `.env.example` 为 `.env`。
3. 修改 `.env` 中的账号、密码和数据库名。

后端启动时会自动创建数据库和表，表结构也可以在 `schema.sql` 中查看。

也可以先单独测试数据库初始化：

```powershell
py -3.12 -m backend.init_db
```

## 准备 Redis

Redis 是可选加速层。打卡成功后，系统会把员工最近一次打卡信息写入 Redis Hash，并用 Redis Sorted Set 统计员工打卡次数：

- `face_attendance:employee:{employeeId}`
- `face_attendance:frequent_employees`

如果 Redis 没启动，MySQL 写入仍然正常，只是 `/api/health` 中的 `redis` 会显示 `unavailable`。

`.env` 中可以配置：

```env
REDIS_ENABLED=true
REDIS_HOST=127.0.0.1
REDIS_PORT=6379
REDIS_DB=0
REDIS_PASSWORD=
```

## 安装依赖

```powershell
py -3.12 -m pip install -r requirements.txt
```

## 启动

```powershell
py -3.12 -m uvicorn backend.main:app --reload --host 127.0.0.1 --port 8000
```

然后在浏览器打开：

```text
http://127.0.0.1:8000/
```

摄像头通常要求页面运行在 `localhost`、`127.0.0.1` 或 HTTPS 环境下。

## 数据说明

员工表保存员工编号、姓名和 128 维人脸特征向量。打卡表保存员工编号、识别距离和打卡时间。删除员工时会级联删除该员工的打卡记录。

常用接口：

- `GET /api/health`
- `GET /api/employees`
- `GET /api/records`
- `GET /api/frequent-employees`

人脸数据属于敏感生物识别信息。正式上线前建议补充员工授权、权限控制、加密存储、审计日志、数据删除机制和活体检测。
