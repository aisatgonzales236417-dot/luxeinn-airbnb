/* =========================================================
   Azure Hollow Private Resort — sample landing page script
   ---------------------------------------------------------
   EDIT THE CONFIG BELOW to match your own resort.

   README: using real photos in the gallery
   Add an `image` field to any item in CONFIG.gallery, e.g.
     { label: "Swimming pool", image: "images/pool.jpg", ... }
   Tiles and the lightbox will use the photo automatically.
   ========================================================= */

const CONFIG = {
  dailyRate: 2100,      // base price per day (PHP)
  includedGuests: 2,    // guests covered by the base price
  extraGuestFee: 2900,    // per extra guest, per day
  halfPaymentRate: 0.5,  // share paid up front
  currency: "₱",

  // Dates that show as "Reserved" (YYYY-MM-DD). Replace with your real bookings.
  reservedDates: [
    "2026-12-12", "2026-12-13", "2026-12-24", "2026-12-25",
    "2026-12-31", "2027-01-01", "2027-01-16", "2027-01-17"
  ],

  // Gallery tiles: gradient + emoji placeholders. Add `image: "path.jpg"` for real photos.
  gallery: [
    { label: "Adult pool",        emoji: "🏊", image: ["Hottt/IMG_20261208_113454_062.webp"] },
    { label: "Kiddie pool",       emoji: "🛟", image: ["Hottt/IMG_20261208_113716_525(1).webp"] },
    { label: "Play Ground",     emoji: "🎉", image: ["Hottt/IMG_20261208_113632_914.webp"] },
    { label: "Dining area",       emoji: "🍽️", image: ["Hottt/IMG_20261208_113849_757.webp"] },
    { label: "Kitchen",           emoji: "🍳", image: ["Hottt/IMG_20261208_113839_291.webp"] },
    { label: "Workspace",  emoji: "🎱", image: ["Hottt/IMG_20261208_113813_411.webp"] },
    { label: "Bedroom",           emoji: "🛏️", image: ["Hottt/IMG_20261208_113735_450.webp"] },
    { label: "Videoke room",      emoji: "🎤", image: ["Hottt/IMG_20261208_114007_688.webp"] },
    { label: "Garden view",       emoji: "🌴", image: ["Hottt/IMG_20261208_113726_668.webp"] },
    { label: "Window view",   emoji: "♨️", image: ["Hottt/IMG_20261208_113945_645.webp"] },
    { label: "Parking area",      emoji: "🚗", image: ["Hottt/IMG_20261208_113919_372.webp"] },
    { label: "Evening lights",    emoji: "🌙", colors: ["#2c3e7a", "#101a3f"] }
  ]
};

const fmt = n => CONFIG.currency + Number(n).toLocaleString("en-PH");
const $ = id => document.getElementById(id);

/* ---------- Navbar ---------- */
const navbar = $("navbar");
const navToggle = $("navToggle");
const navLinks = $("navLinks");

function onScroll() {
  navbar.classList.toggle("scrolled", window.scrollY > 40);
}
window.addEventListener("scroll", onScroll, { passive: true });
onScroll();

navToggle.addEventListener("click", () => {
  const open = navLinks.classList.toggle("open");
  navToggle.setAttribute("aria-expanded", String(open));
});
navLinks.addEventListener("click", e => {
  if (e.target.closest("a")) {
    navLinks.classList.remove("open");
    navToggle.setAttribute("aria-expanded", "false");
  }
});

/* ---------- Gallery + Lightbox ---------- */
const galleryGrid = $("galleryGrid");
const lightbox = $("lightbox");
const lbStage = $("lbStage");
const lbCaption = $("lbCaption");
let current = 0;

function paint(el, item) {
  if (item.image) {
    el.style.background = `center / cover no-repeat url("${item.image}")`;
  } else {
    el.style.background = `linear-gradient(145deg, ${item.colors[0]}, ${item.colors[1]})`;
  }
}

CONFIG.gallery.forEach((item, i) => {
  const tile = document.createElement("button");
  tile.type = "button";
  tile.className = "tile";
  tile.setAttribute("aria-label", `View ${item.label}`);
  paint(tile, item);
  tile.innerHTML =
    (item.image ? "" : `<span class="emoji">${item.emoji}</span>`) +
    `<span class="label">${String(i + 1).padStart(2, "0")} · ${item.label}</span>`;
  tile.addEventListener("click", () => openLightbox(i));
  galleryGrid.appendChild(tile);
});

