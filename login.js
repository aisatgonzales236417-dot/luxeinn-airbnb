/* =========================================================
   LuxeInn login / register gamit ang Firebase Authentication
   (Email + Password)
   ========================================================= */
import { auth } from "./firebase-config.js";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";

// Kung galing sa Book Now (login.html?next=luxeinn_booking.html), doon babalik pagkatapos mag-login.
// Tinatanggap lang ang simpleng pangalan ng .html file sa parehong site (para hindi magamit sa panloloko).
const nextParam = new URLSearchParams(window.location.search).get("next");
const NEXT = /^[A-Za-z0-9_-]+\.html$/.test(nextParam || "") ? nextParam : null;
const AFTER_LOGIN = NEXT || "index.html"; // saan pupunta pagkatapos mag-login

const $ = id => document.getElementById(id);
const form = $("loginForm");
let mode = "login"; // "login" | "register"

/* ---------- UI helpers ---------- */
function setError(inputId, errId, text) {
  $(errId).textContent = text;
  $(inputId).classList.toggle("invalid", Boolean(text));
}
function clearErrors() {
  setError("email", "emailError", "");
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

// Isalin ang error code ng Firebase sa malinaw na mensahe
function friendlyError(code) {
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return { field: null, text: "Incorrect email or password." };
    case "auth/invalid-email":
      return { field: "email", text: "Please enter a valid email address." };
    case "auth/email-already-in-use":
      return { field: "email", text: "This email is already registered. Try logging in." };
    case "auth/weak-password":
      return { field: "password", text: "Password must be at least 6 characters." };
    case "auth/too-many-requests":
      return { field: null, text: "Too many attempts. Please try again in a few minutes." };
    case "auth/network-request-failed":
      return { field: null, text: "No internet connection. Please try again." };
    case "auth/operation-not-allowed":
      return { field: null, text: "Email/Password sign-in is not enabled yet in Firebase." };
    case "auth/unauthorized-domain":
      return { field: null, text: "This website's domain is not authorized in Firebase yet." };
    default:
      return { field: null, text: "Something went wrong. Please try again." };
  }
}

if (NEXT) setMessage("Please log in or register to book your stay.", "");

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

  const email = $("email").value.trim();
  const password = $("password").value;
  const confirm = $("confirm").value;
  let ok = true;

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    setError("email", "emailError", "Please enter a valid email address.");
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

  const btn = $("submitBtn");
  btn.disabled = true;
  setMessage(mode === "register" ? "Creating your account…" : "Logging in…", "");

  try {
    // Remember me: nananatili ang login kahit isara ang browser. Kung hindi, hanggang sa pagsara ng tab lang.
    const remember = mode === "register" ? true : $("remember").checked;
    await setPersistence(auth, remember ? browserLocalPersistence : browserSessionPersistence);

    if (mode === "register") {
      await createUserWithEmailAndPassword(auth, email, password);
    } else {
      await signInWithEmailAndPassword(auth, email, password);
    }

    setMessage(mode === "register" ? "Account created! Redirecting…" : "Logged in! Redirecting…", "ok");
    window.location.replace(AFTER_LOGIN);
  } catch (err) {
    const { field, text } = friendlyError(err.code);
    if (field === "email") setError("email", "emailError", text);
    else if (field === "password") setError("password", "passwordError", text);
    else setMessage(text, "err");
    btn.disabled = false;
  }
});
