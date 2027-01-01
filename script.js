const STORAGE_KEYS = {
  users: "tls_users",
  session: "tls_current_user",
  recordsPrefix: "tls_records_"
};

const LATE_HOUR = 8;
const LATE_MINUTE = 30;

// Auth elements
const authView = document.getElementById("authView");
const tabLogin = document.getElementById("tabLogin");
const tabRegister = document.getElementById("tabRegister");
const loginForm = document.getElementById("loginForm");
const registerForm = document.getElementById("registerForm");
const authFeedback = document.getElementById("authFeedback");

// App elements
const appView = document.getElementById("appView");
const displayEmployeeName = document.getElementById("displayEmployeeName");
const displayEmployeeId = document.getElementById("displayEmployeeId");
const installBtn = document.getElementById("installBtn");
const logoutBtn = document.getElementById("logoutBtn");
const currentDateEl = document.getElementById("currentDate");
const liveClockEl = document.getElementById("liveClock");
const checkInBtn = document.getElementById("checkInBtn");
const checkOutBtn = document.getElementById("checkOutBtn");
const actionFeedbackEl = document.getElementById("actionFeedback");
const leaveForm = document.getElementById("leaveForm");
const historyBody = document.getElementById("historyBody");
const recordCountEl = document.getElementById("recordCount");
const emptyStateEl = document.getElementById("emptyState");

// Camera elements
const startCameraBtn = document.getElementById("startCameraBtn");
const captureFaceBtn = document.getElementById("captureFaceBtn");
const stopCameraBtn = document.getElementById("stopCameraBtn");
const cameraVideo = document.getElementById("cameraVideo");
const captureCanvas = document.getElementById("captureCanvas");
const faceStatusEl = document.getElementById("faceStatus");

let clockInterval = null;
let cameraStream = null;
let faceVerifiedForCheckIn = false;
let deferredInstallPrompt = null;

// ฟังก์ชันอ่าน/เขียน localStorage แบบปลอดภัย
function readStorage(key, fallbackValue) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallbackValue;
    const parsed = JSON.parse(raw);
    return parsed !== null ? parsed : fallbackValue;
  } catch {
    return fallbackValue;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function getUsers() {
  const users = readStorage(STORAGE_KEYS.users, []);
  return Array.isArray(users) ? users : [];
}

function saveUsers(users) {
  return writeStorage(STORAGE_KEYS.users, users);
}

function getCurrentUser() {
  return readStorage(STORAGE_KEYS.session, null);
}

function setCurrentUser(user) {
  return writeStorage(STORAGE_KEYS.session, user);
}

function clearCurrentUser() {
  localStorage.removeItem(STORAGE_KEYS.session);
}

function normalizeEmpId(empId) {
  return String(empId || "").trim().toUpperCase();
}

function getRecordsKey(empId) {
  return `${STORAGE_KEYS.recordsPrefix}${normalizeEmpId(empId)}`;
}

function getUserRecords(empId) {
  const records = readStorage(getRecordsKey(empId), []);
  return Array.isArray(records) ? records : [];
}

function saveUserRecords(empId, records) {
  return writeStorage(getRecordsKey(empId), records);
}

function setAuthFeedback(message, type) {
  authFeedback.textContent = message;
  authFeedback.className = `feedback is-${type}`;
}

function switchAuthTab(mode) {
  const isLogin = mode === "login";
  tabLogin.classList.toggle("active", isLogin);
  tabLogin.setAttribute("aria-selected", String(isLogin));
  tabRegister.classList.toggle("active", !isLogin);
  tabRegister.setAttribute("aria-selected", String(!isLogin));
  loginForm.classList.toggle("hidden", !isLogin);
  registerForm.classList.toggle("hidden", isLogin);
  authFeedback.className = "feedback hidden";
}

function formatIsoDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatTimeShort(date) {
  return date.toLocaleTimeString("th-TH", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });
}

function updateClock() {
  const now = new Date();
  currentDateEl.textContent = now.toLocaleDateString("th-TH", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric"
  });
  liveClockEl.textContent = now.toLocaleTimeString("th-TH", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  });
}

function setActionFeedback(message, stateClass) {
  actionFeedbackEl.textContent = message;
  actionFeedbackEl.className = "feedback";
  if (stateClass) actionFeedbackEl.classList.add(stateClass);
}

function resetFaceVerification() {
  faceVerifiedForCheckIn = false;
  checkInBtn.disabled = true;
  faceStatusEl.textContent = "ยังไม่สแกน";
  faceStatusEl.classList.remove("is-verified");
}

function stopCamera() {
  if (cameraStream) {
    cameraStream.getTracks().forEach((track) => track.stop());
    cameraStream = null;
  }
  cameraVideo.srcObject = null;
  cameraVideo.classList.add("hidden");
  captureFaceBtn.disabled = true;
  stopCameraBtn.disabled = true;
  startCameraBtn.disabled = false;
}

