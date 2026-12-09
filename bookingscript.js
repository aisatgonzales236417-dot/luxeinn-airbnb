import { db } from "./firebase.js";
import { collection, addDoc, getDocs, serverTimestamp }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const form = document.getElementById('bookingForm');import { auth, db } from "./firebase-config.js";
import { onAuthStateChanged }
  from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { collection, doc, runTransaction, serverTimestamp }
  from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const MAX_NIGHTS = 14; // keep in sync with the Firestore rules limit
const form = document.getElementById('bookingForm');
const money = n => '₱' + Number(n).toLocaleString('en-PH');
let user = null;

/* ---------- Login gate: booking needs an account ---------- */
onAuthStateChanged(auth, u => {
  if (!u) {
    window.location.replace('login.html?next=luxeinn_booking.html');
    return;
  }
  user = u;
  const emailInput = form.querySelector('[name="email"]');
  if (emailInput && !emailInput.value) emailInput.value = u.email || '';
});

/* ---------- Summary ---------- */
function updateSummary() {
  const selected = document.querySelector('input[name="package"]:checked');
  document.getElementById('sumPackage').textContent = selected.value;
  document.getElementById('sumPrice').textContent = money(selected.dataset.price);
  document.getElementById('sumPax').textContent = document.getElementById('pax').value;
  document.getElementById('sumIn').textContent = document.getElementById('checkin').value || 'Not selected';
  document.getElementById('sumOut').textContent = document.getElementById('checkout').value || 'Not selected';
}
document.querySelectorAll('input[name="package"],#pax,#checkin,#checkout')
  .forEach(el => el.addEventListener('change', updateSummary));

const now = new Date();
const localToday = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
document.getElementById('checkin').min = localToday;
document.getElementById('checkin').addEventListener('change', () => {
  const ci = document.getElementById('checkin').value;
  document.getElementById('checkout').min = ci || localToday;
  if (document.getElementById('checkout').value && document.getElementById('checkout').value < ci)
    document.getElementById('checkout').value = '';
  updateSummary();
});

/* ---------- Helpers ---------- */
// Each night of the stay: check-in date up to (not including) check-out date
function nights(a, b) {
  const out = [], end = new Date(b + 'T00:00:00Z');
  for (let d = new Date(a + 'T00:00:00Z'); d < end; d.setUTCDate(d.getUTCDate() + 1))
    out.push(d.toISOString().slice(0, 10));
  return out;
}

// Returns an error message, or '' when everything is valid
function validate({ name, phone, email, ci, co, pax }) {
  if (!name) return 'Please enter your full name.';
  if (!/^(09\d{9}|\+639\d{9})$/.test(phone)) return 'Enter a valid PH mobile number, like 09123456789.';
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Enter a valid email address.';
  if (!ci || !co) return 'Please choose your check-in and check-out dates.';
  if (ci < localToday) return 'Check-in date cannot be in the past.';
  if (co <= ci) return 'Check-out date must be later than check-in date.';
  if (nights(ci, co).length > MAX_NIGHTS) return 'You can book up to ' + MAX_NIGHTS + ' nights at a time.';
  if (!Number.isInteger(pax) || pax < 1) return 'Number of guests must be at least 1.';
  const max = Number(document.getElementById('pax').max);
  if (max && pax > max) return 'Maximum number of guests is ' + max + '.';
  return '';
}

