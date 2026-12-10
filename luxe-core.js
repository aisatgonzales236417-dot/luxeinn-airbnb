/* =========================================================
   LuxeInn — pure reservation logic (no storage, no network).
   Saving/loading is done in luxe-db.js (Firebase Firestore).
   ========================================================= */
export const config = {
  maxGuests: 6,
  maxNights: 30,
  checkInTime: "2:00 PM",   // shown to guests
  checkOutTime: "12:00 PM",
  pendingHours: 24,         // unconfirmed requests are auto-cancelled after this many hours
  dailyRate: 2200,
  // ---- Rates (PHP) ----
  // two   = rate for 1-2 pax
  // group = rate for 3-4 pax
  rates: {
    night: { label: "Per night", two: 2200, group: 2900 },
    day:   { label: "Day use",   two: 2100, group: 2900 }
  },
  // ---- Time rules ----
  dayHours: { min: 8, max: 12 },                  // Day use: 8 to 12 hours
  dayWindow: { open: "08:00", close: "23:00" },   // Day use: starts from 8:00 AM and must end by 11:00 PM
  nightHours: 22,                                 // Per night: 22 hours per night
  defaultCheckIn: "14:00",                        // check-in time if none chosen (2:00 PM -> check-out 12:00 PM)
  extraGuestFee: 500,       // extra fee per person beyond 4 guests
  groupMaxGuests: 4,
  // ---- Payment ----
  resortEmail: "luxeinvilla@gmail.com",   // alert is sent here when a proof of payment is uploaded
  downpaymentPercent: 20,   // % of the total the guest pays first
  paymentNote: "After paying, send the screenshot and your reference code to 0906 272 9071. The staff will confirm your payment.",
  // REPLACE the details below with your real accounts. Guests see them once their booking is Confirmed.
  // "qr": file name of your GCash/Maya QR image in the repo (for example "gcash-qr.png"); leave "" if none.
  paymentMethods: [
    { name: "GCash", account: "Account name: (add yours) · Number: (add yours)", qr: "" },
    { name: "Maya", account: "Account name: (add yours) · Number: (add yours)", qr: "" },
    { name: "Bank transfer", account: "Bank: (add yours) · Account name: (add yours) · Account no.: (add yours)", qr: "" },
    { name: "Cash", account: "Balance, paid on arrival at the resort", qr: "" }
  ],
  currency: "₱",
  // Staff sign in with this Firebase account; the "staff PIN" is its password.
  staffEmail: "staff@luxeinn.app",
  // Nights that are always blocked (owner use, etc.). Clear this list if not needed.
  reservedDates: [
    "2026-12-12", "2026-12-13", "2026-12-24", "2026-12-25",
    "2026-12-31", "2027-01-01", "2027-01-16", "2027-01-17"
  ]
};

export const STATUS_LABEL = {
  pending: "Pending", confirmed: "Confirmed", checked_in: "Checked in",
  checked_out: "Checked out", rejected: "Rejected", cancelled: "Cancelled"
};
export const TRANSITIONS = {
  pending: ["confirmed", "rejected", "cancelled"],
  confirmed: ["cancelled"],          // confirmed -> checked_in only via check-in
  checked_in: ["checked_out"],
  rejected: [], cancelled: [], checked_out: []
};
export const PAYMENT_LABEL = { unpaid: "Unpaid", dp_paid: "Downpayment received", paid: "Fully paid" };
export const downpaymentFor = total => Math.round(Number(total) * config.downpaymentPercent / 100);
export const RELEASES_DATES = ["rejected", "cancelled"]; // statuses that free the dates

/* ---------- dates (YYYY-MM-DD strings) ---------- */
const pad = n => String(n).padStart(2, "0");
export function todayStr(d) {
  d = d || new Date();
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}
export function isDateStr(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || "")) return false;
  const [y, m, d] = s.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}
