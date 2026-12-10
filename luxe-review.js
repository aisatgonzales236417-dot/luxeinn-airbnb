/* =========================================================
   LuxeInn — guest reviews (Firestore collection: reviews/{ref})

   Flow
     1. A guest whose reservation is "Checked out" submits a review using the
        full reference code (LX-XXXXXXXX-YYYYYYYYYYYY) + email.
        It is saved with approved:false (nobody else can see it).
     2. Staff publish it (staff-reviews.html). Sa pag-publish, binubura ang
        pansamantalang 'token' para hindi ito lumabas sa publiko.
     3. The public site only reads reviews where approved == true.
   One review per reservation: the document id is the short ref.
   ========================================================= */
import { auth, db } from "./firebase.js";
import {
  collection, doc, getDoc, getDocs, onSnapshot, query, where, setDoc, updateDoc, deleteDoc, deleteField
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import * as C from "./luxe-core.js";
import { lookup, parseCode } from "./luxe-db.js";

const isStaff = () => !!auth.currentUser && auth.currentUser.email === C.config.staffEmail;
const newestFirst = (a, b) => ((a.createdAt || "") < (b.createdAt || "") ? 1 : -1);

/* ---------- guest ---------- */
export async function submitReview(input) {
  const p = parseCode(input.ref);
  const name = String(input.name || "").trim();
  const comment = String(input.comment || "").trim();
  const rating = Number(input.rating);

  if (!p || !String(input.email || "").trim())
    return { ok: false, error: "Enter the full reference code (like LX-ABCD2345-K7Q9M2XW4P3R) and the email you booked with." };
  if (!Number.isInteger(rating) || rating < 1 || rating > 5)
    return { ok: false, error: "Please choose a star rating." };
  if (name.length < 1 || name.length > 60)
    return { ok: false, error: "Enter the name to show with your review (60 characters max)." };
  if (comment.length < 5 || comment.length > 600)
    return { ok: false, error: "Please write 5 to 600 characters about your stay." };

  // 1. Hanapin ang reservation (guest copy)
  const found = await lookup(input.ref, input.email);
  if (!found.ok) {
    console.error("[review] lookup failed", found);
    return { ok: false, error: found.error || "We couldn't find a reservation with that reference code and email." };
  }
  if (found.reservation.status !== "checked_out") {
    console.error("[review] status is", found.reservation.status);
    return { ok: false, error: "You can leave a review once your stay is completed. Current status: " + found.reservation.status + "." };
  }

  // 2. May review na ba?
  try {
    const existing = await getDoc(doc(db, "reviews", p.ref));
    if (existing.exists()) return { ok: false, error: "A review was already sent for this reservation." };
  } catch (e) {
    // Hindi puwedeng basahin ng bisita ang unapproved review; ituloy lang.
  }

  // 3. I-save
  try {
    await setDoc(doc(db, "reviews", p.ref), {
      ref: p.ref, name, rating, comment, approved: false,
      createdAt: new Date().toISOString(), token: p.token
    });
    return { ok: true };
  } catch (e) {
    console.error("[review] save failed", e && e.code, e);
    if (e && e.code === "permission-denied")
      return { ok: false, error: "The database rejected this review (permission denied). A review may already exist for this reservation, or the Firestore rules need to be published again." };
    return { ok: false, error: "Could not save the review (" + ((e && e.code) || "unknown error") + "). Please try again." };
  }
}

/* ---------- public ---------- */
export async function listApproved(max) {
  const q = query(collection(db, "reviews"), where("approved", "==", true));
  const snap = await getDocs(q);
  return snap.docs.map(d => d.data()).sort(newestFirst).slice(0, max || 12);
}

/* ---------- staff ---------- */
export function watchReviews(cb, errCb) {
  if (!isStaff()) return () => {};
  return onSnapshot(collection(db, "reviews"),
    snap => cb(snap.docs.map(d => d.data()).sort(newestFirst)),
    errCb || (() => {}));
}
export async function setApproved(ref, approved) {
  if (!isStaff()) return { ok: false, error: "Not authorized." };
  try {
    await updateDoc(doc(db, "reviews", ref), approved ? { approved: true, token: deleteField() } : { approved: false });
    return { ok: true };
  } catch (e) { return { ok: false, error: "Could not save. Check your connection and the Firestore rules." }; }
}
export async function removeReview(ref) {
  if (!isStaff()) return { ok: false, error: "Not authorized." };
  try {
    await deleteDoc(doc(db, "reviews", ref));
    return { ok: true };
  } catch (e) { return { ok: false, error: "Could not delete. Check your connection and the Firestore rules." }; }
}
