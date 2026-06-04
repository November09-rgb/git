const MODEL_URL = "https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/model";
const FACE_MATCH_THRESHOLD = 0.48;
const API_BASE = `${window.location.origin}/api`;

const state = {
  apiReady: false,
  modelsReady: false,
  cameraReady: false,
  recordFilter: "today",
  employees: [],
  records: [],
};

const elements = {
  video: document.querySelector("#video"),
  overlay: document.querySelector("#overlay"),
  cameraEmpty: document.querySelector("#cameraEmpty"),
  modelStatus: document.querySelector("#modelStatus"),
  message: document.querySelector("#message"),
  liveClock: document.querySelector("#liveClock"),
  startCameraBtn: document.querySelector("#startCameraBtn"),
  captureBtn: document.querySelector("#captureBtn"),
  enrollBtn: document.querySelector("#enrollBtn"),
  checkinBtn: document.querySelector("#checkinBtn"),
  enrollForm: document.querySelector("#enrollForm"),
  checkinForm: document.querySelector("#checkinForm"),
  employeeId: document.querySelector("#employeeId"),
  employeeName: document.querySelector("#employeeName"),
  employeeSearch: document.querySelector("#employeeSearch"),
  employeeList: document.querySelector("#employeeList"),
  recordList: document.querySelector("#recordList"),
  employeeCount: document.querySelector("#employeeCount"),
  todayCount: document.querySelector("#todayCount"),
  matchCard: document.querySelector("#matchCard"),
  tabEnroll: document.querySelector("#tabEnroll"),
  tabCheckin: document.querySelector("#tabCheckin"),
  filterTodayBtn: document.querySelector("#filterTodayBtn"),
  filterAllBtn: document.querySelector("#filterAllBtn"),
  exportRecordsBtn: document.querySelector("#exportRecordsBtn"),
  clearEmployeesBtn: document.querySelector("#clearEmployeesBtn"),
  clearRecordsBtn: document.querySelector("#clearRecordsBtn"),
};

boot();

function boot() {
  bindEvents();
  startClock();
  render();
  loadInitialData();
  loadModels();
}

function bindEvents() {
  elements.startCameraBtn.addEventListener("click", startCamera);
  elements.captureBtn.addEventListener("click", detectOnce);
  elements.enrollForm.addEventListener("submit", enrollEmployee);
  elements.checkinBtn.addEventListener("click", checkIn);
  elements.employeeSearch.addEventListener("input", renderEmployees);
  elements.exportRecordsBtn.addEventListener("click", exportRecords);
  elements.clearEmployeesBtn.addEventListener("click", clearEmployees);
  elements.clearRecordsBtn.addEventListener("click", clearRecords);
  elements.filterTodayBtn.addEventListener("click", () => setRecordFilter("today"));
  elements.filterAllBtn.addEventListener("click", () => setRecordFilter("all"));
  elements.tabEnroll.addEventListener("click", () => setMode("enroll"));
  elements.tabCheckin.addEventListener("click", () => setMode("checkin"));
  window.addEventListener("resize", resizeOverlay);
}

async function loadInitialData() {
  try {
    await apiGet("/health");
    state.apiReady = true;
    await refreshData();
    setMessage("数据库服务已连接。请开启摄像头后登记员工或打卡。");
  } catch (error) {
    state.apiReady = false;
    setMessage(`数据库服务连接失败：${error.message}`, "error");
  } finally {
    updateActionState();
  }
}

async function refreshData() {
  const [employees, records] = await Promise.all([
    apiGet("/employees"),
    apiGet(`/records?filter=${state.recordFilter}`),
  ]);
  state.employees = employees;
  state.records = records;
  render();
}

async function loadModels() {
  if (!window.faceapi) {
    setMessage("face-api 脚本未加载，请确认浏览器可以访问 CDN。", "error");
    setStatus("模型加载失败", "error");
    return;
  }

  setStatus("模型加载中...");
  try {
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
      faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
      faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
    ]);
    state.modelsReady = true;
    setStatus("模型已就绪", "ready");
    updateActionState();
  } catch (error) {
    setStatus("模型加载失败", "error");
    setMessage(`模型加载失败：${error.message}`, "error");
  }
}

async function startCamera() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
    });
    elements.video.srcObject = stream;
    await elements.video.play();
    state.cameraReady = true;
    elements.cameraEmpty.classList.add("hidden");
    resizeOverlay();
    setMessage("摄像头已开启。请让人脸位于画面中央。");
    updateActionState();
  } catch (error) {
    setMessage(`无法开启摄像头：${error.message}`, "error");
  }
}

async function detectOnce() {
  const detection = await getFaceDescriptor();
  if (detection) {
    setMessage("检测到人脸，可以登记或打卡。");
  }
}

