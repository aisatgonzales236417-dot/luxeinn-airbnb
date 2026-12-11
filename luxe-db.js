/* =========================================================
   LuxeInn — Firestore layer (secure version)

   Collections
     reservations/{ref}   BUONG reservation. Staff lang ang nakakabasa.
     guest/{token}        kopya para sa bisita. Ang ID ay SECRET token, kaya
                          ang bisita lang na may code ang makakabukas nito.
                          (walang phone, walang history)
     blocked/{YYYY-MM-DD} isang doc kada reserved na gabi (public, para sa calendar)

   Ang "reference code" ng bisita ay  LX-XXXXXXXX-YYYYYYYYYYYY
   (ref + secret token). Ang maikling ref (LX-XXXXXXXX) ay hindi na sapat
   para makabasa ng kahit ano.
   ========================================================= */
import { auth, db } from "./firebase.js";
import {
  signInWithEmailAndPassword, signOut as fbSignOut, onAuthStateChanged,
  EmailAuthProvider, reauthenticateWithCredential, updatePassword,
  sendSignInLinkToEmail, isSignInWithEmailLink, signInWithEmailLink
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  collection, doc, getDoc, getDocs, runTransaction, onSnapshot, updateDoc, setDoc, deleteField
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import * as C from "./luxe-core.js";

const NOT_STAFF = { ok: false, error: "Not authorized. Please sign in as staff." };
const fbMessage = e => {
  const c = e && e.code || "";
  if (c === "permission-denied") return "Not allowed by the database rules. Check the Firestore rules.";
  if (c === "unavailable" || c === "auth/network-request-failed") return "No internet connection. Please try again.";
  return "Something went wrong. Please try again.";
};

/* ---------- codes ---------- */
const CODE_RE = /^(LX-[A-Z0-9]{4,12})-([A-Z0-9]{8,24})$/;
// "LX-ABCD2345-K7Q9M2XW4P3R" -> { ref: "LX-ABCD2345", token: "K7Q9M2XW4P3R" }
export function parseCode(raw) {
  const m = CODE_RE.exec(String(raw || "").trim().toUpperCase());
  return m ? { ref: m[1], token: m[2] } : null;
}
const guestRef = token => doc(db, "guest", token);

// Fields na nasa kopya ng bisita (walang phone, token, history).
const GUEST_KEYS = ["ref", "fullName", "email", "stayType", "checkIn", "checkOut", "guests",
  "arrivalTime", "endTime", "durationHours", "nights", "baseRate", "extraPax", "extraAmount",
  "total", "downpayment", "paymentStatus", "status"];
const guestData = r => {
  const g = {};
  GUEST_KEYS.forEach(k => { if (r[k] !== undefined) g[k] = r[k]; });
  return g;
};
// Isinusulat ng staff ang kopya ng bisita kasabay ng bawat pagbabago.
const mirror = (tx, r) => { if (r.token) tx.set(guestRef(r.token), guestData(r), { merge: true }); };

/* ---------- availability ---------- */
export async function blockedDates() {
  const set = new Set(C.config.reservedDates);
  const snap = await getDocs(collection(db, "blocked"));
  snap.forEach(d => set.add(d.id));
  return set;
}
// Live updates: calls cb(Set of blocked nights) now and every time anyone books/cancels.
export function watchBlocked(cb, errCb) {
  const base = C.config.reservedDates;
  return onSnapshot(collection(db, "blocked"), snap => {
    const set = new Set(base);
    snap.forEach(d => set.add(d.id));
    cb(set);
  }, errCb || (() => {}));
}
export async function isAvailable(checkIn, checkOut) {
  if (!C.isDateStr(checkIn) || !C.isDateStr(checkOut) || checkOut <= checkIn) return false;
  const set = await blockedDates();
  return !C.nightList(checkIn, checkOut).some(n => set.has(n));
}

/* ---------- guest ---------- */
// g: guest doc (o reservation), token: ang secret token. Ito lang ang nakikita ng bisita.
export function publicView(g, token) {
  const v = {};
  GUEST_KEYS.forEach(k => { if (g[k] !== undefined) v[k] = g[k]; });
  v.code = g.ref + "-" + token;
  v.proofUploaded = !!g.proofImage;
  v.emailVerified = !!g.emailVerified;
  if (g.status === "confirmed" || g.status === "checked_in") v.qr = C.qrPayload({ ref: g.ref, token });
  return v;
}

export async function createReservation(input) {
  // Stay type: "night" (default) or "day". Day use = 1 day only (check-out is check-in + 1 for blocking).
  input = Object.assign({}, input, { stayType: input.stayType === "day" ? "day" : "night" });
  if (input.stayType === "day" && C.isDateStr(input.checkIn)) input.checkOut = C.addDays(input.checkIn, 1);

  const v = C.validate(input);
  if (!v.ok) return { ok: false, code: "invalid", errors: v.errors };
  const nights = C.nightList(input.checkIn, input.checkOut);
  const owner = new Set(C.config.reservedDates);
  if (nights.some(n => owner.has(n)))
    return { ok: false, code: "conflict", errors: { checkIn: "Those dates are not available. Please choose different dates." } };

  const ref = C.newRef();
  const now = new Date().toISOString();
  const price = C.priceFor(input.stayType, input.guests, input.checkIn, input.checkOut);
  const startTime = String(input.arrivalTime || "") || (input.stayType === "night" ? C.config.defaultCheckIn : "");
  const endTime = C.endTimeFor(input.stayType, startTime, input.dayHours);
  const durationHours = input.stayType === "day" ? Number(input.dayHours) : C.config.nightHours;
  const res = {
    ref, token: C.newToken(),
    fullName: String(input.fullName).trim(),
    email: String(input.email).trim().toLowerCase(),
    phone: String(input.phone).trim(),
    checkIn: input.checkIn, checkOut: input.checkOut,
    guests: Number(input.guests), arrivalTime: String(input.arrivalTime || ""), nights: nights.length,
    durationHours, endTime,
    stayType: price.stayType, baseRate: price.base, extraPax: price.extraPax, extraAmount: price.extra,
    total: price.total,
    downpayment: C.downpaymentFor(price.total),
    paymentStatus: "unpaid",
    status: "pending", createdAt: now, checkedInAt: null,
    history: [{ status: "pending", at: now, by: "customer" }]
  };
  try {
    await runTransaction(db, async tx => {
      for (const n of nights) {
        if ((await tx.get(doc(db, "blocked", n))).exists()) throw new Error("CONFLICT");
      }
      nights.forEach(n => tx.set(doc(db, "blocked", n), { ref }));
      tx.set(doc(db, "reservations", ref), res);
      tx.set(guestRef(res.token), guestData(res));
    });
  } catch (e) {
    if (e && e.message === "CONFLICT")
      return { ok: false, code: "conflict", errors: { checkIn: "Sorry, those dates were just taken. Please choose different dates." } };
    return { ok: false, code: "error", errors: {}, error: fbMessage(e) };
  }
  return { ok: true, reservation: publicView(res, res.token) };
}

// code = buong reference code (LX-XXXXXXXX-YYYYYYYYYYYY), email = email na ginamit sa booking
export async function lookup(code, email) {
  const p = parseCode(code);
  if (!p) return { ok: false };
  try {
    const s = await getDoc(guestRef(p.token));
    if (!s.exists()) return { ok: false };
    const g = s.data();
    if (g.ref !== p.ref || g.email !== String(email || "").trim().toLowerCase()) return { ok: false };
    return { ok: true, reservation: publicView(g, p.token) };
  } catch (e) { return { ok: false, error: fbMessage(e) }; }
}

/* ---------- email verification (Firebase Auth email link) ----------
   1. Pagkatapos mag-book, pinapadala ng Firebase ang link sa email ng bisita.
   2. Kapag na-click ng bisita ang link, bumabalik siya sa reserve.html at
      nagiging "emailVerified: true" ang guest doc niya. Hindi ito mapepeke dahil
      sinusuri ng Firestore rules na ang email sa Firebase login ay tugma at verified.
   3. Nakikita ng staff sa dashboard kung verified na ang email. */
export async function sendVerifyEmail(code, email) {
  const p = parseCode(code);
  if (!p) return { ok: false };
  try {
    const url = new URL("reserve.html", window.location.href);
    url.searchParams.set("code", code);
    url.searchParams.set("verify", "1");
    url.hash = "track";
    await sendSignInLinkToEmail(auth, String(email || "").trim().toLowerCase(), { url: url.href, handleCodeInApp: true });
    return { ok: true };
  } catch (e) {
    console.warn("Verification email failed", e && e.code);
    return { ok: false, error: "Could not send the verification email." };
  }
}

// Tinatawag pagbukas ng reserve.html. Kapag galing sa email link, tinatapos ang verification.
export async function completeVerification() {
  if (!isSignInWithEmailLink(auth, window.location.href)) return { handled: false };
  const p = parseCode(new URLSearchParams(window.location.search).get("code"));
  if (!p) return { handled: true, ok: false, error: "This verification link is not valid." };
  try {
    const g = await getDoc(guestRef(p.token));
    if (!g.exists()) return { handled: true, ok: false, error: "We couldn't find that reservation." };
    await signInWithEmailLink(auth, g.data().email, window.location.href);
    await updateDoc(guestRef(p.token), { emailVerified: true });
    await fbSignOut(auth);
    return { handled: true, ok: true };
  } catch (e) {
    return { handled: true, ok: false, error: "This verification link is invalid or has expired. Please make a new reservation request or contact the resort." };
  }
}

/* ---------- staff access (Firebase Auth: staff email + PIN as password) ---------- */
export function onStaffChange(cb) {
  return onAuthStateChanged(auth, u => cb(!!u && u.email === C.config.staffEmail));
}
export async function signIn(pin) {
  pin = String(pin || "");
  if (pin.length < 6) return { ok: false, error: "Incorrect PIN." };
  try {
    await signInWithEmailAndPassword(auth, C.config.staffEmail, pin);
    return { ok: true };
  } catch (e) {
    const c = e.code || "";
    if (c === "auth/too-many-requests") return { ok: false, error: "Too many attempts. Try again in a few minutes." };
    if (c === "auth/operation-not-allowed") return { ok: false, error: "Email/Password sign-in is not enabled in Firebase yet." };
    if (c === "auth/network-request-failed") return { ok: false, error: "No internet connection." };
    if (c === "auth/unauthorized-domain") return { ok: false, error: "This website's domain is not authorized in Firebase yet." };
    return { ok: false, error: "Incorrect PIN." };
  }
}
export const signOut = () => fbSignOut(auth);
const isStaff = () => !!auth.currentUser && auth.currentUser.email === C.config.staffEmail;

export async function changePin(oldPin, newPin) {
  if (!isStaff()) return NOT_STAFF;
  if (String(newPin || "").length < 12) return { ok: false, error: "New PIN must be at least 12 characters." };
  try {
    await reauthenticateWithCredential(auth.currentUser, EmailAuthProvider.credential(C.config.staffEmail, String(oldPin || "")));
    await updatePassword(auth.currentUser, String(newPin));
    return { ok: true };
  } catch (e) {
    if (e.code === "auth/too-many-requests") return { ok: false, error: "Too many attempts. Try again later." };
    if (e.code === "auth/invalid-credential" || e.code === "auth/wrong-password") return { ok: false, error: "Current PIN is incorrect." };
    return { ok: false, error: fbMessage(e) };
  }
}

/* ---------- staff actions ---------- */
export async function listAll() {
  if (!isStaff()) return null;
  const snap = await getDocs(collection(db, "reservations"));
  return snap.docs.map(d => d.data()).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

// Live list for the staff dashboard. Isinasama ang proof of payment galing sa guest docs.
// Awtomatikong ginagawa rin dito ang guest doc ng mga lumang reservation na wala pa nito.
export function watchAll(cb, errCb) {
  if (!isStaff()) return () => {};
  let resList = null, guests = null;
  const filled = new Set();
  const emit = () => {
    if (!resList || !guests) return;
    resList.forEach(r => {
      if (r.token && !guests.has(r.token) && !filled.has(r.token)) {
        filled.add(r.token);
        setDoc(guestRef(r.token), guestData(r)).catch(() => filled.delete(r.token));
      }
    });
    cb(resList.map(r => {
      const g = guests.get(r.token) || {};
      return Object.assign({}, r, {
        proofImage: g.proofImage !== undefined ? g.proofImage : r.proofImage,
        proofAt: g.proofAt !== undefined ? g.proofAt : r.proofAt,
        proofRejected: g.proofRejected || r.proofRejected,
        proofRejectReason: g.proofRejectReason || r.proofRejectReason,
        emailVerified: !!g.emailVerified,
        // Palatandaan lang sa dashboard (sa tabi ng phone). Hindi ito sinusulat pabalik sa database.
        phone: r.phone + (g.emailVerified ? "  ·  ✓ email verified" : "  ·  ✗ email not verified")
      });
    }).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)));
  };
  const fail = errCb || (() => {});
  const u1 = onSnapshot(collection(db, "reservations"), s => { resList = s.docs.map(d => d.data()); emit(); }, fail);
  const u2 = onSnapshot(collection(db, "guest"), s => { guests = new Map(s.docs.map(d => [d.id, d.data()])); emit(); }, fail);
  return () => { u1(); u2(); };
}

