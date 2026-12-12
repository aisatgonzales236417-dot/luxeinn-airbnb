/* =========================================================
   LuxeInn Staycation — site behaviour
   Edit CONFIG below to change gallery photos and saved reserved dates.
   (Live bookings from the database are merged in by luxe-db.js.)
   ========================================================= */
const CONFIG = {
  contactEmail: "luxeinvilla@gmail.com",

  // Dates that always show as reserved (YYYY-MM-DD). Remove any that are not real bookings.
  reservedDates: [
    "2026-12-12", "2026-12-13", "2026-12-24", "2026-12-25",
    "2026-12-31", "2027-01-01", "2027-01-16", "2027-01-17"
  ],

  gallery: [
    { label: "Adult pool",   image: "Hottt/IMG_20261208_113454_062.webp" },
    { label: "Kiddie pool",  image: "Hottt/IMG_20261208_113716_525(1).webp" },
    { label: "Playground",   image: "Hottt/IMG_20261208_113632_914.webp" },
    { label: "Dining area",  image: "Hottt/IMG_20261208_113849_757.webp" },
    { label: "Kitchen",      image: "Hottt/IMG_20261208_113839_291.webp" },
    { label: "Workspace",    image: "Hottt/IMG_20261208_113813_411.webp" },
    { label: "Bedroom",      image: "Hottt/IMG_20261208_113735_450.webp" },
    { label: "Videoke room", image: "Hottt/IMG_20261208_114007_688.webp" },
    { label: "Garden view",  image: "Hottt/IMG_20261208_113726_668.webp" },
    { label: "Window view",  image: "Hottt/IMG_20261208_113945_645.webp" },
    { label: "Parking area", image: "Hottt/IMG_20261208_113919_372.webp" },
    { label: "Night View",   image: "nightview.jpg" }
    // Add more photos like this: { label: "Name", image: "Hottt/filename.webp" }
  ]
};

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

function closeMenu() {
  navLinks.classList.remove("open");
  navToggle.setAttribute("aria-expanded", "false");
}
navToggle.addEventListener("click", () => {
  const open = navLinks.classList.toggle("open");
  navToggle.setAttribute("aria-expanded", String(open));
});
navLinks.addEventListener("click", e => { if (e.target.closest("a")) closeMenu(); });
document.addEventListener("click", e => { if (!navbar.contains(e.target)) closeMenu(); });
document.addEventListener("keydown", e => { if (e.key === "Escape") closeMenu(); });

/* ---------- Gallery + Lightbox ---------- */
const galleryGrid = $("galleryGrid");
const lightbox = $("lightbox");
const lbImg = $("lbImg");
const lbCaption = $("lbCaption");
let current = 0;
let lastFocus = null;

const photoSrc = item => encodeURI(item.image);

CONFIG.gallery.forEach((item, i) => {
  const tile = document.createElement("button");
  tile.type = "button";
  tile.className = "tile";
  tile.setAttribute("aria-label", `View photo: ${item.label}`);

  const img = document.createElement("img");
  img.src = photoSrc(item);
  img.alt = "";
  img.loading = "lazy";
  img.decoding = "async";

  const label = document.createElement("span");
  label.className = "label";
  label.textContent = `${String(i + 1).padStart(2, "0")} · ${item.label}`;

  tile.append(img, label);
  tile.addEventListener("click", () => openLightbox(i));
  galleryGrid.appendChild(tile);
});

function showSlide(i) {
  const n = CONFIG.gallery.length;
  current = (i + n) % n;
  const item = CONFIG.gallery[current];
  lbImg.src = photoSrc(item);
  lbImg.alt = item.label;
  lbCaption.textContent = `${item.label} — photo ${current + 1} / ${n}`;
  // Preload the neighbours so next/prev feel instant
  [current + 1, current - 1].forEach(k => { new Image().src = photoSrc(CONFIG.gallery[(k + n) % n]); });
}
function openLightbox(i) {
  lastFocus = document.activeElement;
  showSlide(i);
  lightbox.classList.add("open");
  lightbox.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";
  $("lbClose").focus();
}
function closeLightbox() {
  lightbox.classList.remove("open");
  lightbox.setAttribute("aria-hidden", "true");
  document.body.style.overflow = "";
  if (lastFocus && lastFocus.focus) lastFocus.focus();
}
$("lbClose").addEventListener("click", closeLightbox);
$("lbPrev").addEventListener("click", () => showSlide(current - 1));
$("lbNext").addEventListener("click", () => showSlide(current + 1));
lightbox.addEventListener("click", e => { if (e.target === lightbox || e.target === $("lbStage")) closeLightbox(); });
document.addEventListener("keydown", e => {
  if (!lightbox.classList.contains("open")) return;
  if (e.key === "Escape") closeLightbox();
  if (e.key === "ArrowLeft") showSlide(current - 1);
  if (e.key === "ArrowRight") showSlide(current + 1);
});
// Swipe left/right on phones
let touchX = null;
lightbox.addEventListener("touchstart", e => { touchX = e.changedTouches[0].clientX; }, { passive: true });
lightbox.addEventListener("touchend", e => {
  if (touchX === null) return;
  const dx = e.changedTouches[0].clientX - touchX;
  if (Math.abs(dx) > 50) showSlide(current + (dx < 0 ? 1 : -1));
  touchX = null;
}, { passive: true });

