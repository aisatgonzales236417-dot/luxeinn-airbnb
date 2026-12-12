/* Customer reservation page */
import * as Core from "./luxe-core.js";
import * as DB from "./luxe-db.js";
import { sendStatusEmail, notifyProof } from "./luxe-email.js";
(function () {
  const C = Object.assign({}, Core, DB);
  const $ = id => document.getElementById(id);
  const form = $("bookForm");
  const fields = ["stayType", "fullName", "email", "phone", "checkIn", "checkOut", "guests", "arrivalTime"];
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
  const values = () => {
    const v = Object.fromEntries(fields.map(f => [f, $(f).value]));
    if (v.stayType === "day") { v.arrivalTime = $("dayTime").value; v.dayHours = $("dayHours").value; }
    return v;
  };

  // Day use: 8 to 12 hours
  (function fillDayHours() {
    let html = "";
    for (let h = C.config.dayHours.min; h <= C.config.dayHours.max; h++) html += '<option value="' + h + '">' + h + " hours</option>";
    $("dayHours").innerHTML = html;
  })();

  // Day use start times: from 8:00 AM, every 30 minutes, and it must end before 11:00 PM
  function fillDayTimes() {
    const sel = $("dayTime"), keep = sel.value;
    const hours = Number($("dayHours").value) || C.config.dayHours.min;
    const lastStart = C.timeToMin(C.config.dayWindow.close) - hours * 60;
    let html = '<option value="">Select start time…</option>';
    for (let m = C.timeToMin(C.config.dayWindow.open); m <= lastStart; m += 30) {
      const t = C.minToTime(m);
      html += '<option value="' + t + '">' + C.fmtTime(t) + "</option>";
    }
    sel.innerHTML = html;
    if (keep && sel.querySelector('option[value="' + keep + '"]')) sel.value = keep;
  }

  // Live note under the form: start and end time
  function updateTimesNote() {
    const v = values(), note = $("timesNote");
    if (v.stayType === "day") {
      note.textContent = v.arrivalTime
        ? "Day use: " + C.fmtTime(v.arrivalTime) + " – " + C.fmtTime(C.endTimeFor("day", v.arrivalTime, v.dayHours)) + " (" + v.dayHours + " hours)"
        : "Day use: " + C.config.dayHours.min + "–" + C.config.dayHours.max + " hours. Choose your start time (8:00 AM – 11:00 PM).";
      return;
    }
    const start = v.arrivalTime || C.config.defaultCheckIn;
    note.textContent = "Per night: " + C.config.nightHours + " hours per night. Check-in " + C.fmtTime(start) +
      (v.checkIn ? " (" + v.checkIn + ")" : "") + " → Check-out " + C.fmtTime(C.endTimeFor("night", start)) +
      (v.checkOut ? " (" + v.checkOut + ")" : "") + ".";
  }

  // Day use = 1 day only: check-out is automatic (check-in + 1) and locked.
  function applyStayType() {
    const day = $("stayType").value === "day";
    document.querySelectorAll(".stay-opt").forEach(b =>
      b.classList.toggle("active", b.dataset.type === $("stayType").value));
    const wrap = form.querySelector('[data-field="checkOut"]');
    $("checkOut").disabled = false;      // always enabled for Per night
    $("checkOut").readOnly = false;
    wrap.style.display = day ? "none" : ""; // hide the check-out field on Day use
    $("checkInLabel").textContent = day ? "Date" : "Check-in date";
    $("arrivalTime").style.display = day ? "none" : "";
    $("dayTime").style.display = day ? "" : "none";
    $("dayHours").style.display = day ? "" : "none";
    $("arrivalLabel").innerHTML = day
      ? "Hours and start time (8:00 AM – 11:00 PM)"
      : "Check-in time <small>(optional, default 2:00 PM)</small>";
    if (day) fillDayTimes();
    if (day) $("checkOut").value = $("checkIn").value ? C.addDays($("checkIn").value, 1) : "";
    updateTimesNote();
  }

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
      const p = C.priceFor(v.stayType, v.guests, v.checkIn, v.checkOut);
      box.className = "notice ok";
      box.textContent = "✓ Available for your dates.";
      sum.innerHTML = C.esc(C.priceText(p)) + " = <strong>" + C.fmtMoney(p.total) + "</strong>";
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
    applyStayType();
    refreshAvailability();
  });
  $("checkOut").addEventListener("change", refreshAvailability);
  document.querySelectorAll(".stay-opt").forEach(b => b.addEventListener("click", () => {
    $("stayType").value = b.dataset.type;
    applyStayType();
    refreshAvailability();
  }));
  $("guests").addEventListener("input", refreshAvailability);
  $("dayHours").addEventListener("change", () => { fillDayTimes(); updateTimesNote(); });
  ["dayTime", "arrivalTime", "checkOut"].forEach(id => $(id).addEventListener("change", updateTimesNote));

  /* ----- rendering a reservation ----- */
  function verifyNote(r) {
    if (r.emailVerified) return '<div class="notice ok">✓ Email verified</div>';
    if (!["pending", "confirmed"].includes(r.status)) return "";
    return '<div class="notice info verify-note">Please check your email (and the Spam folder) and click the verification link we sent you.</div>';
  }
  function card(r, heading) {
    return '<div class="res-card">' +
      "<h3>" + C.esc(heading) + "</h3>" +
      '<p class="ref-code">' + C.esc(r.code || r.ref) + "</p>" +
      '<p><span class="badge ' + r.status + '">' + C.STATUS_LABEL[r.status] + "</span></p>" +
      "<dl>" +
      "<dt>Name</dt><dd>" + C.esc(r.fullName) + "</dd>" +
      "<dt>Stay type</dt><dd>" + (r.stayType === "day" ? "Day use" : "Per night") + "</dd>" +
      "<dt>Check-in</dt><dd>" + C.esc(r.checkIn) + "</dd>" +
      "<dt>Check-out</dt><dd>" + C.esc(r.checkOut) + "</dd>" +
      "<dt>Guests</dt><dd>" + r.guests + "</dd>" +
      (r.stayType === "day" && r.endTime
        ? "<dt>Time</dt><dd>" + C.esc(C.fmtTime(r.arrivalTime)) + " – " + C.esc(C.fmtTime(r.endTime)) + " (" + r.durationHours + " hrs)</dd>"
        : (r.arrivalTime ? "<dt>Check-in time</dt><dd>" + C.esc(C.fmtTime(r.arrivalTime)) + "</dd>" : "") +
          (r.endTime ? "<dt>Check-out time</dt><dd>" + C.esc(C.fmtTime(r.endTime)) + "</dd>" : "")) +
      "<dt>Total</dt><dd>" + C.fmtMoney(r.total) + " (" + (r.stayType
        ? C.esc(C.priceText({ stayType: r.stayType, nights: r.nights, base: r.baseRate, extraPax: r.extraPax || 0 }))
        : r.nights + " night" + (r.nights > 1 ? "s" : "")) + ")</dd>" +
      "</dl>" +
      verifyNote(r) +
      statusNote(r) +
      paymentBlock(r) +
      (r.qr ? '<div class="qr-box" data-qr="' + C.esc(r.qr) + '"></div>' : "") +
      "</div>";
  }
  function paymentBlock(r) {
    if (!["confirmed", "checked_in"].includes(r.status)) return "";
    const dp = r.downpayment != null ? r.downpayment : C.downpaymentFor(r.total);
    const state = r.paymentStatus || "unpaid";
    let h = '<div class="pay-box"><h4>Payment</h4>' +
      '<p><span class="badge pay-' + state + '">' + C.PAYMENT_LABEL[state] + "</span></p>" +
      "<dl><dt>Total</dt><dd>" + C.fmtMoney(r.total) + "</dd>" +
      "<dt>Downpayment (" + C.config.downpaymentPercent + "%)</dt><dd><strong>" + C.fmtMoney(dp) + "</strong></dd>" +
      "<dt>Balance</dt><dd>" + C.fmtMoney(r.total - dp) + " (pay on arrival)</dd></dl>";
    if (state === "unpaid") {
      h += "<p>Please pay the downpayment of <strong>" + C.fmtMoney(dp) + "</strong> using one of these:</p><ul class=\"pay-list\">" +
        C.config.paymentMethods.map(m => "<li><strong>" + C.esc(m.name) + "</strong><br><small>" + C.esc(m.account) + "</small>" +
          (m.qr ? '<br><img class="pay-qr" src="' + C.esc(m.qr) + '" alt="' + C.esc(m.name) + ' QR">' : "") + "</li>").join("") +
        "</ul><p><small>" + C.esc(C.config.paymentNote) + "</small></p>" +
        (r.proofUploaded
          ? '<div class="notice ok">✓ We received your proof of payment. Please wait for the staff to confirm.</div>'
          : '<div class="proof-form" data-ref="' + C.esc(r.code || r.ref) + '" data-name="' + C.esc(r.fullName) + '" data-in="' + C.esc(r.checkIn) + '" data-out="' + C.esc(r.checkOut) + '">' +
            "<label><strong>Proof of payment</strong> (screenshot of your payment)</label>" +
            '<input type="file" accept="image/*" class="proof-file">' +
            '<p style="margin-top:8px"><button type="button" class="btn btn-xs proof-send">Send proof of payment</button></p>' +
            '<div class="proof-msg" role="status"></div></div>');
    } else if (state === "dp_paid") {
      h += "<p>Downpayment received. The remaining balance is " + C.fmtMoney(r.total - dp) + ", payable on arrival.</p>";
    } else {
      h += "<p>Fully paid. Thank you!</p>";
    }
    return h + "</div>";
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
  // Shrinks a screenshot so it fits in the database (about 100–250 KB).
  function compress(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const max = 1000, k = Math.min(1, max / Math.max(img.width, img.height));
        const cv = document.createElement("canvas");
        cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
        const ctx = cv.getContext("2d");
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
        ctx.drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url);
        resolve(cv.toDataURL("image/jpeg", 0.7));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("bad image")); };
      img.src = url;
    });
  }
  function wireProof(container) {
    container.querySelectorAll(".proof-form").forEach(f => {
      const msg = f.querySelector(".proof-msg"), btn = f.querySelector(".proof-send");
      btn.addEventListener("click", async () => {
        const file = f.querySelector(".proof-file").files[0];
        if (!file) { msg.innerHTML = '<div class="notice bad">Please choose an image first.</div>'; return; }
        btn.disabled = true; msg.innerHTML = '<div class="notice info">Sending…</div>';
        try {
          const out = await C.submitProof(f.dataset.ref, await compress(file));
          if (out.ok) {
            f.innerHTML = '<div class="notice ok">✓ Proof of payment sent. Please wait for the staff to confirm.</div>';
            notifyProof({ ref: f.dataset.ref, fullName: f.dataset.name, checkIn: f.dataset.in, checkOut: f.dataset.out }, C.config);
          } else { btn.disabled = false; msg.innerHTML = '<div class="notice bad">' + C.esc(out.error) + "</div>"; }
        } catch (e) { btn.disabled = false; msg.innerHTML = '<div class="notice bad">Could not read that image. Please try another screenshot.</div>'; }
      });
    });
  }
  function drawQr(container) {
    wireProof(container);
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
    const verifyJob = C.sendVerifyEmail(out.reservation.code, out.reservation.email); // email verification link (result checked below)
    panel.innerHTML = card(out.reservation, "Reservation submitted ✓") +
      '<div class="notice info" id="submitNote">Save your reference code. You will need it (with your email) to check the status. We are sending a link to your email to verify it. Please click it (check Spam too).</div>';
    panel.classList.remove("hidden");
    drawQr(panel);
    // If the verification email could not be sent, say so instead of promising a link that will never arrive.
    verifyJob.then(r => {
      if (r && r.ok) return;
      const n = $("submitNote");
      if (n) {
        n.className = "notice bad";
        n.textContent = "Your reservation was saved. Please save your reference code. We could not send the email verification link right now, so please contact the resort to confirm your booking.";
      }
      const vn = panel.querySelector(".verify-note");
      if (vn) vn.remove();
    });
    form.reset();
    $("guests").value = 2;
    $("arrivalTime").value = "";
    $("checkOut").min = today;
    $("stayType").value = "night";
    applyStayType();
    $("tRef").value = out.reservation.code;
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

  applyStayType();
  refreshAvailability();
  const qc = new URLSearchParams(location.search).get("code");
  if (qc) $("tRef").value = qc.toUpperCase();
  // When the guest comes from the verification link in the email, finish the verification.
  C.completeVerification().then(r => {
    if (!r.handled) return;
    // Remove the one-time Firebase parameters from the address bar so a refresh doesn't show an "expired link" error.
    try { history.replaceState(null, "", location.pathname + (qc ? "?code=" + encodeURIComponent(qc) : "") + "#track"); } catch (e) { /* ignore */ }
    $("trackResult").innerHTML = r.ok
      ? '<div class="notice ok">✓ Your email is verified. Thank you! Enter your email above and press Find reservation to see your booking.</div>'
      : '<div class="notice bad">' + C.esc(r.error) + "</div>";
  });
  // Real-time: updates the moment anyone books or cancels.
  C.watchBlocked(set => { blocked = set; loaded = true; refreshAvailability(); },
    () => { loaded = true; $("availMsg").className = "notice bad"; $("availMsg").textContent = "Could not load availability. Please check your connection."; });
})();
