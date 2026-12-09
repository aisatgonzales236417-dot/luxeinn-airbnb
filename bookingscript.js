import { db } from "./firebase-config.js";
import { collection, addDoc, getDocs, serverTimestamp }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const form = document.getElementById('bookingForm');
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