async function enrollEmployee(event) {
  event.preventDefault();
  const employeeId = elements.employeeId.value.trim();
  const employeeName = elements.employeeName.value.trim();

  if (!employeeId || !employeeName) {
    setMessage("请填写员工编号和姓名。", "error");
    return;
  }

  if (state.employees.some((employee) => employee.employeeId.toLowerCase() === employeeId.toLowerCase())) {
    setMessage("这个员工编号已经登记过。", "error");
    return;
  }

  const detection = await getFaceDescriptor();
  if (!detection) return;

  try {
    await apiPost("/employees", {
      employeeId,
      employeeName,
      descriptor: Array.from(detection.descriptor),
    });
    elements.employeeId.value = "";
    elements.employeeName.value = "";
    await refreshData();
    setMessage(`${employeeName} 已登记到 MySQL。`);
  } catch (error) {
    setMessage(`登记失败：${error.message}`, "error");
  }
}

async function checkIn() {
  if (state.employees.length === 0) {
    setMessage("员工库为空，请先登记员工。", "error");
    return;
  }

  const detection = await getFaceDescriptor();
  if (!detection) return;

  const result = findBestMatch(detection.descriptor);
  if (!result || result.distance > FACE_MATCH_THRESHOLD) {
    elements.matchCard.innerHTML = "<span>识别结果</span><strong>未匹配</strong>";
    setMessage("没有匹配到已登记员工，可以重新调整光线和角度。", "error");
    return;
  }

  try {
    const record = await apiPost("/records", {
      employeeId: result.employee.employeeId,
      distance: Number(result.distance.toFixed(4)),
    });
    await refreshData();
    elements.matchCard.innerHTML = `<span>识别结果</span><strong>${escapeHtml(record.employeeName)}</strong>`;
    setMessage(`${record.employeeName} 打卡成功，记录已写入 MySQL。`);
  } catch (error) {
    setMessage(`打卡失败：${error.message}`, "error");
  }
}

async function getFaceDescriptor() {
  if (!state.apiReady) {
    setMessage("请先启动后端并连接 MySQL。", "error");
    return null;
  }

  if (!state.modelsReady || !state.cameraReady) {
    setMessage("请先加载模型并开启摄像头。", "error");
    return null;
  }

  resizeOverlay();
  const options = new faceapi.TinyFaceDetectorOptions({
    inputSize: 416,
    scoreThreshold: 0.5,
  });

  const detections = await faceapi
    .detectAllFaces(elements.video, options)
    .withFaceLandmarks()
    .withFaceDescriptors();

  drawDetections(detections);

  if (detections.length === 0) {
    setMessage("没有检测到人脸，请靠近摄像头或改善光线。", "error");
    return null;
  }

  if (detections.length > 1) {
    setMessage("画面中检测到多张人脸，请只保留一张人脸。", "error");
    return null;
  }

  return detections[0];
}

function findBestMatch(queryDescriptor) {
  return state.employees
    .map((employee) => ({
      employee,
      distance: faceapi.euclideanDistance(queryDescriptor, new Float32Array(employee.descriptor)),
    }))
    .sort((a, b) => a.distance - b.distance)[0];
}

function drawDetections(detections) {
  const canvas = elements.overlay;
  const displaySize = {
    width: elements.video.clientWidth,
    height: elements.video.clientHeight,
  };
  const context = canvas.getContext("2d");
  context.clearRect(0, 0, canvas.width, canvas.height);
  faceapi.matchDimensions(canvas, displaySize);
  const resized = faceapi.resizeResults(detections, displaySize);
  faceapi.draw.drawDetections(canvas, resized);
  faceapi.draw.drawFaceLandmarks(canvas, resized);
}

function resizeOverlay() {
  if (!elements.video.clientWidth || !elements.video.clientHeight) return;
  elements.overlay.width = elements.video.clientWidth;
  elements.overlay.height = elements.video.clientHeight;
}

function setMode(mode) {
  const enroll = mode === "enroll";
  elements.tabEnroll.classList.toggle("active", enroll);
  elements.tabCheckin.classList.toggle("active", !enroll);
  elements.enrollForm.classList.toggle("active", enroll);
  elements.checkinForm.classList.toggle("active", !enroll);
}

async function setRecordFilter(filter) {
  state.recordFilter = filter;
  elements.filterTodayBtn.classList.toggle("active", filter === "today");
  elements.filterAllBtn.classList.toggle("active", filter === "all");
  if (state.apiReady) {
    await refreshData();
  } else {
    renderRecords();
  }
}

function render() {
  elements.employeeCount.textContent = state.employees.length;
  elements.todayCount.textContent = state.records.filter(isTodayRecord).length;
  renderEmployees();
  renderRecords();
  updateActionState();
}

