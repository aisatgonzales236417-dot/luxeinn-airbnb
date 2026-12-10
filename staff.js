/* Staff page: access gate, reservation management, QR verification, check-in */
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
      if (n) note($("listMsg"), "info", n + " unconfirmed request(s) older than " + C.config.pendingHours + " hours were cancelled automatically.");
      if (n) $("listMsg").classList.remove("hidden");
    }, () => { note($("listMsg"), "bad", "Could not load reservations. Check your connection and the Firestore rules."); $("listMsg").classList.remove("hidden"); });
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
  function renderList() {
    const all = cache;
    if (!all) return;
    const today = C.todayStr();
    const arrivals = all.filter(r => r.status === "confirmed" && r.checkIn === today);
    const inHouse = all.filter(r => r.status === "checked_in");
    const leaving = all.filter(r => r.status === "checked_in" && r.checkOut <= today);
    const line = r => C.esc(r.fullName) + " (" + C.esc(r.ref) + (r.arrivalTime ? ", arrives " + C.esc(r.arrivalTime) : "") + ")";
    const part = (title, arr) => "<p><strong>" + title + " (" + arr.length + "):</strong> " + (arr.map(line).join("; ") || "—") + "</p>";
    $("todayPanel").innerHTML = "<h2>Today · " + C.esc(today) + "</h2>" + part("Arriving today", arrivals) + part("Currently staying", inHouse) + part("Due to check out", leaving);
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
        return "<tr><td><strong>" + C.esc(r.ref) + "</strong></td>" +
          "<td>" + C.esc(r.fullName) + "<br><small>" + C.esc(r.email) + "<br>" + C.esc(r.phone) + "</small></td>" +
          "<td>" + C.esc(r.checkIn) + " → " + C.esc(r.checkOut) + "<br><small>" + (r.arrivalTime ? "Arrival " + C.esc(r.arrivalTime) + " · " : "") + r.nights + " night(s) · " + C.fmtMoney(r.total) + "</small></td>" +
          "<td>" + r.guests + "</td>" +
          '<td><span class="badge ' + r.status + '">' + C.STATUS_LABEL[r.status] + "</span></td>" +
          "<td>" + (["pending","rejected","cancelled"].includes(r.status) ? "—" : '<span class="badge pay-' + ps + '">' + C.PAYMENT_LABEL[ps] + "</span><br><small>DP " + C.fmtMoney(r.downpayment != null ? r.downpayment : C.downpaymentFor(r.total)) + "</small><br>" + (r.proofImage ? '<button class="btn btn-xs btn-ghost" data-proof="' + C.esc(r.ref) + '">View proof</button> ' : "") + payBtns.join("")) + "</td>" +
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

  $("listBody").addEventListener("click", async e => {
    const b = e.target.closest("button");
    if (!b || !guard()) return;
    let r;
    if (b.dataset.proof) {
      const rec = (cache || []).find(x => x.ref === b.dataset.proof);
      if (!rec || !rec.proofImage) return;
      const ov = document.createElement("div");
      ov.className = "proof-overlay";
      ov.innerHTML = '<div class="proof-card"><p><strong>' + C.esc(rec.fullName) + "</strong> · " + C.esc(rec.ref) +
        (rec.proofAt ? "<br><small>Uploaded " + C.esc(new Date(rec.proofAt).toLocaleString()) + "</small>" : "") +
        '</p><img alt="Proof of payment"><p><button class="btn btn-xs" type="button">Close</button></p></div>';
      ov.querySelector("img").src = rec.proofImage;
      ov.addEventListener("click", ev => { if (ev.target === ov || ev.target.tagName === "BUTTON") ov.remove(); });
      document.body.appendChild(ov);
      return;
    }
    if (b.dataset.pay) {
      const pr = await C.setPayment(b.dataset.ref, b.dataset.pay);
      const m = $("listMsg");
      m.classList.remove("hidden");
      note(m, pr.ok ? "ok" : "bad", pr.ok ? "Saved: " + pr.reservation.ref + " payment is now " + C.PAYMENT_LABEL[pr.reservation.paymentStatus] + "." : pr.error);
      if (pr.ok && ["dp_paid", "paid"].includes(pr.reservation.paymentStatus)) {
        // automatic reply to the guest: payment confirmed
        sendStatusEmail(pr.reservation, C.config, pr.reservation.paymentStatus).then(sent => {
          m.textContent += sent ? " Email sent to the guest." : " (Email could not be sent.)";
        });
      }
      return;
    }
    if (b.dataset.status) {
      if (b.dataset.status === "cancelled" && !confirm("Cancel this reservation?")) return;
      if (b.dataset.status === "rejected" && !confirm("Reject this reservation?")) return;
      r = await C.updateStatus(b.dataset.ref, b.dataset.status);
    } else if (b.dataset.checkin) {
      r = await C.recordCheckIn(b.dataset.checkin);
    } else return;
    const msg = $("listMsg");
    msg.classList.remove("hidden");
    note(msg, r.ok ? "ok" : "bad", r.ok ? "Saved: " + r.reservation.ref + " is now " + C.STATUS_LABEL[r.reservation.status] + "." : r.error);
    if (r.ok && b.dataset.status) {
      // email the guest about the decision (approve / reject / cancel)
      sendStatusEmail(r.reservation, C.config).then(sent => {
        if (["confirmed", "rejected", "cancelled"].includes(r.reservation.status))
          msg.textContent += sent ? " Email sent to the guest." : " (Email could not be sent.)";
      });
    }
    renderList();
  });

  $("csvBtn").addEventListener("click", async () => {
    const all = await C.listAll();
    if (!all) { guard(); return; }
    const q = v => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
    const head = ["Ref", "Name", "Email", "Phone", "Check-in", "Check-out", "Guests", "Nights", "Total", "Status", "Created", "Checked in at"];
    const lines = [head.map(q).join(",")].concat(all.map(r =>
      [r.ref, r.fullName, r.email, r.phone, r.checkIn, r.checkOut, r.guests, r.nights, r.total, r.status, r.createdAt, r.checkedInAt || ""].map(q).join(",")));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    a.download = "luxeinn-reservations.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  });

  /* ---------- QR verification + check-in ---------- */
  async function verify(auto) {
    if (!guard()) return;
    const box = $("verifyResult");
    const out = await C.verifyQr($("qrInput").value);
    if (!out.ok) {
      box.innerHTML = '<div class="notice bad" role="alert"><strong>✕ Rejected.</strong> ' + C.esc(out.error) + "</div>";
      return;
    }
    const r = out.reservation;
    box.innerHTML = '<div class="notice ok"><strong>✓ Valid reservation</strong></div>' +
      '<div class="res-card" style="margin-top:12px"><p class="ref-code">' + C.esc(r.ref) + "</p>" +
      '<p><span class="badge ' + r.status + '">' + C.STATUS_LABEL[r.status] + "</span></p><dl>" +
      "<dt>Guest</dt><dd>" + C.esc(r.fullName) + "</dd>" +
      "<dt>Stay</dt><dd>" + C.esc(r.checkIn) + " → " + C.esc(r.checkOut) + "</dd>" +
      "<dt>Guests</dt><dd>" + r.guests + "</dd>" +
      "<dt>Contact</dt><dd>" + C.esc(r.phone) + "</dd>" +
      "<dt>Payment</dt><dd>" + C.PAYMENT_LABEL[r.paymentStatus || "unpaid"] + "</dd></dl>" +
      (r.status === "confirmed"
        ? '<button class="btn" id="doCheckIn" data-ref="' + C.esc(r.ref) + '">Record check-in</button><div id="ciMsg"></div>'
        : '<div class="notice info">Already checked in' + (r.checkedInAt ? " at " + C.esc(new Date(r.checkedInAt).toLocaleString()) : "") + ".</div>") +
      "</div>";
    // Camera scan of a valid, confirmed reservation: record the check-in right away.
    if (auto === true && r.status === "confirmed") {
      const done = await C.recordCheckIn(r.ref);
      const b = $("doCheckIn");
      if (done.ok) {
        if (b) b.remove();
        $("ciMsg").innerHTML = '<div class="notice ok">✓ Checked in automatically: ' + C.esc(done.reservation.fullName) + ".</div>";
      } else {
        $("ciMsg").innerHTML = '<div class="notice bad">' + C.esc(done.error) + "</div>";
      }
    }
  }
  $("verifyBtn").addEventListener("click", verify);
  $("qrInput").addEventListener("keydown", e => { if (e.key === "Enter") verify(); });
  $("verifyResult").addEventListener("click", async e => {
    const b = e.target.closest("#doCheckIn");
    if (!b || !guard()) return;
    const r = await C.recordCheckIn(b.dataset.ref);
    if (r.ok) {
      b.remove();
      $("ciMsg").innerHTML = '<div class="notice ok">✓ Check-in recorded for ' + C.esc(r.reservation.fullName) + ".</div>";
    } else {
      $("ciMsg").innerHTML = '<div class="notice bad">' + C.esc(r.error) + "</div>";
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