/* ---------- Availability calendar ---------- */
const reserved = new Set(CONFIG.reservedDates);
// Called by the database loader in index.html with the live list of reserved dates
window.luxeSetReserved = dates => {
  reserved.clear();
  CONFIG.reservedDates.forEach(d => reserved.add(d));
  dates.forEach(d => reserved.add(d));
  renderCalendar();
};
const calGrid = $("calGrid");
const calTitle = $("calTitle");
const prevBtn = $("prevMonth");
const today = new Date();
today.setHours(0, 0, 0, 0);
const minView = new Date(today.getFullYear(), today.getMonth(), 1);
let view = new Date(minView);

const iso = (y, m, d) =>
  `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

function renderCalendar() {
  const y = view.getFullYear();
  const m = view.getMonth();
  calTitle.textContent = view.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  calGrid.innerHTML = "";
  prevBtn.disabled = view <= minView;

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
    cell.className = `cal-day ${state}` + (date.getTime() === today.getTime() ? " today" : "");
    cell.textContent = d;
    const stateText = state === "booked" ? "Reserved" : state === "past" ? "Past" : "Available";
    cell.title = stateText;
    cell.setAttribute("aria-label", `${date.toLocaleDateString("en-US", { month: "long", day: "numeric" })}: ${stateText}`);
    calGrid.appendChild(cell);
  }
}
prevBtn.addEventListener("click", () => {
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

/* ---------- Contact form: sends the message to the resort's email (EmailJS) ---------- */
// If sending is not possible, the visitor's email app opens with the message filled in instead.
$("contactForm").addEventListener("submit", async e => {
  e.preventDefault();
  const form = $("contactForm");
  const status = $("formStatus");
  const btn = form.querySelector('button[type="submit"]');

  // Hidden "website" field: real visitors never fill it in, spam bots do.
  const trap = $("cWebsite");
  if (trap && trap.value) return;

  const name = $("cName").value.trim();
  const email = $("cEmail").value.trim();
  const msg = $("cMsg").value.trim();
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

  if (!name || !emailOk || !msg) {
    status.className = "form-status err";
    status.textContent = "Please fill in your name, a valid email and a message.";
    return;
  }

  // One message per minute from the same browser.
  try {
    const last = Number(sessionStorage.getItem("luxeInquiryAt") || 0);
    if (Date.now() - last < 60000) {
      status.className = "form-status err";
      status.textContent = "Your message was just sent. Please wait a minute before sending another one.";
      return;
    }
  } catch (err) { /* storage unavailable, skip the limit */ }

  const openEmailApp = () => {
    const subject = encodeURIComponent(`Inquiry from ${name} — LuxeInn Staycation`);
    const body = encodeURIComponent(`${msg}\n\nName: ${name}\nEmail: ${email}`);
    window.location.href = `mailto:${CONFIG.contactEmail}?subject=${subject}&body=${body}`;
  };

  if (typeof window.luxeSendInquiry !== "function") {
    status.className = "form-status ok";
    status.textContent = "Opening your email app… If nothing opens, message us on Messenger or call 0906 272 9071.";
    openEmailApp();
    return;
  }

  btn.disabled = true;
  status.className = "form-status";
  status.textContent = "Sending your message…";
  let sent = false;
  try { sent = await window.luxeSendInquiry({ name, email, message: msg }); } catch (err) { sent = false; }
  btn.disabled = false;

  if (sent) {
    try { sessionStorage.setItem("luxeInquiryAt", String(Date.now())); } catch (err) { /* ignore */ }
    form.reset();
    status.className = "form-status ok";
    status.textContent = "Thank you! Your message was sent. We will reply to " + email + " soon.";
  } else {
    status.className = "form-status err";
    status.textContent = "We could not send your message. Please message us on Messenger or call 0906 272 9071.";
  }
});

/* ---------- Footer year ---------- */
$("year").textContent = new Date().getFullYear();