// Cancels pending requests that nobody confirmed in time (frees their dates).
export async function expireStale(list) {
  if (!isStaff()) return 0;
  const limit = Date.now() - C.config.pendingHours * 3600 * 1000;
  const stale = list.filter(r => r.status === "pending" && Date.parse(r.createdAt) < limit);
  for (const r of stale) await updateStatus(r.ref, "cancelled", "system");
  return stale.length;
}

export async function updateStatus(ref, next, by) {
  if (!isStaff()) return NOT_STAFF;
  try {
    let out;
    await runTransaction(db, async tx => {
      const rr = doc(db, "reservations", ref);
      const s = await tx.get(rr);
      if (!s.exists()) { out = { ok: false, error: "Reservation not found." }; return; }
      const r = s.data();
      if (!(C.TRANSITIONS[r.status] || []).includes(next)) {
        out = { ok: false, error: "Can't change " + C.STATUS_LABEL[r.status] + " to " + C.STATUS_LABEL[next] + "." }; return;
      }
      const nights = C.nightList(r.checkIn, r.checkOut);
      let toFree = [];
      if (C.RELEASES_DATES.includes(next)) {
        for (const n of nights) {
          const b = await tx.get(doc(db, "blocked", n));
          if (b.exists() && b.data().ref === ref) toFree.push(n);
        }
      }
      r.status = next;
      r.history = (r.history || []).concat([{ status: next, at: new Date().toISOString(), by: by || "staff" }]);
      tx.set(rr, r);
      mirror(tx, r);
      toFree.forEach(n => tx.delete(doc(db, "blocked", n)));
      out = { ok: true, reservation: r };
    });
    return out;
  } catch (e) { return { ok: false, error: fbMessage(e) }; }
}