function renderEmployees() {
  const query = elements.employeeSearch.value.trim().toLowerCase();
  const employees = state.employees.filter((employee) => {
    const text = `${employee.employeeId} ${employee.employeeName}`.toLowerCase();
    return text.includes(query);
  });

  if (employees.length === 0) {
    elements.employeeList.innerHTML = '<p class="empty-state">暂无匹配员工。</p>';
    return;
  }

  elements.employeeList.innerHTML = employees
    .map(
      (employee) => `
        <div class="item">
          <div>
            <strong>${escapeHtml(employee.employeeName)}</strong>
            <span>${escapeHtml(employee.employeeId)} · ${formatDate(employee.createdAt)}</span>
          </div>
          <button class="ghost-button" data-delete-employee="${escapeHtml(employee.employeeId)}" type="button">删除</button>
        </div>
      `,
    )
    .join("");

  elements.employeeList.querySelectorAll("[data-delete-employee]").forEach((button) => {
    button.addEventListener("click", () => deleteEmployee(button.dataset.deleteEmployee));
  });
}

function renderRecords() {
  if (state.records.length === 0) {
    elements.recordList.innerHTML = '<p class="empty-state">暂无打卡记录。</p>';
    return;
  }

  elements.recordList.innerHTML = state.records
    .slice(0, 50)
    .map(
      (record) => `
        <div class="item">
          <div>
            <strong>${escapeHtml(record.employeeName)}</strong>
            <span>${escapeHtml(record.employeeId)} · ${formatDate(record.checkedAt)} · 距离 ${record.distance}</span>
          </div>
          <button class="ghost-button" data-delete-record="${escapeHtml(record.id)}" type="button">删除</button>
        </div>
      `,
    )
    .join("");

  elements.recordList.querySelectorAll("[data-delete-record]").forEach((button) => {
    button.addEventListener("click", () => deleteRecord(button.dataset.deleteRecord));
  });
}

async function deleteEmployee(employeeId) {
  const employee = state.employees.find((item) => item.employeeId === employeeId);
  if (!employee || !confirm(`确定删除 ${employee.employeeName} 的人脸登记吗？`)) return;

  try {
    await apiDelete(`/employees/${encodeURIComponent(employeeId)}`);
    await refreshData();
    setMessage(`${employee.employeeName} 已从 MySQL 删除。`);
  } catch (error) {
    setMessage(`删除失败：${error.message}`, "error");
  }
}

async function deleteRecord(id) {
  try {
    await apiDelete(`/records/${encodeURIComponent(id)}`);
    await refreshData();
    setMessage("打卡记录已删除。");
  } catch (error) {
    setMessage(`删除失败：${error.message}`, "error");
  }
}

async function clearEmployees() {
  if (!confirm("确定清空员工库吗？这会同时删除相关打卡记录。")) return;
  try {
    await apiDelete("/employees");
    await refreshData();
    setMessage("员工库已清空。");
  } catch (error) {
    setMessage(`清空失败：${error.message}`, "error");
  }
}

async function clearRecords() {
  if (!confirm("确定清空打卡记录吗？")) return;
  try {
    await apiDelete("/records");
    await refreshData();
    setMessage("打卡记录已清空。");
  } catch (error) {
    setMessage(`清空失败：${error.message}`, "error");
  }
}

function exportRecords() {
  if (state.records.length === 0) {
    setMessage("暂无可导出的打卡记录。", "error");
    return;
  }

  const header = ["员工编号", "员工姓名", "打卡时间", "距离"];
  const rows = state.records.map((record) => [
    record.employeeId,
    record.employeeName,
    formatDate(record.checkedAt),
    record.distance,
  ]);
  const csv = [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\n");
  const blob = new Blob([`\ufeff${csv}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `打卡记录-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
  setMessage("打卡记录已导出。");
}

function updateActionState() {
  const ready = state.apiReady && state.modelsReady && state.cameraReady;
  elements.captureBtn.disabled = !ready;
  elements.enrollBtn.disabled = !ready;
  elements.checkinBtn.disabled = !ready;
}

function startClock() {
  updateClock();
  setInterval(updateClock, 1000);
}

function updateClock() {
  elements.liveClock.textContent = new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date());
}

function setStatus(text, type = "info") {
  elements.modelStatus.textContent = text;
  elements.modelStatus.classList.toggle("ready", type === "ready");
  elements.modelStatus.classList.toggle("error", type === "error");
}

function setMessage(text, type = "info") {
  elements.message.textContent = text;
  elements.message.dataset.type = type;
}

function isTodayRecord(record) {
  const date = new Date(record.checkedAt);
  const now = new Date();
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
}

function formatDate(value) {
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

async function apiGet(path) {
  return apiRequest(path);
}

async function apiPost(path, body) {
  return apiRequest(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function apiDelete(path) {
  return apiRequest(path, { method: "DELETE" });
}

async function apiRequest(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, options);
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.detail || data.message || `HTTP ${response.status}`);
  }

  return data;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;",
    };
    return entities[char];
  });
}

function csvCell(value) {
  return `"${String(value).replace(/"/g, '""')}"`;
}