function showSlide(i) {
  const n = CONFIG.gallery.length;
  current = (i + n) % n;
  const item = CONFIG.gallery[current];
  paint(lbStage, item);
  lbStage.textContent = item.image ? "" : item.emoji;
  lbCaption.textContent = `${item.label} — photo ${current + 1} / ${n}`;
}
function openLightbox(i) {
  showSlide(i);
  lightbox.classList.add("open");
  lightbox.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";
}
function closeLightbox() {
  lightbox.classList.remove("open");
  lightbox.setAttribute("aria-hidden", "true");
  document.body.style.overflow = "";
}
$("lbClose").addEventListener("click", closeLightbox);
$("lbPrev").addEventListener("click", () => showSlide(current - 1));
$("lbNext").addEventListener("click", () => showSlide(current + 1));
lightbox.addEventListener("click", e => { if (e.target === lightbox) closeLightbox(); });
document.addEventListener("keydown", e => {
  if (!lightbox.classList.contains("open")) return;
  if (e.key === "Escape") closeLightbox();
  if (e.key === "ArrowLeft") showSlide(current - 1);
  if (e.key === "ArrowRight") showSlide(current + 1);
});

/* ---------- Availability calendar ---------- */
const reserved = new Set(CONFIG.reservedDates);
const calGrid = $("calGrid");
const calTitle = $("calTitle");
const today = new Date();
today.setHours(0, 0, 0, 0);
let view = new Date(today.getFullYear(), today.getMonth(), 1);

const iso = (y, m, d) =>
  `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

function renderCalendar() {
  const y = view.getFullYear();
  const m = view.getMonth();
  calTitle.textContent = view.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  calGrid.innerHTML = "";

  const firstDow = new Date(y, m, 1).getDay();
  const daysInMonth = new Date(y, m + 1, 0).getDate();

  for (let i = 0; i < firstDow; i++) {
    const blank = document.createElement("div");
    blank.className = "cal-day blank";
    calGrid.appendChild(blank);
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const cell = document.createElement("div");
    const date = new Date(y, m, d);
    let state = "free";
    if (date < today) state = "past";
    else if (reserved.has(iso(y, m, d))) state = "booked";
    cell.className = `cal-day ${state}`;
    cell.textContent = d;
    cell.title = state === "booked" ? "Reserved" : state === "past" ? "Past" : "Available";
    calGrid.appendChild(cell);
  }
}
$("prevMonth").addEventListener("click", () => {
  const minView = new Date(today.getFullYear(), today.getMonth(), 1);
  const prev = new Date(view.getFullYear(), view.getMonth() - 1, 1);
  if (prev >= minView) { view = prev; renderCalendar(); }
});
$("nextMonth").addEventListener("click", () => {
  view = new Date(view.getFullYear(), view.getMonth() + 1, 1);
  renderCalendar();
});
renderCalendar();

/* ---------- FAQ: only one open at a time ---------- */
const faqItems = document.querySelectorAll("#faqList details");
faqItems.forEach(item => {
  item.addEventListener("toggle", () => {
    if (item.open) faqItems.forEach(o => { if (o !== item) o.open = false; });
  });
});

/* ---------- Contact form (demo only: nothing is sent) ---------- */
$("contactForm").addEventListener("submit", e => {
  e.preventDefault();
  const status = $("formStatus");
  const name = $("cName").value.trim();
  const email = $("cEmail").value.trim();
  const msg = $("cMsg").value.trim();
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

  if (!name || !emailOk || !msg) {
    status.className = "form-status err";
    status.textContent = "Please fill in your name, a valid email and a message.";
    return;
  }
  // TODO: connect this to your backend, Formspree, EmailJS, etc.
  status.className = "form-status ok";
  status.textContent = "Thanks! (Demo only — connect this form to your own backend to receive inquiries.)";
  e.target.reset();
});

/* ---------- Footer year ---------- */
$("year").textContent = new Date().getFullYear();

function logout() {
  let confirmLogout = confirm("Are you sure you want to logout?");
  if (confirmLogout) {
    window.location.href = "login.html";
  }
}