/* ---------- Submit ---------- */
form.addEventListener('submit', async e => {
  e.preventDefault();
  if (!user) { alert('Please log in first to book.'); return; }

  const data = new FormData(form);
  const fields = {
    name: String(data.get('guest') || '').trim(),
    phone: String(data.get('contact') || '').replace(/[\s-]/g, ''),
    email: String(data.get('email') || '').trim(),
    ci: String(data.get('checkin') || ''),
    co: String(data.get('checkout') || ''),
    pax: Number(data.get('pax'))
  };
  const problem = validate(fields);
  if (problem) { alert(problem); return; }

  const pkg = document.querySelector('input[name="package"]:checked');
  const btn = form.querySelector('button[type="submit"]');
  btn.disabled = true;
  btn.textContent = 'Sending...';

  try {
    const stay = nights(fields.ci, fields.co);
    const bookingRef = doc(collection(db, 'bookings'));

    // One atomic step: if any night is already taken, nothing is saved.
    await runTransaction(db, async tx => {
      const dateRefs = stay.map(d => doc(db, 'reservedDates', d));
      const snaps = await Promise.all(dateRefs.map(r => tx.get(r)));
      const taken = snaps.find(s => s.exists());
      if (taken) throw new Error('TAKEN:' + taken.id);

      tx.set(bookingRef, {
        uid: user.uid,
        name: fields.name,
        phone: fields.phone,
        email: fields.email,
        checkIn: fields.ci,
        checkOut: fields.co,
        package: pkg.value,
        price: Number(pkg.dataset.price),
        guests: fields.pax,
        requests: String(data.get('requests') || '').trim(),
        status: 'pending',
        createdAt: serverTimestamp()
      });
      dateRefs.forEach(r => tx.set(r, { bookingId: bookingRef.id, createdAt: serverTimestamp() }));
    });

    alert('Naipadala na ang booking request mo! Hintayin ang confirmation ng LuxeInn. Hindi pa confirmed ang reservation hangga\'t hindi nila ito na-verify.');
    form.reset();
    const emailInput = form.querySelector('[name="email"]');
    if (emailInput) emailInput.value = user.email || '';
    updateSummary();
  } catch (err) {
    console.error(err);
    if (String(err.message).startsWith('TAKEN:')) {
      alert('Pasensya na, reserved na ang ' + err.message.slice(6) + '. Pumili ng ibang petsa.');
    } else if (err.code === 'permission-denied') {
      alert('Hindi na-save ang booking. Mag-log in ulit at subukan uli.');
    } else {
      alert('May error sa pag-send. Subukan ulit.');
    }
  } finally {
    btn.disabled = false;
    btn.textContent = 'Create Booking Request';
  }
});

updateSummary();
const money = n => '₱' + Number(n).toLocaleString('en-PH');

function updateSummary() {
  const selected = document.querySelector('input[name="package"]:checked');
  document.getElementById('sumPackage').textContent = selected.value;
  document.getElementById('sumPrice').textContent = money(selected.dataset.price);
  document.getElementById('sumPax').textContent = document.getElementById('pax').value;
  document.getElementById('sumIn').textContent = document.getElementById('checkin').value || 'Not selected';
  document.getElementById('sumOut').textContent = document.getElementById('checkout').value || 'Not selected';
}
document.querySelectorAll('input[name="package"],#pax,#checkin,#checkout')
  .forEach(el => el.addEventListener('change', updateSummary));

const today = new Date();
const localToday = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
document.getElementById('checkin').min = localToday;
document.getElementById('checkin').addEventListener('change', () => {
  const ci = document.getElementById('checkin').value;
  document.getElementById('checkout').min = ci || localToday;
  if (document.getElementById('checkout').value && document.getElementById('checkout').value < ci)
    document.getElementById('checkout').value = '';
  updateSummary();
});

function nights(a, b) {
  const out = [], end = new Date(b + 'T00:00:00Z');
  for (let d = new Date(a + 'T00:00:00Z'); d < end; d.setUTCDate(d.getUTCDate() + 1))
    out.push(d.toISOString().slice(0, 10));
  return out;
}

form.addEventListener('submit', async e => {
  e.preventDefault();
  const data = new FormData(form);
  const ci = data.get('checkin'), co = data.get('checkout');
  if (co <= ci) { alert('Check-out date must be later than check-in date.'); return; }

  const pkg = document.querySelector('input[name="package"]:checked');
  const btn = form.querySelector('button[type="submit"]');
  btn.disabled = true;
  btn.textContent = 'Sending...';

  try {
    // i-block kung may reserved na petsa sa stay
    const snap = await getDocs(collection(db, 'reservedDates'));
    const taken = new Set(snap.docs.map(d => d.id));
    const clash = nights(ci, co).find(d => taken.has(d));
    if (clash) {
      alert('Pasensya na, reserved na ang ' + clash + '. Pumili ng ibang petsa.');
      return;
    }

    await addDoc(collection(db, 'bookings'), {
      name: String(data.get('guest')).trim(),
      phone: String(data.get('contact')).trim(),
      email: String(data.get('email') || '').trim(),
      checkIn: ci,
      checkOut: co,
      package: pkg.value,
      price: Number(pkg.dataset.price),
      guests: Number(data.get('pax')),
      requests: String(data.get('requests') || '').trim(),
      status: 'pending',
      createdAt: serverTimestamp()
    });

    alert('Naipadala na ang booking request mo! Hintayin ang confirmation ng LuxeInn. Hindi pa confirmed ang reservation hangga\'t hindi nila ito na-verify.');
    form.reset();
    updateSummary();
  } catch (err) {
    console.error(err);
    alert('May error sa pag-send. Subukan ulit.');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Create Booking Request';
  }
});

updateSummary();
