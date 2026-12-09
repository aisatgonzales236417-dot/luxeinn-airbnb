/* =========================================================
   LuxeInn login / register (DEMO ONLY)
   ---------------------------------------------------------
   Walang server dito. Ang mga account ay naka-save sa browser
   ng bumibisita (localStorage), kaya hindi ito tunay na security.
   Para sa totoong login, kailangan ng backend (Firebase, Supabase, atbp.).
   ========================================================= */

const SESSION_KEY = "loggedInUser";   // key na binabasa ng index.html
const USERS_KEY = "luxeinnUsers";     // listahan ng mga na-register
const AFTER_LOGIN = "index.html";     // saan pupunta pagkatapos mag-login

const $ = id => document.getElementById(id);
const form = $("loginForm");
let mode = "login"; // "login" | "register"

/* ---------- storage helpers ---------- */
function getUsers() {
  try { return JSON.parse(localStorage.getItem(USERS_KEY)) || {}; }
  catch (e) { return {}; }
}
function saveUsers(users) {
  localStorage.setItem(USERS_KEY, JSON.stringify(users));
}

// Hindi sine-save ang mismong password; hash lang.
async function hash(text) {
  if (window.crypto && crypto.subtle) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");
  }
  let h = 0; // fallback kung walang crypto.subtle
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
  return "f" + h;
}

/* ---------- UI helpers ---------- */
function setError(inputId, errId, text) {
  $(errId).textContent = text;
  $(inputId).classList.toggle("invalid", Boolean(text));
}
function clearErrors() {
  setError("username", "usernameError", "");
  setError("password", "passwordError", "");
  setError("confirm", "confirmError", "");
  setMessage("", "");
}
function setMessage(text, type) {
  const el = $("formMessage");
  el.textContent = text;
  el.className = "message" + (type ? " " + type : "");
}

function setMode(next) {
  mode = next;
  const reg = mode === "register";
  $("formTitle").textContent = reg ? "Create Account" : "Welcome Back";
  $("formSubtitle").textContent = reg ? "Sign up to book your stay" : "Please log in to your account";
  $("submitBtn").textContent = reg ? "Register" : "Log In";
  $("switchText").textContent = reg ? "May account na?" : "Wala pang account?";
  $("switchLink").textContent = reg ? "Mag-log in" : "Mag-register";
  $("confirmField").hidden = !reg;
  $("rememberRow").hidden = reg;
  $("password").autocomplete = reg ? "new-password" : "current-password";
  form.reset();
  clearErrors();
}

/* ---------- events ---------- */
$("switchLink").addEventListener("click", e => {
  e.preventDefault();
  setMode(mode === "login" ? "register" : "login");
});

$("togglePassword").addEventListener("click", () => {
  const pw = $("password");
  const show = pw.type === "password";
  pw.type = show ? "text" : "password";
  $("confirm").type = pw.type;
  $("togglePassword").textContent = show ? "Hide" : "Show";
  $("togglePassword").setAttribute("aria-label", show ? "Hide password" : "Show password");
});

form.addEventListener("submit", async e => {
  e.preventDefault();
  clearErrors();

  const username = $("username").value.trim();
  const password = $("password").value;
  const confirm = $("confirm").value;
  let ok = true;

  if (!/^[A-Za-z0-9_.]{3,30}$/.test(username)) {
    setError("username", "usernameError", "3-30 characters: letters, numbers, _ or . only.");
    ok = false;
  }
  if (password.length < 6) {
    setError("password", "passwordError", "Password must be at least 6 characters.");
    ok = false;
  }
  if (mode === "register" && password !== confirm) {
    setError("confirm", "confirmError", "Passwords do not match.");
    ok = false;
  }
  if (!ok) return;

  const users = getUsers();
  const key = username.toLowerCase();
  const pwHash = await hash(password);

  if (mode === "register") {
    if (users[key]) {
      setError("username", "usernameError", "Username is already taken.");
      return;
    }
    users[key] = { name: username, pw: pwHash };
    saveUsers(users);
    setMode("login");
    $("username").value = username;
    setMessage("Account created! You can log in now.", "ok");
    return;
  }

  // login
  if (!users[key] || users[key].pw !== pwHash) {
    setMessage("Incorrect username or password.", "err");
    return;
  }

  try {
    localStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(SESSION_KEY);
    // Remember me: nananatili kahit isara ang browser. Kung hindi, hanggang mag-close lang ng tab.
    (($("remember").checked) ? localStorage : sessionStorage).setItem(SESSION_KEY, users[key].name);
  } catch (err) {
    setMessage("Can't save your login in this browser.", "err");
    return;
  }

  setMessage("Logged in! Redirecting…", "ok");
  window.location.replace(AFTER_LOGIN);
});