export async function verifyQr(text, now) {
  if (!isStaff()) return NOT_STAFF;
  now = now || C.todayStr();
  const bad = { ok: false, reason: "invalid", error: "Invalid, expired or unknown QR code. No reservation details shown." };
  // Tinatanggap: buong QR text (LUXEINN:LX-XXXXXXXX:token), buong code (LX-XXXXXXXX-token), o maikling ref (LX-XXXXXXXX).
  const raw = String(text || "").trim();
  let q = C.parseQr(raw) || parseCode(raw);
  if (!q && /^LX-[A-Z0-9]{4,12}$/i.test(raw)) q = { ref: raw.toUpperCase(), token: null };
  if (!q) return bad;
  try {
    const s = await getDoc(doc(db, "reservations", q.ref));
    if (!s.exists()) return bad;
    const r = s.data();
    if (q.token !== null && r.token !== q.token) return bad;
    // Token is correct, so staff may see WHY it can't be used (Pending, Cancelled, expired...).
    if (!["confirmed", "checked_in"].includes(r.status))
      return { ok: false, reason: "status", error: r.ref + " (" + r.fullName + ") is " + C.STATUS_LABEL[r.status] +
        (r.status === "pending" ? " — not confirmed yet, so it can't be checked in." : " — it can't be checked in.") };
    if (r.status === "confirmed" && now > r.checkOut)
      return { ok: false, reason: "expired", error: r.ref + " (" + r.fullName + ") already ended on " + r.checkOut + "." };
    return { ok: true, reservation: r };
  } catch (e) { return { ok: false, error: fbMessage(e) }; }
}