async function startCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    setActionFeedback("เบราว์เซอร์นี้ไม่รองรับการเปิดกล้อง", "is-error");
    return;
  }
  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user" },
      audio: false
    });
    cameraVideo.srcObject = cameraStream;
    cameraVideo.classList.remove("hidden");
    await cameraVideo.play();

    captureFaceBtn.disabled = false;
    stopCameraBtn.disabled = false;
    startCameraBtn.disabled = true;
    setActionFeedback("กล้องพร้อมแล้ว หันหน้าให้ตรงแล้วกด ยืนยันใบหน้า", "");
  } catch {
    setActionFeedback("ไม่สามารถเปิดกล้องได้ (ต้องใช้ HTTPS/localhost และอนุญาตกล้อง)", "is-error");
  }
}

async function verifyFaceFromCamera() {
  if (!cameraStream || cameraVideo.readyState < 2) return;

  captureCanvas.width = cameraVideo.videoWidth || 320;
  captureCanvas.height = cameraVideo.videoHeight || 240;
  const ctx = captureCanvas.getContext("2d");
  ctx.drawImage(cameraVideo, 0, 0, captureCanvas.width, captureCanvas.height);

  let detectedMethod = "ยืนยันภาพจากกล้อง";

  if ("FaceDetector" in window) {
    try {
      const detector = new window.FaceDetector({ fastMode: true });
      const faces = await detector.detect(captureCanvas);
      if (!faces || faces.length === 0) {
        setActionFeedback("ไม่พบใบหน้าในกล้อง ลองขยับหน้าให้อยู่ในกรอบอีกครั้ง", "is-error");
        return;
      }
      detectedMethod = `ตรวจพบใบหน้า (${faces.length})`;
    } catch {
      // ใช้โหมดสำรองหากอุปกรณ์ไม่รองรับโมเดล FaceDetector
    }
  }

  faceVerifiedForCheckIn = true;
  checkInBtn.disabled = false;
  faceStatusEl.textContent = "สแกนผ่านแล้ว";
  faceStatusEl.classList.add("is-verified");
  setActionFeedback(`${detectedMethod} — สามารถกด ลงเวลาเข้างาน ได้แล้ว`, "is-success");
  stopCamera();
}

function isLateCheckIn(date) {
  return date.getHours() * 60 + date.getMinutes() > LATE_HOUR * 60 + LATE_MINUTE;
}

function renderRecords() {
  const user = getCurrentUser();
  if (!user) return;
  const records = getUserRecords(user.empId);
  historyBody.innerHTML = "";

  records.forEach((item) => {
    const row = document.createElement("tr");
    const c1 = document.createElement("td");
    c1.textContent = item.date;
    const c2 = document.createElement("td");
    c2.textContent = item.type;
    const c3 = document.createElement("td");
    c3.textContent = item.detail;
    const c4 = document.createElement("td");
    const badge = document.createElement("span");
    badge.className = `badge ${item.statusClass}`;
    badge.textContent = item.statusLabel;
    c4.appendChild(badge);
    row.append(c1, c2, c3, c4);
    historyBody.appendChild(row);
  });

  recordCountEl.textContent = `${records.length} รายการ`;
  emptyStateEl.classList.toggle("hidden", records.length > 0);
}

function addRecord(record) {
  const user = getCurrentUser();
  if (!user) return;
  const records = getUserRecords(user.empId);
  records.unshift(record);
  saveUserRecords(user.empId, records);
  renderRecords();
}

function showApp(user) {
  authView.classList.add("hidden");
  appView.classList.remove("hidden");
  displayEmployeeName.textContent = user.fullName;
  displayEmployeeId.textContent = `รหัส: ${user.empId}`;
  resetFaceVerification();
  setActionFeedback("กรุณาสแกนหน้าก่อนกดลงเวลาเข้างาน", "");
  renderRecords();
  updateClock();
  if (clockInterval) clearInterval(clockInterval);
  clockInterval = setInterval(updateClock, 1000);
}

function showAuth() {
  stopCamera();
  appView.classList.add("hidden");
  authView.classList.remove("hidden");
  if (clockInterval) {
    clearInterval(clockInterval);
    clockInterval = null;
  }
  loginForm.reset();
  registerForm.reset();
  switchAuthTab("login");
}

tabLogin.addEventListener("click", () => switchAuthTab("login"));
tabRegister.addEventListener("click", () => switchAuthTab("register"));

registerForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const empId = normalizeEmpId(document.getElementById("regEmpId").value);
  const fullName = document.getElementById("regFullName").value.trim();
  const password = document.getElementById("regPassword").value.trim();

  if (!empId || !fullName || !password) {
    setAuthFeedback("กรุณากรอกข้อมูลให้ครบทุกช่อง", "error");
    return;
  }

  const users = getUsers();
  if (users.some((u) => normalizeEmpId(u.empId) === empId)) {
    setAuthFeedback("รหัสพนักงานนี้ถูกใช้งานแล้วในอุปกรณ์นี้", "error");
    return;
  }

  users.push({ empId, fullName, password });
  const saved = saveUsers(users);

  if (!saved) {
    setAuthFeedback("เบราว์เซอร์บล็อกการจัดเก็บข้อมูล (ลองออกจากโหมดไม่ระบุตัวตน)", "error");
    return;
  }

  // สร้างพื้นที่เก็บข้อมูลเฉพาะเมื่อยังไม่มีประวัติเดิม เพื่อไม่ให้เขียนทับของเก่า
  if (localStorage.getItem(getRecordsKey(empId)) === null) {
    saveUserRecords(empId, []);
  }

  setAuthFeedback(`สมัครสมาชิก ${empId} สำเร็จ กรุณาเข้าสู่ระบบ`, "success");
  registerForm.reset();
  setTimeout(() => {
    switchAuthTab("login");
    document.getElementById("loginEmpId").value = empId;
  }, 600);
});

loginForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const empId = normalizeEmpId(document.getElementById("loginEmpId").value);
  const password = document.getElementById("loginPassword").value.trim();

  const users = getUsers();
  const matched = users.find(
    (u) => normalizeEmpId(u.empId) === empId && String(u.password).trim() === password
  );

  if (!matched) {
    const userExists = users.some((u) => normalizeEmpId(u.empId) === empId);
    if (!userExists) {
      setAuthFeedback("ไม่พบรหัสพนักงานนี้ในอุปกรณ์/เบราว์เซอร์นี้ กรุณาสมัครสมาชิกก่อน", "error");
    } else {
      setAuthFeedback("รหัสผ่านไม่ถูกต้อง", "error");
    }
    return;
  }

  const sessionUser = { empId: normalizeEmpId(matched.empId), fullName: matched.fullName };
  setCurrentUser(sessionUser);
  showApp(sessionUser);
});

logoutBtn.addEventListener("click", () => {
  clearCurrentUser();
  showAuth();
});

startCameraBtn.addEventListener("click", startCamera);
captureFaceBtn.addEventListener("click", verifyFaceFromCamera);
stopCameraBtn.addEventListener("click", stopCamera);

checkInBtn.addEventListener("click", () => {
  if (!faceVerifiedForCheckIn) {
    setActionFeedback("ต้องสแกนหน้าให้ผ่านก่อนลงเวลาเข้างาน", "is-error");
    return;
  }
  const now = new Date();
  const timeText = `${formatTimeShort(now)} น.`;
  const late = isLateCheckIn(now);

  addRecord({
    date: formatIsoDate(now),
    type: "เข้างาน",
    detail: `${timeText} (สแกนหน้า)`,
    statusLabel: late ? "มาสาย" : "ปกติ",
    statusClass: late ? "badge-late" : "badge-normal"
  });

  resetFaceVerification();
  setActionFeedback(
    late ? `บันทึกเข้างานแล้ว (${timeText}) — สถานะ: มาสาย` : `บันทึกเข้างานแล้ว (${timeText}) — สถานะ: ปกติ`,
    late ? "is-warning" : "is-success"
  );
});

checkOutBtn.addEventListener("click", () => {
  const now = new Date();
  const timeText = `${formatTimeShort(now)} น.`;
  addRecord({
    date: formatIsoDate(now),
    type: "ออกงาน",
    detail: timeText,
    statusLabel: "ปกติ",
    statusClass: "badge-normal"
  });
  setActionFeedback(`บันทึกออกงานแล้ว (${timeText})`, "is-success");
});

leaveForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const leaveType = document.getElementById("leaveType").value;
  const leaveDate = document.getElementById("leaveDate").value;
  const leaveReason = document.getElementById("leaveReason").value.trim();
  if (!leaveType || !leaveDate || !leaveReason) return;

  addRecord({
    date: leaveDate,
    type: leaveType,
    detail: leaveReason,
    statusLabel: "รออนุมัติ",
    statusClass: "badge-pending"
  });
  setActionFeedback(`ส่งคำขอ${leaveType} วันที่ ${leaveDate} แล้ว`, "is-warning");
  leaveForm.reset();
});

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  installBtn.classList.remove("hidden");
});

installBtn.addEventListener("click", async () => {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  installBtn.classList.add("hidden");
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

const activeUser = getCurrentUser();
if (activeUser && activeUser.empId) {
  showApp(activeUser);
} else {
  showAuth();
}