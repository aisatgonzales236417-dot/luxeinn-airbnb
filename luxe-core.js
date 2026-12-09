/* =========================================================
   LuxeInn — reservation core (availability, validation,
   status workflow, QR verification, check-in, staff access)

   IMPORTANT: this site is static (GitHub Pages), so data is
   saved in the browser's localStorage. Reservations made on a
   guest's phone are NOT visible on the staff's computer until
   a real backend (Firebase / Supabase) is connected.
   ========================================================= */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.LuxeCore = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const config = {
    storageKey: "luxeinn_reservations_v1",
    pinKey: "luxeinn_staff_pin_hash_v1",
    sessionKey: "luxeinn_staff_session_v1",
    lockKey: "luxeinn_staff_lock_v1",
    maxGuests: 10,          // maximum guests per reservation
    maxNights: 30,
    dailyRate: 2100,        // base rate per night (PHP)
    currency: "₱",
    // Nights that are always blocked (e.g. owner use). Clear this list if not needed.
    reservedDates: [
      "2026-12-12", "2026-12-13", "2026-12-24", "2026-12-25",
      "2026-12-31", "2027-01-01", "2027-01-16", "2027-01-17"
    ],
    // SHA-256 of the default staff PIN "LuxeStaff2026". Staff can change it in the dashboard.
    defaultPinHash: "efde5619e4cb115ea28567972fabe63b1b0dca657c38765c75e34eb506265101"
  };

  const STATUS_LABEL = {
    pending: "Pending",
    confirmed: "Confirmed",
    checked_in: "Checked in",
    checked_out: "Checked out",
    rejected: "Rejected",
    cancelled: "Cancelled"
  };
  // Approved workflow: who can move to what.
  const TRANSITIONS = {
    pending: ["confirmed", "rejected", "cancelled"],
    confirmed: ["cancelled"],          // confirmed -> checked_in happens only via recordCheckIn()
    checked_in: ["checked_out"],
    rejected: [], cancelled: [], checked_out: []
  };
  const BLOCKING = ["pending", "confirmed", "checked_in"];

  /* ---------- storage ---------- */
  function memoryStore() {
    const m = {};
    return {
      getItem: k => (k in m ? m[k] : null),
      setItem: (k, v) => { m[k] = String(v); },
      removeItem: k => { delete m[k]; }
    };
  }
  function pick(name) {
    try {
      const s = typeof window !== "undefined" ? window[name] : null;
      if (s) { s.setItem("__t", "1"); s.removeItem("__t"); return s; }
    } catch (e) { /* blocked */ }
    return memoryStore();
  }
  let local = pick("localStorage");
  let session = pick("sessionStorage");
  function useMemoryStorage() { local = memoryStore(); session = memoryStore(); } // for tests

  function load() {
    try {
      const v = JSON.parse(local.getItem(config.storageKey) || "[]");
      return Array.isArray(v) ? v : [];
    } catch (e) { return []; }
  }
  function save(list) { local.setItem(config.storageKey, JSON.stringify(list)); }

  /* ---------- dates (all YYYY-MM-DD strings) ---------- */
  const pad = n => String(n).padStart(2, "0");
  function todayStr(d) {
    d = d || new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }
  function isDateStr(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s || "")) return false;
    const [y, m, d] = s.split("-").map(Number);
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  }
  const toUTC = s => { const [y, m, d] = s.split("-").map(Number); return Date.UTC(y, m - 1, d); };
  function addDays(s, n) {
    const t = new Date(toUTC(s) + n * 864e5);
    return t.getUTCFullYear() + "-" + pad(t.getUTCMonth() + 1) + "-" + pad(t.getUTCDate());
  }
  const nightsBetween = (a, b) => Math.round((toUTC(b) - toUTC(a)) / 864e5);

  /* ---------- availability ---------- */
  const overlaps = (aIn, aOut, bIn, bOut) => aIn < bOut && bIn < aOut;

  function blockingRanges(ignoreRef) {
    const ranges = config.reservedDates.map(d => ({ in: d, out: addDays(d, 1) }));
    load().forEach(r => {
      if (BLOCKING.includes(r.status) && r.ref !== ignoreRef) ranges.push({ in: r.checkIn, out: r.checkOut });
    });
    return ranges;
  }
  // The resort is rented whole, so any overlap with a blocking reservation = not available.
  function isAvailable(checkIn, checkOut, ignoreRef) {
    if (!isDateStr(checkIn) || !isDateStr(checkOut) || checkOut <= checkIn) return false;
    return !blockingRanges(ignoreRef).some(r => overlaps(checkIn, checkOut, r.in, r.out));
  }
  // Set of nights (YYYY-MM-DD) that are blocked — used by the calendar on the home page.
  function blockedDates() {
    const set = new Set();
    blockingRanges().forEach(r => {
      let d = r.in, guard = 0;
      while (d < r.out && guard++ < 400) { set.add(d); d = addDays(d, 1); }
    });
    return set;
  }

  /* ---------- validation ---------- */
  function validate(input, now) {
    now = now || todayStr();
    const e = {};
    const name = String(input.fullName || "").trim();
    const email = String(input.email || "").trim();
    const phone = String(input.phone || "").trim();
    const guests = Number(input.guests);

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

    return { ok: Object.keys(e).length === 0, errors: e };
  }

  /* ---------- reservations ---------- */
  function randomString(len, alphabet) {
    let out = "";
    const c = typeof globalThis !== "undefined" ? globalThis.crypto : null;
    const buf = new Uint32Array(len);
    if (c && c.getRandomValues) c.getRandomValues(buf);
    else for (let i = 0; i < len; i++) buf[i] = Math.floor(Math.random() * 4294967296);
    for (let i = 0; i < len; i++) out += alphabet[buf[i] % alphabet.length];
    return out;
  }
  const REF_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I
  function newRef(list) {
    let ref;
    do { ref = "LX-" + randomString(6, REF_ALPHABET); } while (list.some(r => r.ref === ref));
    return ref;
  }

  function createReservation(input, now) {
    now = now || todayStr();
    const v = validate(input, now);
    if (!v.ok) return { ok: false, code: "invalid", errors: v.errors };
    if (!isAvailable(input.checkIn, input.checkOut))
      return { ok: false, code: "conflict", errors: { checkIn: "Those dates are not available. Please choose different dates." } };

    const list = load();
    const nights = nightsBetween(input.checkIn, input.checkOut);
    const stamp = new Date().toISOString();
    const res = {
      ref: newRef(list),
      token: randomString(12, REF_ALPHABET),
      fullName: String(input.fullName).trim(),
      email: String(input.email).trim().toLowerCase(),
      phone: String(input.phone).trim(),
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      guests: Number(input.guests),
      nights: nights,
      total: nights * config.dailyRate,
      status: "pending",
      createdAt: stamp,
      checkedInAt: null,
      history: [{ status: "pending", at: stamp, by: "customer" }]
    };
    list.push(res);
    save(list);
    return { ok: true, reservation: publicView(res) };
  }

  // What a customer is allowed to see (QR token only once confirmed).
  function publicView(r) {
    const v = Object.assign({}, r);
    delete v.token;
    delete v.history;
    if (r.status === "confirmed" || r.status === "checked_in") v.qr = qrPayload(r);
    return v;
  }
  function lookup(ref, email) {
    const r = load().find(x => x.ref === String(ref || "").trim().toUpperCase());
    if (!r || r.email !== String(email || "").trim().toLowerCase()) return { ok: false };
    return { ok: true, reservation: publicView(r) };
  }

  /* ---------- staff access ---------- */
  async function sha256(text) {
    const c = typeof globalThis !== "undefined" ? globalThis.crypto : null;
    if (!c || !c.subtle) throw new Error("no-subtle");
    const buf = await c.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");
  }
  function isStaff() {
    try {
      const s = JSON.parse(session.getItem(config.sessionKey) || "null");
      return !!s && Date.now() - s.at < 8 * 3600 * 1000;
    } catch (e) { return false; }
  }
  async function signIn(pin) {
    const lock = Number(session.getItem(config.lockKey) || 0);
    if (lock > Date.now()) return { ok: false, error: "Too many attempts. Try again in a minute." };
    let hash;
    try { hash = await sha256(String(pin || "")); }
    catch (e) { return { ok: false, error: "This browser can't verify the PIN. Open the site over HTTPS." }; }
    const expected = local.getItem(config.pinKey) || config.defaultPinHash;
    if (hash === expected) {
      session.setItem(config.sessionKey, JSON.stringify({ at: Date.now() }));
      session.removeItem("luxeinn_fail");
      return { ok: true };
    }
    const fails = Number(session.getItem("luxeinn_fail") || 0) + 1;
    session.setItem("luxeinn_fail", fails);
    if (fails >= 5) { session.setItem(config.lockKey, Date.now() + 60000); session.setItem("luxeinn_fail", 0); }
    return { ok: false, error: "Incorrect PIN." };
  }
  function signOut() { session.removeItem(config.sessionKey); }
  async function changePin(oldPin, newPin) {
    if (!isStaff()) return { ok: false, error: "Not authorized." };
    if (String(newPin || "").length < 6) return { ok: false, error: "New PIN must be at least 6 characters." };
    let oldHash;
    try { oldHash = await sha256(String(oldPin || "")); } catch (e) { return { ok: false, error: "HTTPS required." }; }
    if (oldHash !== (local.getItem(config.pinKey) || config.defaultPinHash)) return { ok: false, error: "Current PIN is incorrect." };
    local.setItem(config.pinKey, await sha256(String(newPin)));
    return { ok: true };
  }

  const DENIED = { ok: false, error: "Not authorized. Please sign in as staff." };

  /* ---------- staff actions ---------- */
  function listAll() { return isStaff() ? load().slice().sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)) : null; }

  function updateStatus(ref, next) {
    if (!isStaff()) return DENIED;
    const list = load();
    const r = list.find(x => x.ref === ref);
    if (!r) return { ok: false, error: "Reservation not found." };
    if (!(TRANSITIONS[r.status] || []).includes(next))
      return { ok: false, error: "Can't change " + STATUS_LABEL[r.status] + " to " + STATUS_LABEL[next] + "." };
    if (next === "confirmed" && !isAvailable(r.checkIn, r.checkOut, r.ref))
      return { ok: false, error: "Dates now conflict with another reservation." };
    r.status = next;
    r.history.push({ status: next, at: new Date().toISOString(), by: "staff" });
    save(list);
    return { ok: true, reservation: r };
  }

  function qrPayload(r) { return "LUXEINN:" + r.ref + ":" + r.token; }

  // Returns full guest details ONLY when the QR is valid. Any problem gives one generic answer.
  function verifyQr(text, now) {
    if (!isStaff()) return DENIED;
    now = now || todayStr();
    const bad = { ok: false, reason: "invalid", error: "Invalid, expired or unknown QR code. No reservation details shown." };
    if (typeof text !== "string") return bad;
    const p = text.trim().split(":");
    if (p.length !== 3 || p[0] !== "LUXEINN") return bad;
    const r = load().find(x => x.ref === p[1].toUpperCase());
    if (!r || r.token !== p[2]) return bad;
    if (!["confirmed", "checked_in"].includes(r.status)) return bad;
    if (now > r.checkOut) return bad;
    return { ok: true, reservation: Object.assign({}, r) };
  }

  function recordCheckIn(ref, now) {
    if (!isStaff()) return DENIED;
    now = now || todayStr();
    const list = load();
    const r = list.find(x => x.ref === ref);
    if (!r) return { ok: false, error: "Reservation not found." };
    if (r.status === "checked_in") return { ok: false, error: "Guest is already checked in." };
    if (r.status !== "confirmed") return { ok: false, error: "Only confirmed reservations can be checked in." };
    if (now < r.checkIn) return { ok: false, error: "Too early: check-in starts on " + r.checkIn + "." };
    if (now > r.checkOut) return { ok: false, error: "This reservation has expired." };
    r.status = "checked_in";
    r.checkedInAt = new Date().toISOString();
    r.history.push({ status: "checked_in", at: r.checkedInAt, by: "staff" });
    save(list);
    return { ok: true, reservation: r };
  }

  /* ---------- helpers ---------- */
  const fmtMoney = n => config.currency + Number(n).toLocaleString("en-PH");
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g,
    c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  return {
    config, STATUS_LABEL, TRANSITIONS,
    todayStr, addDays, nightsBetween, isDateStr,
    isAvailable, blockedDates, validate,
    createReservation, lookup, qrPayload,
    isStaff, signIn, signOut, changePin,
    listAll, updateStatus, verifyQr, recordCheckIn,
    fmtMoney, esc, useMemoryStorage
  };
});
