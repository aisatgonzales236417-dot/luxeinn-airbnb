/* Staff page: access gate, reservation management, QR verification, check-in, payment proof review */
import * as Core from "./luxe-core.js";
import * as DB from "./luxe-db.js";
import { sendStatusEmail } from "./luxe-email.js";
(function () {
  const C = Object.assign({}, Core, DB);
  let staffOn = false, cache = null, unsub = null;   // kept in sync with Firebase Auth
  const $ = id => document.getElementById(id);
  let scanStream = null, scanTimer = null;

  function note(el, kind, text) {
    el.className = "notice " + kind;
    el.textContent = text;
  }
  // Message bar above the reservations table.
  function report(kind, text) {
    const m = $("listMsg");
    m.classList.remove("hidden");
    note(m, kind, text);
    return m;
  }

  /* ---------- access control ---------- */
  function showGate() {
    if (unsub) { unsub(); unsub = null; }
    cache = null;
    stopScan();
    $("app").classList.add("hidden");
    $("app").querySelectorAll("#listBody, #stats, #todayPanel, #verifyResult").forEach(el => { el.innerHTML = ""; }); // leave nothing behind
    $("signOutLink").classList.add("hidden");
    $("gate").classList.remove("hidden");
    $("pin").value = "";
  }
  function showApp() {
    $("gate").classList.add("hidden");
    $("app").classList.remove("hidden");
    $("signOutLink").classList.remove("hidden");
    $("verifyResult").innerHTML = '<p class="empty">Verification result will appear here.</p>';
    if (unsub) unsub();
    // Real-time: new reservations appear here by themselves.
    unsub = C.watchAll(async list => {
      cache = list;
      renderList();
      const n = await C.expireStale(list);          // auto-cancel unconfirmed requests older than 24h
      if (n) report("info", n + " unconfirmed request(s) older than " + C.config.pendingHours + " hours were cancelled automatically.");
    }, () => { report("bad", "Could not load reservations. Check your connection and the Firestore rules."); });
  }
  // Every action re-checks authorization (e.g. session expired in another tab).
  function guard() {
    if (staffOn) return true;
    showGate();
    note($("gateMsg"), "bad", "Your session ended. Please sign in again.");
    $("gateMsg").classList.remove("hidden");
    return false;
  }

  $("gateForm").addEventListener("submit", async e => {
    e.preventDefault();
    const r = await C.signIn($("pin").value);
    if (r.ok) { $("gateMsg").classList.add("hidden"); }
    else { note($("gateMsg"), "bad", r.error); $("gateMsg").classList.remove("hidden"); }
  });
  $("signOutLink").addEventListener("click", e => { e.preventDefault(); C.signOut(); });

  /* ---------- tabs ---------- */
  document.querySelectorAll(".tab").forEach(t => t.addEventListener("click", () => {
    if (!guard()) return;
    document.querySelectorAll(".tab").forEach(x => x.classList.toggle("active", x === t));
    ["list", "verify", "settings"].forEach(n => $("tab-" + n).classList.toggle("hidden", n !== t.dataset.tab));
    if (t.dataset.tab !== "verify") stopScan();
    if (t.dataset.tab === "list") renderList();
  }));

  /* ---------- reservations list ---------- */
  const ACTIVE = ["pending", "confirmed", "checked_in"];
  const arriveText = r => r.arrivalTime ? C.fmtTime(r.arrivalTime) : C.config.checkInTime;
  const leaveText = r => r.endTime
    ? C.fmtTime(r.endTime) + (r.stayType === "day" ? "" : " (" + r.checkOut + ")")
    : C.config.checkOutTime + " (" + r.checkOut + ")";
  const byArrival = (a, b) => String(a.arrivalTime || "14:00").localeCompare(String(b.arrivalTime || "14:00"));

  // Other active reservations whose dates overlap with rec (used to warn before approving).
  function overlapping(rec) {
    return (cache || []).filter(x => x.ref !== rec.ref && ACTIVE.includes(x.status) &&
      x.checkIn < rec.checkOut && rec.checkIn < x.checkOut);
  }

  function arrivalList(title, arr) {
    const items = arr.map(r => {
      const ps = r.paymentStatus || "unpaid";
      return "<li><strong>" + C.esc(r.fullName) + "</strong> (" + C.esc(r.ref) + ") · arrives " + C.esc(arriveText(r)) +
        " · check-out " + C.esc(leaveText(r)) + " · " + C.esc(C.PAYMENT_LABEL[ps]) +
        ' <button class="btn btn-xs btn-ghost" data-remind="' + C.esc(r.ref) + '">' + (r.reminderAt ? "Resend reminder" : "Send reminder") + "</button>" +
        (r.reminderAt ? " <small>✓ reminded</small>" : "") + "</li>";
    }).join("");
    return "<p><strong>" + title + " (" + arr.length + "):</strong></p>" + (items ? "<ul>" + items + "</ul>" : "<p>—</p>");
  }

  function renderList() {
    const all = cache;
    if (!all) return;
    const today = C.todayStr(), tomorrow = C.addDays(today, 1);
    const confirmedOn = d => all.filter(r => r.status === "confirmed" && r.checkIn === d).sort(byArrival);
    const inHouse = all.filter(r => r.status === "checked_in");
    const leaving = all.filter(r => r.status === "checked_in" && r.checkOut <= today);
    const pending = all.filter(r => r.status === "pending");
    const toReview = all.filter(r => r.proofImage && (r.paymentStatus || "unpaid") === "unpaid" && ACTIVE.includes(r.status));
    const line = r => C.esc(r.fullName) + " (" + C.esc(r.ref) + (r.arrivalTime ? ", arrives " + C.esc(C.fmtTime(r.arrivalTime)) : "") + ")";
    const part = (title, arr) => "<p><strong>" + title + " (" + arr.length + "):</strong> " + (arr.map(line).join("; ") || "—") + "</p>";

    $("todayPanel").innerHTML = "<h2>Today · " + C.esc(today) + "</h2>" +
      "<p><strong>Needs action:</strong> " + pending.length + " pending request(s) to approve · " + toReview.length + " payment proof(s) to review" +
      (toReview.length ? ": " + toReview.map(r => '<button class="btn btn-xs" data-proof="' + C.esc(r.ref) + '">' + C.esc(r.ref) + "</button>").join(" ") : "") + "</p>" +
      arrivalList("Arriving today", confirmedOn(today)) +
      arrivalList("Arriving tomorrow · " + C.esc(tomorrow), confirmedOn(tomorrow)) +
      part("Currently staying", inHouse) + part("Due to check out", leaving);

    const count = s => all.filter(r => r.status === s).length;
    $("stats").innerHTML = [
      ["Total", all.length], ["Pending", count("pending")], ["Confirmed", count("confirmed")],
      ["Checked in", count("checked_in")]
    ].map(s => '<div class="stat"><strong>' + s[1] + "</strong><span>" + s[0] + "</span></div>").join("");

    const f = $("filter").value;
    const rows = all.filter(r => f === "all" || r.status === f);
    if (!rows.length) { $("listBody").innerHTML = '<p class="empty">No reservations yet.</p>'; return; }

    $("listBody").innerHTML = "<table><thead><tr><th>Ref</th><th>Guest</th><th>Stay</th><th>Guests</th><th>Status</th><th>Payment</th><th>Actions</th></tr></thead><tbody>" +
      rows.map(r => {
        const acts = [];
        if (r.status === "pending") {
          acts.push(btn(r.ref, "confirmed", "Approve", ""), btn(r.ref, "rejected", "Reject", "btn-danger"));
        }
        if (r.status === "confirmed") {
          acts.push('<button class="btn btn-xs" data-checkin="' + C.esc(r.ref) + '">Check in</button>');
        }
        if (r.status === "checked_in") acts.push(btn(r.ref, "checked_out", "Check out", ""));
        const ps = r.paymentStatus || "unpaid";
        const payBtns = [];
        if (["confirmed", "checked_in"].includes(r.status)) {
          if (ps === "unpaid") payBtns.push(payBtn(r.ref, "dp_paid", "DP received"));
          if (ps !== "paid") payBtns.push(payBtn(r.ref, "paid", "Fully paid"));
          if (ps !== "unpaid") payBtns.push(payBtn(r.ref, "unpaid", "Mark unpaid", "btn-ghost"));
        }
        if (["pending", "confirmed"].includes(r.status)) acts.push(btn(r.ref, "cancelled", "Cancel", "btn-ghost"));
        const proofCell = (r.proofRejected && !r.proofImage ? "<small>Proof rejected, waiting for a new one</small><br>" : "") +
          (r.proofImage ? '<button class="btn btn-xs ' + (ps === "unpaid" ? "" : "btn-ghost") + '" data-proof="' + C.esc(r.ref) + '">' + (ps === "unpaid" ? "Review proof" : "View proof") + "</button> " : "");
        return "<tr><td><strong>" + C.esc(r.ref) + "</strong></td>" +
          "<td>" + C.esc(r.fullName) + "<br><small>" + C.esc(r.email) + "<br>" + C.esc(r.phone) + "</small></td>" +
          "<td>" + C.esc(r.checkIn) + " → " + C.esc(r.checkOut) + "<br><small>" + "In " + C.esc(arriveText(r)) + " · Out " + C.esc(leaveText(r)) + "<br>" + r.nights + " night(s) · " + C.fmtMoney(r.total) + "</small></td>" +
          "<td>" + r.guests + "</td>" +
          '<td><span class="badge ' + r.status + '">' + C.STATUS_LABEL[r.status] + "</span></td>" +
          "<td>" + (["pending", "rejected", "cancelled"].includes(r.status) ? "—" : '<span class="badge pay-' + ps + '">' + C.PAYMENT_LABEL[ps] + "</span><br><small>DP " + C.fmtMoney(r.downpayment != null ? r.downpayment : C.downpaymentFor(r.total)) + "</small><br>" + proofCell + payBtns.join("")) + "</td>" +
          "<td>" + (acts.join("") || "—") + "</td></tr>";
      }).join("") + "</tbody></table>";
  }
  function payBtn(ref, state, label, cls) {
    return '<button class="btn btn-xs ' + (cls || "") + '" data-ref="' + C.esc(ref) + '" data-pay="' + state + '">' + label + "</button>";
  }
  function btn(ref, status, label, cls) {
    return '<button class="btn btn-xs ' + cls + '" data-ref="' + C.esc(ref) + '" data-status="' + status + '">' + label + "</button>";
  }
  $("filter").addEventListener("change", renderList);

  /* ---------- payment: mark paid + email the guest ---------- */
  async function setPay(ref, state) {
    const pr = await C.setPayment(ref, state);
    const m = report(pr.ok ? "ok" : "bad",
      pr.ok ? "Saved: " + pr.reservation.ref + " payment is now " + C.PAYMENT_LABEL[pr.reservation.paymentStatus] + "." : pr.error);
    if (pr.ok && ["dp_paid", "paid"].includes(pr.reservation.paymentStatus)) {
      // automatic reply to the guest: payment confirmed
      sendStatusEmail(pr.reservation, C.config, pr.reservation.paymentStatus).then(sent => {
        m.textContent += sent ? " Email sent to the guest." : " (Email could not be sent.)";
      });
    }
    return pr;
  }

  /* ---------- payment proof review (approve / reject) ---------- */
  function openProof(rec) {
    const unpaid = (rec.paymentStatus || "unpaid") === "unpaid";
    const dp = rec.downpayment != null ? rec.downpayment : C.downpaymentFor(rec.total);
    const ov = document.createElement("div");
    ov.className = "proof-overlay";
    ov.innerHTML = '<div class="proof-card"><p><strong>' + C.esc(rec.fullName) + "</strong> · " + C.esc(rec.ref) +
      "<br><small>Downpayment due: " + C.esc(C.fmtMoney(dp)) + " · Total: " + C.esc(C.fmtMoney(rec.total)) + "</small>" +
      (rec.proofAt ? "<br><small>Uploaded " + C.esc(new Date(rec.proofAt).toLocaleString()) + "</small>" : "") +
      '</p><img alt="Proof of payment">' +
      (unpaid
        ? '<p><button class="btn btn-xs" type="button" data-act="dp_paid">Approve: DP received</button> ' +
          '<button class="btn btn-xs" type="button" data-act="paid">Approve: fully paid</button> ' +
          '<button class="btn btn-xs btn-danger" type="button" data-act="reject">Reject proof</button></p>'
        : "") +
      '<p><button class="btn btn-xs btn-ghost" type="button" data-act="close">Close</button></p></div>';
    ov.querySelector("img").src = rec.proofImage;
    ov.addEventListener("click", async ev => {
      const b = ev.target.closest("button");
      if (ev.target === ov || (b && b.dataset.act === "close")) { ov.remove(); return; }
      if (!b || !guard()) return;
      const act = b.dataset.act;
      if (act === "dp_paid" || act === "paid") {
        b.disabled = true;
        ov.remove();
        await setPay(rec.ref, act);
      } else if (act === "reject") {
        const reason = prompt("Reason for rejecting (the guest will see this, optional):", "The screenshot is unclear or the amount does not match.");
        if (reason === null) return;
        b.disabled = true;
        ov.remove();
        const r = await C.rejectProof(rec.ref, reason);
        const m = report(r.ok ? "ok" : "bad", r.ok ? "Proof rejected for " + r.reservation.ref + ". The guest can upload a new one." : r.error);
        if (r.ok) sendStatusEmail(r.reservation, C.config, "proof_rejected").then(sent => {
          m.textContent += sent ? " Email sent to the guest." : " (Email could not be sent.)";
        });
      }
    });
    document.body.appendChild(ov);
  }

  /* ---------- button clicks (reservations table + today panel) ---------- */
  async function onAction(e) {
    const b = e.target.closest("button");
    if (!b || !guard()) return;
    const find = ref => (cache || []).find(x => x.ref === ref);

    if (b.dataset.proof) {
      const rec = find(b.dataset.proof);
      if (rec && rec.proofImage) openProof(rec);
      return;
    }
    if (b.dataset.remind) {
      const rec = find(b.dataset.remind);
      if (!rec) return;
      b.disabled = true;
      const sent = await sendStatusEmail(rec, C.config, "reminder");
      if (sent) await C.markReminderSent(rec.ref);
      report(sent ? "ok" : "bad", sent ? "Reminder email sent to " + rec.email + "." : "The reminder email could not be sent.");
      return;
    }
    if (b.dataset.pay) { await setPay(b.dataset.ref, b.dataset.pay); return; }

    let r;
    if (b.dataset.status) {
      const next = b.dataset.status;
      if (next === "cancelled" && !confirm("Cancel this reservation?")) return;
      if (next === "rejected" && !confirm("Reject this reservation?")) return;
      if (next === "confirmed") {
        const rec = find(b.dataset.ref), clash = rec ? overlapping(rec) : [];
        if (clash.length && !confirm("Warning: these dates overlap with " +
          clash.map(x => x.fullName + " (" + x.ref + ")").join(", ") + ". Approve anyway?")) return;
      }
      r = await C.updateStatus(b.dataset.ref, next);
    } else if (b.dataset.checkin) {
      const rec = find(b.dataset.checkin);
      const hard = (rec ? C.checkInWarnings(rec, cache || []) : []).filter(w => w.code !== "unpaid");
      if (hard.length && !confirm(hard.map(w => w.text).join("\n") + "\n\nCheck in anyway?")) return;
      r = await C.recordCheckIn(b.dataset.checkin, undefined, hard.length > 0);
    } else return;

    const msg = report(r.ok ? "ok" : "bad",
      r.ok ? "Saved: " + r.reservation.ref + " is now " + C.STATUS_LABEL[r.reservation.status] + "." : r.error);
    if (r.ok && b.dataset.status) {
      // email the guest about the decision (approve / reject / cancel / completed + review link)
      sendStatusEmail(r.reservation, C.config).then(sent => {
        if (["confirmed", "rejected", "cancelled", "checked_out"].includes(r.reservation.status))
          msg.textContent += sent ? " Email sent to the guest." : " (Email could not be sent.)";
      });
    }
    renderList();
  }
  $("listBody").addEventListener("click", onAction);
  $("todayPanel").addEventListener("click", onAction);

  $("csvBtn").addEventListener("click", async () => {
    const all = await C.listAll();
    if (!all) { guard(); return; }
    const q = v => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
    const head = ["Ref", "Name", "Email", "Phone", "Check-in", "Check-out", "Check-in time", "Check-out time", "Guests", "Nights", "Total", "Status", "Payment", "Created", "Checked in at"];
    const lines = [head.map(q).join(",")].concat(all.map(r =>
      [r.ref, r.fullName, r.email, r.phone, r.checkIn, r.checkOut, r.arrivalTime || "", r.endTime || "", r.guests, r.nights, r.total, r.status, r.paymentStatus || "unpaid", r.createdAt, r.checkedInAt || ""].map(q).join(",")));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    a.download = "luxeinn-reservations.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  });

  /* ---------- QR verification + check-in ---------- */
  async function verify() {
    if (!guard()) return;
    const box = $("verifyResult");
    const out = await C.verifyQr($("qrInput").value);
    if (!out.ok) {
      box.innerHTML = '<div class="notice bad" role="alert"><strong>✕ Rejected.</strong> ' + C.esc(out.error) + "</div>";
      return;
    }
    const r = out.reservation, today = C.todayStr(), nowT = C.nowTimeStr();
    const notice = (cls, text) => '<div class="notice ' + cls + '">' + C.esc(text) + "</div>";
    let extra = "";
    if (r.status === "confirmed") {
      // Scanning only SHOWS the details. Staff taps the button to record the check-in.
      const warns = C.checkInWarnings(r, cache || []);
      const soft = warns.filter(w => w.code !== "unpaid");
      extra = warns.map(w => notice(w.code === "unpaid" ? "info" : "bad", (w.code === "unpaid" ? "💰 " : "⚠️ ") + w.text)).join("") +
        '<p style="margin-top:12px"><button class="btn" id="doCheckIn" data-ref="' + C.esc(r.ref) + '" data-force="' + (soft.length ? "1" : "") + '">' +
        (soft.length ? "Check in anyway" : "Record check-in") + "</button></p>";
    } else { // checked_in
      const endDate = r.stayType === "day" ? r.checkIn : r.checkOut;
      const endTime = r.endTime || "12:00";
      if (today > endDate || (today === endDate && nowT > endTime))
        extra += notice("bad", "⚠️ Past check-out time (" + C.fmtTime(endTime) + (r.stayType === "day" ? "" : " on " + r.checkOut) + ").");
      if ((r.paymentStatus || "unpaid") !== "paid")
        extra += notice("info", "💰 Payment: " + C.PAYMENT_LABEL[r.paymentStatus || "unpaid"] + ". Collect the balance before check-out.");
      extra += notice("info", "Checked in" + (r.checkedInAt ? " at " + new Date(r.checkedInAt).toLocaleString() : "") + ".") +
        '<p style="margin-top:12px"><button class="btn" id="doCheckOut" data-ref="' + C.esc(r.ref) + '">Check out</button></p>';
    }
    box.innerHTML = '<div class="notice ok"><strong>✓ Valid reservation</strong></div>' +
      '<div class="res-card" style="margin-top:12px"><p class="ref-code">' + C.esc(r.ref) + "</p>" +
      '<p><span class="badge ' + r.status + '">' + C.STATUS_LABEL[r.status] + "</span></p><dl>" +
      "<dt>Guest</dt><dd>" + C.esc(r.fullName) + "</dd>" +
      "<dt>Stay</dt><dd>" + C.esc(r.checkIn) + " → " + C.esc(r.checkOut) + "</dd>" +
      "<dt>Check-in time</dt><dd>" + C.esc(arriveText(r)) + "</dd>" +
      "<dt>Check-out time</dt><dd>" + C.esc(leaveText(r)) + "</dd>" +
      "<dt>Guests</dt><dd>" + r.guests + "</dd>" +
      "<dt>Contact</dt><dd>" + C.esc(r.phone) + "</dd>" +
      "<dt>Payment</dt><dd>" + C.PAYMENT_LABEL[r.paymentStatus || "unpaid"] + "</dd></dl>" +
      extra + '<div id="ciMsg"></div></div>';
  }
  $("verifyBtn").addEventListener("click", verify);
  $("qrInput").addEventListener("keydown", e => { if (e.key === "Enter") verify(); });
  $("verifyResult").addEventListener("click", async e => {
    const bi = e.target.closest("#doCheckIn"), bo = e.target.closest("#doCheckOut");
    if ((!bi && !bo) || !guard()) return;
    const msg = $("ciMsg");
    if (bi) {
      const force = bi.dataset.force === "1";
      if (force && !confirm("There are warnings above. Check in anyway?")) return;
      bi.disabled = true;
      const r = await C.recordCheckIn(bi.dataset.ref, undefined, force);
      if (r.ok) { bi.remove(); msg.innerHTML = '<div class="notice ok">✓ Check-in recorded for ' + C.esc(r.reservation.fullName) + ".</div>"; }
      else { bi.disabled = false; msg.innerHTML = '<div class="notice bad">' + C.esc(r.error) + "</div>"; }
    } else {
      if (!confirm("Check out this guest?")) return;
      bo.disabled = true;
      const r = await C.updateStatus(bo.dataset.ref, "checked_out");
      if (r.ok) {
        bo.remove();
        msg.innerHTML = '<div class="notice ok">✓ Checked out: ' + C.esc(r.reservation.fullName) + ".</div>";
        sendStatusEmail(r.reservation, C.config).then(sent => {
          msg.firstChild.textContent += sent ? " Thank-you email sent." : " (Email could not be sent.)";
        });
      } else { bo.disabled = false; msg.innerHTML = '<div class="notice bad">' + C.esc(r.error) + "</div>"; }
    }
  });

  /* camera scanning: uses the browser's BarcodeDetector when available (Chrome on Android),
     otherwise falls back to the jsQR library (iPhone/Safari, Brave, desktop browsers). */
  function stopScan() {
    clearTimeout(scanTimer);
    if (scanStream) { scanStream.getTracks().forEach(t => t.stop()); scanStream = null; }
    $("scanVideo").classList.add("hidden");
  }
  $("camBtn").addEventListener("click", async () => {
    if (!guard()) return;
    const native = "BarcodeDetector" in window;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      $("verifyResult").innerHTML = '<div class="notice info">This browser can\'t open the camera. Open the page in Chrome or Safari, or type / paste the code instead.</div>';
      return;
    }
    if (!native && typeof window.jsQR !== "function") {
      $("verifyResult").innerHTML = '<div class="notice info">The QR scanner could not load. Check your internet connection, or type / paste the code instead.</div>';
      return;
    }
    stopScan();
    try {
      scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
    } catch (err) {
      $("verifyResult").innerHTML = '<div class="notice bad">Camera permission was denied. Allow the camera for this site in your browser settings, then try again.</div>';
      return;
    }
    const video = $("scanVideo");
    video.setAttribute("playsinline", "");
    video.muted = true;
    video.srcObject = scanStream;
    video.classList.remove("hidden");
    try { await video.play(); } catch (err) { /* some browsers start playback on their own */ }
    const det = native ? new BarcodeDetector({ formats: ["qr_code"] }) : null;
    const cv = document.createElement("canvas");
    const ctx = cv.getContext("2d", { willReadFrequently: true });
    const tick = async () => {
      if (!scanStream) return;
      try {
        let text = null;
        if (det) {
          const codes = await det.detect(video);
          if (codes.length) text = codes[0].rawValue;
        } else if (video.videoWidth) {
          const k = Math.min(1, 640 / video.videoWidth);
          cv.width = Math.round(video.videoWidth * k);
          cv.height = Math.round(video.videoHeight * k);
          ctx.drawImage(video, 0, 0, cv.width, cv.height);
          const img = ctx.getImageData(0, 0, cv.width, cv.height);
          const code = window.jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" });
          if (code && code.data) text = code.data;
        }
        if (text) { $("qrInput").value = text; stopScan(); verify(true); return; }
      } catch (e) { /* keep trying */ }
      scanTimer = setTimeout(tick, det ? 300 : 200);
    };
    tick();
  });

  /* ---------- settings ---------- */
  $("pinForm").addEventListener("submit", async e => {
    e.preventDefault();
    if (!guard()) return;
    const msg = $("pinMsg");
    msg.classList.remove("hidden");
    const r = await C.changePin($("oldPin").value, $("newPin").value);
    note(msg, r.ok ? "ok" : "bad", r.ok ? "PIN updated." : r.error);
    if (r.ok) { $("oldPin").value = ""; $("newPin").value = ""; }
  });

  // Show the dashboard only while Firebase says the staff account is signed in.
  showGate();
  C.onStaffChange(on => { staffOn = on; if (on) showApp(); else showGate(); });
})();
