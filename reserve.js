/* Customer reservation page */
import * as Core from "./luxe-core.js";
import * as DB from "./luxe-db.js";
import { sendStatusEmail } from "./luxe-email.js";
(function () {
  const C = Object.assign({}, Core, DB);
  const $ = id => document.getElementById(id);
  const form = $("bookForm");
  const fields = ["fullName", "email", "phone", "checkIn", "checkOut", "guests", "arrivalTime"];
  $("timesNote").textContent = "Check-in from " + C.config.checkInTime + " · Check-out by " + C.config.checkOutTime + ".";
  let blocked = new Set(C.config.reservedDates);
  let loaded = false;

  // Date pickers can't go into the past.
  const today = C.todayStr();
  $("checkIn").min = today;
  $("checkOut").min = today;

  function showErrors(errors) {
    fields.forEach(f => {
      const wrap = form.querySelector('[data-field="' + f + '"]');
      const msg = errors && errors[f] ? errors[f] : "";
      wrap.classList.toggle("invalid", !!msg);
      wrap.querySelector(".err").textContent = msg;
    });
  }
  const values = () => Object.fromEntries(fields.map(f => [f, $(f).value]));

  /* ----- live availability ----- */
  function refreshAvailability() {
    const v = values();
    const box = $("availMsg"), sum = $("summary");
    sum.textContent = "";
    if (!v.checkIn || !v.checkOut) {
      box.className = "notice info";
      box.textContent = "Pick your check-in and check-out dates to check availability.";
      return;
    }
    if (!C.isDateStr(v.checkIn) || !C.isDateStr(v.checkOut) || v.checkOut <= v.checkIn) {
      box.className = "notice bad";
      box.textContent = "Check-out must be after the check-in date.";
      return;
    }
    if (v.checkIn < today) {
      box.className = "notice bad";
      box.textContent = "Check-in date cannot be in the past.";
      return;
    }
    if (!loaded) { box.className = "notice info"; box.textContent = "Checking availability…"; return; }
    const free = !C.nightList(v.checkIn, v.checkOut).some(n => blocked.has(n));
    if (free) {
      const n = C.nightsBetween(v.checkIn, v.checkOut);
      box.className = "notice ok";
      box.textContent = "✓ Available for your dates.";
      sum.innerHTML = "<strong>" + n + " night" + (n > 1 ? "s" : "") + "</strong> × " +
        C.fmtMoney(C.config.dailyRate) + " = <strong>" + C.fmtMoney(n * C.config.dailyRate) + "</strong> (base rate)";
    } else {
      box.className = "notice bad";
      box.textContent = "✕ Sorry, those dates overlap an existing reservation. Please choose different dates.";
    }
  }
  $("checkIn").addEventListener("change", () => {
    if ($("checkIn").value) {
      const min = C.addDays($("checkIn").value, 1);
      $("checkOut").min = min;
      if ($("checkOut").value && $("checkOut").value <= $("checkIn").value) $("checkOut").value = "";
    }
    refreshAvailability();
  });
  $("checkOut").addEventListener("change", refreshAvailability);

  /* ----- rendering a reservation ----- */
  function card(r, heading) {
    return '<div class="res-card">' +
      "<h3>" + C.esc(heading) + "</h3>" +
      '<p class="ref-code">' + C.esc(r.ref) + "</p>" +
      '<p><span class="badge ' + r.status + '">' + C.STATUS_LABEL[r.status] + "</span></p>" +
      "<dl>" +
      "<dt>Name</dt><dd>" + C.esc(r.fullName) + "</dd>" +
      "<dt>Check-in</dt><dd>" + C.esc(r.checkIn) + "</dd>" +
      "<dt>Check-out</dt><dd>" + C.esc(r.checkOut) + "</dd>" +
      "<dt>Guests</dt><dd>" + r.guests + "</dd>" +
      (r.arrivalTime ? "<dt>Arrival</dt><dd>" + C.esc(r.arrivalTime) + "</dd>" : "") +
      "<dt>Base total</dt><dd>" + C.fmtMoney(r.total) + " (" + r.nights + " night" + (r.nights > 1 ? "s" : "") + ")</dd>" +
      "</dl>" +
      statusNote(r) +
      (r.qr ? '<div class="qr-box" data-qr="' + C.esc(r.qr) + '"></div>' : "") +
      "</div>";
  }
  function statusNote(r) {
    const notes = {
      pending: "Your request was received. Please wait for the resort to confirm it, then check this page again with your reference code.",
      confirmed: "Your reservation is confirmed! Show this QR code at check-in.",
      checked_in: "You are checked in. Enjoy your stay!",
      checked_out: "Thank you for staying with us.",
      rejected: "Sorry, this reservation was not approved. You may submit a new request for other dates.",
      cancelled: "This reservation was cancelled."
    };
    return '<div class="notice ' + (r.status === "rejected" || r.status === "cancelled" ? "bad" : r.status === "pending" ? "info" : "ok") + '">' + notes[r.status] + "</div>";
  }
  function drawQr(container) {
    container.querySelectorAll("[data-qr]").forEach(el => {
      const text = el.getAttribute("data-qr");
      if (window.QRCode) {
        new QRCode(el, { text: text, width: 180, height: 180, correctLevel: QRCode.CorrectLevel.M });
      } else {
        el.innerHTML = '<p class="qr-fallback">' + C.esc(text) + "</p><small>QR image could not load. Give staff this code instead.</small>";
      }
    });
  }

  /* ----- submit ----- */
  form.addEventListener("submit", async e => {
    e.preventDefault();
    const btn = $("submitBtn");
    btn.disabled = true; btn.textContent = "Submitting…";
    const out = await C.createReservation(values());
    btn.disabled = false; btn.textContent = "Submit reservation";
    const panel = $("resultPanel");
    if (!out.ok) {
      showErrors(out.errors);
      if (out.error) { $("availMsg").className = "notice bad"; $("availMsg").textContent = out.error; panel.classList.add("hidden"); return; }
      refreshAvailability();
      panel.classList.add("hidden");
      const firstBad = fields.find(f => out.errors[f]);
      if (firstBad) $(firstBad).focus();
      return;
    }
    showErrors({});
    sendStatusEmail(out.reservation, C.config); // fire and forget: "request received" email
    panel.innerHTML = card(out.reservation, "Reservation submitted ✓") +
      '<div class="notice info">Save your reference code. You will need it (with your email) to check the status.</div>';
    panel.classList.remove("hidden");
    drawQr(panel);
    form.reset();
    $("guests").value = 2;
    $("arrivalTime").value = "";
    $("checkOut").min = today;
    $("tRef").value = out.reservation.ref;
    $("tEmail").value = out.reservation.email;
    refreshAvailability();
    panel.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  /* ----- track ----- */
  $("trackForm").addEventListener("submit", async e => {
    e.preventDefault();
    const box = $("trackResult");
    const out = await C.lookup($("tRef").value, $("tEmail").value);
    if (!out.ok) {
      box.innerHTML = '<div class="notice bad">' + (out.error ? C.esc(out.error) : "No reservation found for that reference code and email.") + "</div>";
      return;
    }
    box.innerHTML = card(out.reservation, "Your reservation");
    drawQr(box);
  });

  refreshAvailability();
  // Real-time: updates the moment anyone books or cancels.
  C.watchBlocked(set => { blocked = set; loaded = true; refreshAvailability(); },
    () => { loaded = true; $("availMsg").className = "notice bad"; $("availMsg").textContent = "Could not load availability. Please check your connection."; });
})();
