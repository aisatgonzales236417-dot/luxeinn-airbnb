<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>Reviews — LuxeInn Staff</title>
  <link rel="icon" href="logo (2).jpg">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@600;700&family=Poppins:wght@400;500;600&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="styles.css">
  <link rel="stylesheet" href="app.css">
  <style>
    .rv-card { border: 1px solid #e3dccb; border-radius: 14px; padding: 16px; margin-bottom: 14px; background: #fff; }
    .rv-top { display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; align-items: center; }
    .rv-stars { color: #e0a100; font-size: 1.15rem; letter-spacing: 2px; }
    .rv-meta { font-size: .82rem; color: #5d6b7a; margin: 4px 0 10px; }
    .rv-comment { white-space: pre-wrap; margin: 0 0 12px; }
    .rv-actions { display: flex; gap: 8px; flex-wrap: wrap; }
    .rv-badge { font-size: .78rem; font-weight: 600; padding: 3px 10px; border-radius: 999px; }
    .rv-badge.pending { background: #fff3cd; color: #7a5b00; }
    .rv-badge.approved { background: #d9f2e3; color: #08793f; }
  </style>
</head>
<body class="app">

  <header class="app-nav">
    <div class="container">
      <a href="index.html" class="brand">
        <img src="logo (2).jpg" alt="LuxeInn logo" width="40">
        <span class="brand-name">LuxeInn Staff</span>
      </a>
      <nav class="links">
        <a href="index.html">Public site</a>
        <a href="staff.html">Reservations</a>
        <a href="#" id="signOutLink" class="hidden">Staff sign out</a>
      </nav>
    </div>
  </header>

  <main class="app-main">
    <div class="container">

      <section class="panel gate" id="gate">
        <h1 style="font-size:1.7rem">Staff access only</h1>
        <p class="sub" style="margin-bottom:16px">Please sign in to manage guest reviews.</p>
        <form id="gateForm" novalidate>
          <div class="field">
            <label for="pin">Staff PIN</label>
            <input id="pin" type="password" autocomplete="current-password">
          </div>
          <div id="gateMsg" class="notice bad hidden" role="alert"></div>
          <p style="margin-top:16px"><button class="btn" type="submit">Sign in</button></p>
        </form>
      </section>

      <div id="app" class="hidden">
        <h1>Reviews</h1>
        <p class="sub">Approve guest reviews before they appear on the public website.</p>

        <div class="panel">
          <div class="row" style="margin-bottom:14px">
            <label for="filter" style="font-size:.88rem;font-weight:500">Show</label>
            <select id="filter" style="width:auto">
              <option value="pending">Pending approval</option>
              <option value="approved">Published</option>
              <option value="all">All</option>
            </select>
          </div>
          <div id="listMsg" class="notice hidden" role="status"></div>
          <div id="list"></div>
        </div>
      </div>
    </div>
  </main>

  <script type="module">
    import { onStaffChange, signIn, signOut } from "./luxe-db.js";
    import { db } from "./firebase.js";
    import {
      collection, onSnapshot, doc, updateDoc, deleteDoc, deleteField
    } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g,
      c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

    let reviews = [];
    let unsub = null;

    function note(text, kind) {
      const m = $("listMsg");
      if (!text) { m.className = "notice hidden"; m.textContent = ""; return; }
      m.className = "notice " + kind;
      m.textContent = text;
    }

    function render() {
      const f = $("filter").value;
      const rows = reviews.filter(r =>
        f === "all" ? true : f === "approved" ? r.approved === true : r.approved !== true);
      if (!rows.length) {
        $("list").innerHTML = '<p class="empty">No reviews here yet.</p>';
        return;
      }
      $("list").innerHTML = rows.map(r => {
        const n = Math.max(0, Math.min(5, Number(r.rating) || 0));
        const stars = "★".repeat(n) + "☆".repeat(5 - n);
        const when = r.createdAt ? new Date(r.createdAt).toLocaleString() : "";
        const ok = r.approved === true;
        return '<div class="rv-card">' +
          '<div class="rv-top"><strong>' + esc(r.name) + '</strong>' +
          '<span class="rv-badge ' + (ok ? "approved" : "pending") + '">' + (ok ? "Published" : "Pending") + '</span></div>' +
          '<div class="rv-stars" aria-label="' + n + ' out of 5">' + stars + '</div>' +
          '<div class="rv-meta">' + esc(r.ref) + (when ? " · " + esc(when) : "") + '</div>' +
          '<p class="rv-comment">' + esc(r.comment) + '</p>' +
          '<div class="rv-actions">' +
          (ok
            ? '<button class="btn btn-ghost btn-xs" data-act="unpublish" data-ref="' + esc(r.ref) + '">Unpublish</button>'
            : '<button class="btn btn-xs" data-act="publish" data-ref="' + esc(r.ref) + '">Publish</button>') +
          '<button class="btn btn-ghost btn-xs" data-act="delete" data-ref="' + esc(r.ref) + '">Delete</button>' +
          '</div></div>';
      }).join("");
    }

    function start() {
      if (unsub) return;
      note("Loading reviews…", "info");
      unsub = onSnapshot(collection(db, "reviews"), snap => {
        reviews = snap.docs.map(d => Object.assign({ ref: d.id }, d.data()))
          .sort((a, b) => ((a.createdAt || "") < (b.createdAt || "") ? 1 : -1));
        note("", "");
        render();
      }, () => note("Could not load reviews. Check your connection and the Firestore rules.", "bad"));
    }
    function stop() { if (unsub) { unsub(); unsub = null; } reviews = []; }

    $("list").addEventListener("click", async e => {
      const b = e.target.closest("button[data-act]");
      if (!b) return;
      const ref = b.dataset.ref, act = b.dataset.act;
      if (act === "delete" && !confirm("Delete this review permanently?")) return;
      b.disabled = true;
      try {
        const rr = doc(db, "reviews", ref);
        if (act === "publish") await updateDoc(rr, { approved: true, token: deleteField() });
        else if (act === "unpublish") await updateDoc(rr, { approved: false });
        else if (act === "delete") await deleteDoc(rr);
      } catch (err) {
        b.disabled = false;
        note("Action failed. Please try again.", "bad");
      }
    });

    $("filter").addEventListener("change", render);

    $("gateForm").addEventListener("submit", async e => {
      e.preventDefault();
      const m = $("gateMsg");
      m.className = "notice info"; m.textContent = "Signing in…";
      const r = await signIn($("pin").value);
      if (r.ok) { m.className = "notice hidden"; $("pin").value = ""; }
      else { m.className = "notice bad"; m.textContent = r.error; }
    });

    $("signOutLink").addEventListener("click", e => { e.preventDefault(); signOut(); });

    onStaffChange(isStaff => {
      $("gate").classList.toggle("hidden", isStaff);
      $("app").classList.toggle("hidden", !isStaff);
      $("signOutLink").classList.toggle("hidden", !isStaff);
      if (isStaff) start(); else stop();
    });
  </script>
</body>
</html>