// ---- check-in timing helpers ----
export const nowTimeStr = dt => { dt = dt || new Date(); return String(dt.getHours()).padStart(2, "0") + ":" + String(dt.getMinutes()).padStart(2, "0"); };
// Scheduled start: the guest's chosen arrival time, else the standard check-in time (2:00 PM).
export const scheduledStart = r => r.arrivalTime || C.config.defaultCheckIn;

// Warnings shown to staff before check-in. others = list of all reservations (the staff page already has it).
export function checkInWarnings(r, others, nowDate, nowTime) {
  nowDate = nowDate || C.todayStr(); nowTime = nowTime || nowTimeStr();
  const w = [];
  if (nowDate === r.checkIn && nowTime < scheduledStart(r))
    w.push({ code: "early", text: "Too early: check-in is at " + C.fmtTime(scheduledStart(r)) + " (it is now " + C.fmtTime(nowTime) + ")." });
  const inHouse = (others || []).filter(x => x.ref !== r.ref && x.status === "checked_in");
  if (inHouse.length)
    w.push({ code: "occupied", text: "The unit is still occupied by " + inHouse.map(x => x.fullName).join(", ") + " (not checked out yet)." });
  if ((r.paymentStatus || "unpaid") === "unpaid")
    w.push({ code: "unpaid", text: "No payment recorded yet." });
  return w;
}

