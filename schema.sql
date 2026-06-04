CREATE TABLE IF NOT EXISTS employees (
  employee_id VARCHAR(64) NOT NULL,
  employee_name VARCHAR(100) NOT NULL,
  descriptor_json JSON NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (employee_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS attendance_records (
  id CHAR(36) NOT NULL,
  employee_id VARCHAR(64) NOT NULL,
  distance DECIMAL(8, 4) NOT NULL,
  checked_at DATETIME(6) NOT NULL,
  PRIMARY KEY (id),
  INDEX idx_attendance_checked_at (checked_at),
  INDEX idx_attendance_employee_id (employee_id),
  CONSTRAINT fk_attendance_employee
    FOREIGN KEY (employee_id)
    REFERENCES employees (employee_id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