const toUTC = s => { const [y, m, d] = s.split("-").map(Number); return Date.UTC(y, m - 1, d); };
export function addDays(s, n) {
  const t = new Date(toUTC(s) + n * 864e5);
  return t.getUTCFullYear() + "-" + pad(t.getUTCMonth() + 1) + "-" + pad(t.getUTCDate());
}
export const nightsBetween = (a, b) => Math.round((toUTC(b) - toUTC(a)) / 864e5);
// every night of a stay: check-in date up to (not including) check-out date
export function nightList(checkIn, checkOut) {
  const out = [];
  for (let d = checkIn; d < checkOut && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
}

/* ---------- time helpers (HH:MM, 24-hour) ---------- */
export const timeToMin = t => { const [h, m] = String(t).split(":").map(Number); return h * 60 + m; };
export const minToTime = m => { m = ((m % 1440) + 1440) % 1440; return pad(Math.floor(m / 60)) + ":" + pad(m % 60); };
export function fmtTime(t) {
  if (!/^\d{2}:\d{2}$/.test(t || "")) return t || "";
  const [h, m] = t.split(":").map(Number);
  return ((h % 12) || 12) + ":" + pad(m) + " " + (h < 12 ? "AM" : "PM");
}
// Night: end = start + 22 hours (e.g. 2:00 PM -> 12:00 PM next day). Day use: end = start + chosen hours.
export function endTimeFor(type, start, hours) {
  if (!/^\d{2}:\d{2}$/.test(start || "")) return "";
  return minToTime(timeToMin(start) + (type === "day" ? Number(hours) : config.nightHours) * 60);
}

/* ---------- pricing ---------- */
// stayType: "night" | "day"
// 1-2 pax = rates.two, 3-4 pax = rates.group, 5+ pax = group rate + extraGuestFee per extra person.
// Per night: total = (base + extra) x nights. Day use: always 1 day.
export function priceFor(stayType, guests, checkIn, checkOut) {
  const type = stayType === "day" ? "day" : "night";
  const g = Math.max(1, Number(guests) || 1);
  const rate = config.rates[type];
  const base = g <= 2 ? rate.two : rate.group;
  const extraPax = Math.max(0, g - config.groupMaxGuests);
  const extra = extraPax * config.extraGuestFee;
  let nights = 1;
  if (type === "night" && isDateStr(checkIn) && isDateStr(checkOut) && checkOut > checkIn)
    nights = nightsBetween(checkIn, checkOut);
  const perStay = base + extra;
  return { stayType: type, guests: g, nights, base, extraPax, extra, perStay, total: perStay * nights };
}
export function priceText(p) {
  const unit = fmtMoney(p.base) + (p.extraPax
    ? " + " + p.extraPax + " extra guest" + (p.extraPax > 1 ? "s" : "") + " × " + fmtMoney(config.extraGuestFee) : "");
  return p.stayType === "day"
    ? "Day use: " + unit
    : p.nights + " night" + (p.nights > 1 ? "s" : "") + " × (" + unit + ")";
}

/* ---------- validation ---------- */
export function validate(input, now) {
  now = now || todayStr();
  const e = {};
  const name = String(input.fullName || "").trim();
  const email = String(input.email || "").trim();
  const phone = String(input.phone || "").trim();
  const guests = Number(input.guests);
  const arrival = String(input.arrivalTime || "");

  if (name.length < 2) e.fullName = "Please enter your full name.";
  else if (name.length > 80) e.fullName = "Name is too long (80 characters max).";

  if (!email) e.email = "Email is required.";
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) e.email = "Enter a valid email address.";

  const digits = phone.replace(/[\s\-()+]/g, "");
  if (!phone) e.phone = "Contact number is required.";
  else if (!/^\d{7,15}$/.test(digits)) e.phone = "Enter a valid contact number (7–15 digits).";

  const inOk = isDateStr(input.checkIn), outOk = isDateStr(input.checkOut);
  if (!input.checkIn) e.checkIn = "Check-in date is required.";
  else if (!inOk) e.checkIn = "Enter a valid check-in date.";
  else if (input.checkIn < now) e.checkIn = "Check-in date cannot be in the past.";

  if (!input.checkOut) e.checkOut = "Check-out date is required.";
  else if (!outOk) e.checkOut = "Enter a valid check-out date.";
  else if (inOk && input.checkOut <= input.checkIn) e.checkOut = "Check-out must be after the check-in date.";
  else if (inOk && nightsBetween(input.checkIn, input.checkOut) > config.maxNights)
    e.checkOut = "Maximum stay is " + config.maxNights + " nights.";

  if (!Number.isInteger(guests) || guests < 1) e.guests = "Enter the number of guests (at least 1).";
  else if (guests > config.maxGuests) e.guests = "Maximum of " + config.maxGuests + " guests.";

  if (arrival && !/^([01]\d|2[0-3]):[0-5]\d$/.test(arrival)) e.arrivalTime = "Enter a valid arrival time.";

  if (!config.rates[input.stayType || "night"]) e.stayType = "Choose per night or day use.";

  // Day use: 8-12 hours, start from 8:00 AM, and must end by 11:00 PM
  if (input.stayType === "day") {
    const hrs = Number(input.dayHours);
    const open = config.dayWindow.open, close = config.dayWindow.close;
    if (!Number.isInteger(hrs) || hrs < config.dayHours.min || hrs > config.dayHours.max)
      e.arrivalTime = "Choose " + config.dayHours.min + " to " + config.dayHours.max + " hours.";
    else if (!arrival) e.arrivalTime = "Choose a start time (8:00 AM – 11:00 PM).";
    else if (!e.arrivalTime) {
      if (arrival < open || arrival > close) e.arrivalTime = "Start time must be between 8:00 AM and 11:00 PM.";
      else if (timeToMin(arrival) + hrs * 60 > timeToMin(close))
        e.arrivalTime = "Day use must end by 11:00 PM. Choose an earlier start or fewer hours.";
    }
  }

  return { ok: Object.keys(e).length === 0, errors: e };
}

/* ---------- ids / QR ---------- */
const REF_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I
export function randomString(len, alphabet) {
  alphabet = alphabet || REF_ALPHABET;
  const buf = new Uint32Array(len);
  globalThis.crypto.getRandomValues(buf);
  let out = "";
  for (let i = 0; i < len; i++) out += alphabet[buf[i] % alphabet.length];
  return out;
}
export const newRef = () => "LX-" + randomString(8);
export const newToken = () => randomString(12);
export const qrPayload = r => "LUXEINN:" + r.ref + ":" + r.token;
export function parseQr(text) {
  if (typeof text !== "string") return null;
  const p = text.trim().split(":");
  if (p.length !== 3 || p[0] !== "LUXEINN") return null;
  return { ref: p[1].toUpperCase(), token: p[2] };
}

/* ---------- helpers ---------- */
export const fmtMoney = n => config.currency + Number(n).toLocaleString("en-PH");
export const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g,
  c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