// force = true skips the "too early" check (staff confirmed an early check-in).
export async function recordCheckIn(ref, now, force) {
  if (!isStaff()) return NOT_STAFF;
  now = now || C.todayStr();
  try {
    let out;
    await runTransaction(db, async tx => {
      const rr = doc(db, "reservations", ref);
      const s = await tx.get(rr);
      if (!s.exists()) { out = { ok: false, error: "Reservation not found." }; return; }
      const r = s.data();
      if (r.status === "checked_in") { out = { ok: false, error: "Guest is already checked in." }; return; }
      if (r.status !== "confirmed") { out = { ok: false, error: "Only confirmed reservations can be checked in." }; return; }
      if (now < r.checkIn) { out = { ok: false, error: "Too early: check-in starts on " + r.checkIn + "." }; return; }
      if (now > r.checkOut) { out = { ok: false, error: "This reservation has expired." }; return; }
      if (!force && now === r.checkIn && nowTimeStr() < scheduledStart(r)) {
        out = { ok: false, reason: "early", error: "Too early: check-in is at " + C.fmtTime(scheduledStart(r)) + "." }; return;
      }
      r.status = "checked_in";
      r.checkedInAt = new Date().toISOString();
      r.history = (r.history || []).concat([{ status: "checked_in", at: r.checkedInAt, by: "staff" }]);
      tx.set(rr, r);
      mirror(tx, r);
      out = { ok: true, reservation: r };
    });
    return out;
  } catch (e) { return { ok: false, error: fbMessage(e) }; }
}

// Staff marks payment: "unpaid" | "dp_paid" | "paid"
export async function setPayment(ref, state) {
  if (!isStaff()) return NOT_STAFF;
  if (!["unpaid", "dp_paid", "paid"].includes(state)) return { ok: false, error: "Invalid payment status." };
  try {
    let out;
    await runTransaction(db, async tx => {
      const rr = doc(db, "reservations", ref);
      const s = await tx.get(rr);
      if (!s.exists()) { out = { ok: false, error: "Reservation not found." }; return; }
      const r = s.data();
      r.paymentStatus = state;
      r.history = (r.history || []).concat([{ status: r.status, payment: state, at: new Date().toISOString(), by: "staff" }]);
      tx.set(rr, r);
      mirror(tx, r);
      out = { ok: true, reservation: r };
    });
    return out;
  } catch (e) { return { ok: false, error: fbMessage(e) }; }
}

// Staff rejects a payment screenshot: binubura ang larawan para makapag-upload ulit ang bisita.
export async function rejectProof(ref, reason) {
  if (!isStaff()) return NOT_STAFF;
  reason = String(reason || "").trim().slice(0, 200);
  try {
    let out;
    await runTransaction(db, async tx => {
      const rr = doc(db, "reservations", ref);
      const s = await tx.get(rr);
      if (!s.exists()) { out = { ok: false, error: "Reservation not found." }; return; }
      const r = s.data();
      const history = (r.history || []).concat([{ status: r.status, proof: "rejected", at: new Date().toISOString(), by: "staff" }]);
      const gone = { proofImage: deleteField(), proofAt: deleteField() };
      tx.update(rr, Object.assign({ proofRejected: true, proofRejectReason: reason, history }, gone));
      if (r.token) tx.set(guestRef(r.token), Object.assign({ proofRejected: true, proofRejectReason: reason }, gone), { merge: true });
      r.proofRejected = true; r.proofRejectReason = reason; r.history = history;
      delete r.proofImage; delete r.proofAt;
      out = { ok: true, reservation: r };
    });
    return out;
  } catch (e) { return { ok: false, error: fbMessage(e) }; }
}

// Tinatandaan na naipadala na ang reminder email.
export async function markReminderSent(ref) {
  if (!isStaff()) return NOT_STAFF;
  try {
    await updateDoc(doc(db, "reservations", ref), { reminderAt: new Date().toISOString() });
    return { ok: true };
  } catch (e) { return { ok: false, error: fbMessage(e) }; }
}

// Guest uploads a (compressed) screenshot of the payment. Isinusulat sa guest doc, hindi sa reservation.
export async function submitProof(code, dataUrl) {
  const p = parseCode(code);
  if (!p) return { ok: false, error: "Invalid reference code." };
  if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/")) return { ok: false, error: "Please choose an image." };
  if (dataUrl.length > 700000) return { ok: false, error: "The image is too large. Please try a smaller screenshot." };
  try {
    await updateDoc(guestRef(p.token), { proofImage: dataUrl, proofAt: new Date().toISOString() });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: fbMessage(e) };
  }
}
