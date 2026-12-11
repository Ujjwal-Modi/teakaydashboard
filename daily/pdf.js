// Sales Team Report: "PDF" button.
// Makes a PDF of whatever page is open (summary charts, sales person cards, a person's page or their
// date cards), with the dates, team and filters chosen. The PDF page is narrow (phone shaped) and
// everything is in one column, so it reads well on a mobile without zooming.
(function () {
  var PAGE_W = 100, PAGE_H = 178, M = 6;            // mm
  var W = PAGE_W - 2 * M;
  var RED = [192, 0, 0], GOLD = [176, 125, 31], INK = [33, 33, 33], MUTED = [110, 110, 110], LINE = [222, 222, 222], SOFT = [250, 245, 243];

  // ---------- read what is on screen ----------
  function clean(s) {
    return String(s == null ? "" : s)
      .replace(/[→←›‹]/g, "").replace(/[—–]/g, "-").replace(/×/g, "x").replace(/…/g, "...")
      .replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
      .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "")   // the PDF font only has Latin letters
      .replace(/\s+/g, " ").trim();
  }
  function txt(el) { return el ? clean(el.innerText || el.textContent) : ""; }
  function spaced(el) {
    var parts = [], w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) { var t = w.currentNode.nodeValue.trim(); if (t) parts.push(t); }
    return clean(parts.join(" "));
  }
  function isBad(el) { return !!el && (el.classList.contains("dw-bad") || !!el.querySelector(".dw-bad")); }
  function selText(id) { var s = document.getElementById(id); return s && s.selectedIndex >= 0 ? clean(s.options[s.selectedIndex].text) : ""; }

  function pageName() {
    if (state.person) return state.personDates && !isSingleDay() ? "Date cards" : "Sales person";
    return state.view === "people" ? "Sales person cards" : "Summary";
  }

  // Turns #content into a list of blocks to print
  function collect() {
    var blocks = [];
    var ledger = document.getElementById("ledger");
    if (ledger && !ledger.hidden) {
      blocks.push({ t: "tiles", items: Array.prototype.map.call(ledger.querySelectorAll(".dw-ledger__item"), function (it) {
        var dd = it.querySelector("dd");
        return { label: txt(it.querySelector("dt")), value: txt(dd), bad: isBad(dd) };
      }) });
    }
    function walk(parent) {
      Array.prototype.forEach.call(parent.children, function (el) {
        var c = el.classList;
        if (el.hidden || c.contains("dw-sortbar")) return;
        if (c.contains("dw-person-head")) {
          blocks.push({ t: "h1", text: txt(el.querySelector(".dw-person-name")), sub: txt(el.querySelector(".dw-sub")) });
        } else if (c.contains("dw-ptiles")) {
          blocks.push({ t: "tiles", items: Array.prototype.map.call(el.querySelectorAll(".dw-ptile"), function (it) {
            var dd = it.querySelector("dd");
            return { label: txt(it.querySelector("dt")), value: txt(dd), sub: txt(it.querySelector(".dw-ptile__sub")), bad: isBad(dd) };
          }) });
        } else if (c.contains("dw-homebar")) {
          blocks.push({ t: "h2", text: txt(el.querySelector(".dw-h2")) });
        } else if (c.contains("dw-charts")) {
          walk(el);
        } else if (c.contains("dw-chart")) {
          var title = el.querySelector(".dw-chart__title");
          var sub = txt(title && title.querySelector(".dw-chart__sub"));
          var name = txt(title).replace(sub, "").trim();
          var red = !!el.querySelector(".dw-vbar__fill--bad");
          var rows = Array.prototype.map.call(el.querySelectorAll(".dw-vbar"), function (b) {
            var t = clean(b.getAttribute("title")), k = t.lastIndexOf(": ");
            var label = k > 0 ? t.slice(0, k) : t, shown = k > 0 ? t.slice(k + 2) : "";
            var n = parseFloat(shown);
            return { label: label, shown: shown, v: isNaN(n) ? null : n };
          });
          blocks.push({ t: "chart", title: name, sub: sub, rows: rows, red: red });
        } else if (c.contains("dw-cards")) {
          Array.prototype.forEach.call(el.querySelectorAll(".dw-card"), function (card) { blocks.push(readCard(card)); });
        } else if (c.contains("dw-panel")) {
          var h = el.querySelector(".dw-h2");
          if (h) blocks.push({ t: "h2", text: txt(h) });
          var flags = el.querySelectorAll(".dw-flag");
          var detail = el.querySelectorAll(".dw-detail__item");
          if (flags.length) blocks.push({ t: "chips", items: Array.prototype.map.call(flags, txt) });
          else if (detail.length) blocks.push({ t: "pairs", items: Array.prototype.map.call(detail, function (d) {
            var dd = d.querySelector("dd");
            return { label: txt(d.querySelector("dt")), value: txt(dd) || "-", bad: isBad(dd) };
          }) });
          else {
            var copy = el.cloneNode(true), hh = copy.querySelector(".dw-h2");
            if (hh) hh.remove();
            var rest = spaced(copy);
            if (rest) blocks.push({ t: "p", text: rest });
          }
        } else if (c.contains("dw-empty")) {
          blocks.push({ t: "p", text: txt(el) });
        } else if (txt(el)) {
          blocks.push({ t: "p", text: txt(el) });
        }
      });
    }
    walk(document.getElementById("content"));
    return blocks;
  }
  function readCard(card) {
    var head = card.querySelector(".dw-card__head");
    var name = head && head.querySelector(".dw-name");
    var tags = head ? Array.prototype.map.call(head.querySelectorAll(".dw-teamlabel, .dw-type"), txt).filter(Boolean) : [];
    var count = head && head.querySelector(".dw-card__count");
    // each grid of numbers on the card is its own row (range cards have two)
    var stats = Array.prototype.map.call(card.querySelectorAll(".dw-stats"), function (grid) {
      return Array.prototype.map.call(grid.querySelectorAll(".dw-stat"), function (s) {
        var v = s.querySelector(".dw-stat__value");
        return { label: txt(s.querySelector(".dw-stat__label")), value: txt(v), bad: isBad(v) };
      });
    });
    var lines = [];
    Array.prototype.forEach.call(card.querySelectorAll(".dw-card__checks"), function (p) {
      var spans = p.querySelectorAll(":scope > span");
      if (!spans.length) { lines.push({ text: txt(p) }); return; }
      Array.prototype.forEach.call(spans, function (s) {
        var b = s.querySelector("b"), label = txt(b), rest = txt(s).replace(label, "").trim();
        lines.push({ label: label, text: rest, bad: isBad(s) || s.querySelector(".dw-plan--no") != null });
      });
    });
    return {
      t: "card",
      name: txt(name), tags: tags, count: txt(count),
      flagged: card.classList.contains("is-flagged"), off: card.classList.contains("is-off"),
      stats: stats, lines: lines,
      // check questions answered Yes ("Photo is wrong or missing", with "2 days" when several days are picked)
      yesPlain: !!card.querySelector(".dw-card__yes--plain"),
      yes: Array.prototype.map.call(card.querySelectorAll(".dw-card__yes li"), function (li) {
        var n = li.querySelector(".dw-card__yesn"), nt = txt(n);
        return { text: txt(li).replace(nt, "").trim(), n: nt };
      }),
      flags: Array.prototype.map.call(card.querySelectorAll(".dw-flag"), txt),
      remarks: txt(card.querySelector(".dw-card__remarks"))
    };
  }

  // ---------- write the PDF ----------
  function build(blocks) {
    var doc = new window.jspdf.jsPDF({ unit: "mm", format: [PAGE_W, PAGE_H], orientation: "portrait" });
    var y = M, page = 1;
    function color(c) { doc.setTextColor(c[0], c[1], c[2]); }
    function font(size, bold) { doc.setFont("helvetica", bold ? "bold" : "normal"); doc.setFontSize(size); }
    function lh(size) { return size * 0.3528 * 1.25; }        // line height in mm for a font size in pt
    function newPage() { footer(); doc.addPage([PAGE_W, PAGE_H], "portrait"); page++; y = M; }
    function room(h) { if (y + h > PAGE_H - M - 4) newPage(); }
    function footer() {
      font(7); color(MUTED);
      doc.text("Teakay · Sales Team Report", M, PAGE_H - 3);
      doc.text("Page " + page, PAGE_W - M, PAGE_H - 3, { align: "right" });
    }
    function para(text, size, bold, c, indent) {
      font(size, bold); color(c || INK);
      var lines = doc.splitTextToSize(text, W - (indent || 0));
      lines.forEach(function (l) { room(lh(size)); doc.text(l, M + (indent || 0), y + lh(size) * 0.78); y += lh(size); });
    }
    function wrapCount(text, size, bold, width) { font(size, bold); return doc.splitTextToSize(text, width).length; }

    // title block
    doc.setFillColor(RED[0], RED[1], RED[2]); doc.rect(0, 0, PAGE_W, 2, "F");
    y = M + 1;
    para("SALES TEAM REPORT", 15, true, RED);
    para(pageName(), 11, true, INK);
    var meta = [rangeLabel(state.range), selText("teamFilter"), state.mode === "avg" ? "Averages" : "Totals"];
    if (!state.person && state.view === "people") {
      if (selText("personFilter") && state.personFilter !== "all") meta.push(selText("personFilter"));
      if (state.typeFilter !== "all") meta.push(selText("typeFilter"));
      if (state.onlyFlagged) meta.push("Only red flags");
    }
    para(clean(meta.join(" · ")), 8.5, false, MUTED);
    var now = new Date();
    para("Made " + clean(now.toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })), 7.5, false, MUTED);
    y += 2;

    blocks.forEach(function (b) {
      if (b.t === "h1") {
        room(14); y += 1;
        para(b.text.toUpperCase(), 13, true, RED);
        if (b.sub) para(b.sub, 8.5, false, MUTED);
        y += 2;
      } else if (b.t === "h2") {
        room(12); y += 2;
        para(b.text.toUpperCase(), 10.5, true, INK);
        doc.setDrawColor(RED[0], RED[1], RED[2]); doc.setLineWidth(0.5); doc.line(M, y + 0.5, M + 12, y + 0.5);
        y += 3;
      } else if (b.t === "p") {
        para(b.text, 9, false, MUTED); y += 2;
      } else if (b.t === "tiles") {
        tiles(b.items); y += 2;
      } else if (b.t === "chips") {
        chips(b.items, M, W, false); y += 2;
      } else if (b.t === "pairs") {
        b.items.forEach(function (it) { pair(it.label, it.value, it.bad); }); y += 2;
      } else if (b.t === "chart") {
        chart(b); y += 3;
      } else if (b.t === "card") {
        card(b); y += 3;
      }
    });
    footer();
    return doc;

    // one line of centred text, made smaller until it fits the width
    function fitText(t, cx, yy, width, size, bold, c) {
      font(size, bold);
      while (size > 4.5 && doc.getTextWidth(t) > width) { size -= 0.5; font(size, bold); }
      color(c); doc.text(t, cx, yy, { align: "center" });
    }
    // two tiles per row: label over a big number
    function tiles(items) {
      var gap = 2, tw = (W - gap) / 2;
      for (var i = 0; i < items.length; i += 2) {
        var row = items.slice(i, i + 2);
        var hs = row.map(function (it) {
          return 3.5 + wrapCount(it.label.toUpperCase(), 6.5, true, tw - 4) * lh(6.5) + lh(13) + (it.sub ? wrapCount(it.sub, 7, false, tw - 4) * lh(7) : 0) + 2;
        });
        var h = Math.max.apply(null, hs);
        room(h + gap);
        row.forEach(function (it, j) {
          var x = M + j * (tw + gap), yy = y + 2.5;
          doc.setDrawColor(LINE[0], LINE[1], LINE[2]); doc.setLineWidth(0.2); doc.setFillColor(255, 255, 255);
          doc.roundedRect(x, y, tw, h, 1.2, 1.2, "FD");
          doc.setFillColor(RED[0], RED[1], RED[2]); doc.rect(x, y, tw, 0.6, "F");
          font(6.5, true); color(MUTED);
          doc.splitTextToSize(it.label.toUpperCase(), tw - 4).forEach(function (l) { doc.text(l, x + 2, yy + lh(6.5) * 0.8); yy += lh(6.5); });
          font(13, true); color(it.bad ? RED : INK);
          doc.text(it.value || "-", x + 2, yy + lh(13) * 0.8); yy += lh(13);
          if (it.sub) { font(7); color(MUTED); doc.splitTextToSize(it.sub, tw - 4).forEach(function (l) { doc.text(l, x + 2, yy + lh(7) * 0.8); yy += lh(7); }); }
        });
        y += h + gap;
      }
    }
    function pair(label, value, bad) {
      var lw = W * 0.45;
      var n = Math.max(wrapCount(label, 8, false, lw - 2), wrapCount(value, 8.5, true, W - lw));
      room(n * lh(8.5) + 1.5);
      font(8); color(MUTED); doc.text(doc.splitTextToSize(label, lw - 2), M, y + lh(8) * 0.8);
      font(8.5, true); color(bad ? RED : INK); doc.text(doc.splitTextToSize(value, W - lw), M + lw, y + lh(8.5) * 0.8);
      y += n * lh(8.5) + 1;
      doc.setDrawColor(LINE[0], LINE[1], LINE[2]); doc.setLineWidth(0.15); doc.line(M, y, M + W, y); y += 0.8;
    }
    // red flag chips, wrapping across the width; returns height when dry
    function chips(items, x0, width, dry) {
      // rows of chips; each chip is one line (shrunk to fit if very long)
      var size = 7.5, ch = lh(size) + 1.4, gap = 1.2, x = x0, rowY = 0, rows = 1;
      if (!dry && items.length) room(ch);
      items.forEach(function (t) {
        var fs = size;
        font(fs, true);
        while (fs > 5.5 && doc.getTextWidth(t) + 3 > width) { fs -= 0.5; font(fs, true); }
        var tw = Math.min(width, doc.getTextWidth(t) + 3);
        if (x > x0 && x + tw > x0 + width + 0.01) {
          x = x0; rows++;
          if (!dry) { y += ch + gap; room(ch); } else rowY += ch + gap;
        }
        if (!dry) {
          doc.setFillColor(253, 232, 232); doc.roundedRect(x, y, tw, ch, 0.8, 0.8, "F");
          color(RED); doc.text(t, x + 1.5, y + lh(fs) * 0.8 + 0.7, { maxWidth: width - 3 });
        }
        x += tw + gap;
      });
      if (!items.length) return 0;
      if (!dry) { y += ch; return 0; }
      return rowY + ch;
    }
    // horizontal bars, one row per date: easy to read on a narrow screen
    function chart(b) {
      var rowH = 5, labW = 25, valW = 11, barW = W - labW - valW - 2;
      var max = Math.max.apply(null, [0].concat(b.rows.map(function (r) { return r.v || 0; })));
      room(12 + Math.min(b.rows.length, 4) * rowH);
      font(10, true); color(INK); doc.text(b.title, M, y + 3.5);
      var tw = doc.getTextWidth(b.title + " ");
      font(7.5); color(MUTED); doc.text(b.sub, M + tw, y + 3.5);
      y += 6;
      var fill = b.red ? RED : GOLD;
      b.rows.forEach(function (r, i) {
        if (y + rowH > PAGE_H - M - 4) {
          newPage(); font(8.5, true); color(MUTED); doc.text(b.title + " (cont.)", M, y + 3); y += 5;
        }
        if (i % 2 === 0) { doc.setFillColor(SOFT[0], SOFT[1], SOFT[2]); doc.rect(M, y, W, rowH, "F"); }
        font(7.5); color(INK); doc.text(r.label, M + 1, y + 3.4);
        if (r.v) {
          doc.setFillColor(fill[0], fill[1], fill[2]);
          doc.rect(M + labW, y + 1, Math.max(0.6, (r.v / max) * barW), rowH - 2, "F");
        }
        font(7.5, true); color(b.red && r.v > 0 ? RED : r.v == null ? MUTED : INK);
        doc.text(r.shown || "-", M + W - 1, y + 3.4, { align: "right" });
        y += rowH;
      });
    }
    // one card: head, stats boxes, lines, red flags, remarks
    function card(c) {
      var pad = 2.5, iw = W - 2 * pad;
      var headSize = 10;
      function measure() {
        var h = pad + lh(headSize) * wrapCount(c.name, headSize, true, iw);
        if (c.tags.length || c.count) h += lh(7.5) + 0.5;
        h += c.stats.length * 11.5;
        c.lines.forEach(function (l) { h += wrapCount((l.label ? l.label + ": " : "") + l.text, 8, false, iw) * lh(8); });
        if (c.lines.length) h += 1;
        c.yes.forEach(function (it) { h += wrapCount(it.text + (it.n ? " (" + it.n + ")" : ""), 8, true, c.yesPlain ? iw : iw - 3) * lh(8); });
        if (c.yes.length) h += 1;
        if (c.flags.length) h += chips(c.flags, M + pad, iw, true) + 1.5;
        if (c.remarks) h += wrapCount(c.remarks, 7.5, false, iw) * lh(7.5) + 1;
        return h + pad - 1;
      }
      var h = measure();
      if (h <= PAGE_H - 2 * M - 4) room(h);
      var top = y, startPage = page;
      y += pad;
      font(headSize, true); color(c.off ? MUTED : INK);
      doc.splitTextToSize(c.name, iw).forEach(function (l) { doc.text(l, M + pad, y + lh(headSize) * 0.8); y += lh(headSize); });
      if (c.tags.length || c.count) {
        font(7.5); color(MUTED);
        var tagLine = c.tags.join(" · ");
        doc.text(tagLine, M + pad, y + lh(7.5) * 0.8);
        if (c.count) { font(7.5, true); color(RED); doc.text(c.count, M + W - pad, y + lh(7.5) * 0.8, { align: "right" }); }
        y += lh(7.5) + 0.5;
      }
      c.stats.forEach(function (row) {
        if (!row.length) return;
        y += 1;
        var sw = iw / row.length;
        doc.setDrawColor(LINE[0], LINE[1], LINE[2]); doc.setLineWidth(0.2);
        doc.roundedRect(M + pad, y, iw, 9.5, 1, 1, "S");
        row.forEach(function (s, k) {
          var cx = M + pad + sw * k + sw / 2;
          if (k) doc.line(M + pad + sw * k, y + 1, M + pad + sw * k, y + 8.5);
          fitText(s.label.toUpperCase(), cx, y + 3, sw - 1.5, 6, true, MUTED);
          fitText(s.value, cx, y + 7.6, sw - 1.5, 10, true, s.bad ? RED : INK);
        });
        y += 10.5;
      });
      c.lines.forEach(function (l) {
        var lines = doc.splitTextToSize((l.label ? l.label + ": " : "") + l.text, iw);
        lines.forEach(function (ln, k) {
          room(lh(8));
          if (k === 0 && l.label) {
            font(8, true); color(MUTED); doc.text(l.label + ":", M + pad, y + lh(8) * 0.8);
            var lw = doc.getTextWidth(l.label + ": ");
            font(8); color(l.bad ? RED : INK); doc.text(ln.slice(l.label.length + 2), M + pad + lw, y + lh(8) * 0.8);
          } else { font(8); color(l.bad ? RED : INK); doc.text(ln, M + pad, y + lh(8) * 0.8); }
          y += lh(8);
        });
      });
      if (c.lines.length) y += 1;
      c.yes.forEach(function (it) {
        var full = it.text + (it.n ? " (" + it.n + ")" : "");
        font(8, true);
        var ind = c.yesPlain ? 0 : 3;
        doc.splitTextToSize(full, iw - ind).forEach(function (ln, k) {
          room(lh(8));
          color(RED); font(8, true);
          if (k === 0 && !c.yesPlain) { doc.setFillColor(RED[0], RED[1], RED[2]); doc.circle(M + pad + 0.9, y + lh(8) * 0.55, 0.6, "F"); }
          var main = ln, extra = "";
          var cut = it.n ? ln.lastIndexOf(" (" + it.n + ")") : -1;
          if (cut >= 0) { main = ln.slice(0, cut); extra = ln.slice(cut); }
          doc.text(main, M + pad + ind, y + lh(8) * 0.8);
          if (extra) { var mw = doc.getTextWidth(main); font(8); color(MUTED); doc.text(extra, M + pad + ind + mw, y + lh(8) * 0.8); }
          y += lh(8);
        });
      });
      if (c.yes.length) y += 1;
      if (c.flags.length) { y += 0.5; chips(c.flags, M + pad, iw, false); y += 1; }
      if (c.remarks) { para(c.remarks, 7.5, false, MUTED, pad); y += 1; }
      y += pad - 1;
      if (page === startPage) {
        doc.setDrawColor(LINE[0], LINE[1], LINE[2]); doc.setLineWidth(0.25);
        doc.roundedRect(M, top, W, y - top, 1.5, 1.5, "S");
        if (c.flagged) { doc.setFillColor(RED[0], RED[1], RED[2]); doc.rect(M, top + 0.6, 0.8, y - top - 1.2, "F"); }
      }
    }
  }

  // ---------- button ----------
  var loading = null;
  function loadLib() {
    if (window.jspdf) return Promise.resolve();
    if (loading) return loading;
    loading = new Promise(function (ok, fail) {
      var s = document.createElement("script");
      s.src = "vendor/jspdf.umd.min.js";
      s.onload = ok; s.onerror = function () { loading = null; fail(new Error("Could not load the PDF maker")); };
      document.head.appendChild(s);
    });
    return loading;
  }
  function fileName() {
    var who = state.person ? displayName(state.person) + (state.personDates && !isSingleDay() ? " dates" : "") : pageName();
    var r = state.range ? (state.range.from === state.range.to ? state.range.from : state.range.from + " to " + state.range.to) : "";
    return ("Sales Team Report - " + who + " - " + r).replace(/[\\/:*?"<>|]+/g, "-").trim() + ".pdf";
  }
  var btn = document.getElementById("pdfBtn");
  if (!btn) return;
  btn.addEventListener("click", function () {
    if (btn.disabled) return;
    if (!state.days.length) return;
    var label = btn.innerHTML;
    btn.disabled = true; btn.textContent = "Making PDF…";
    loadLib().then(function () {
      var doc = build(collect());
      doc.save(fileName());
    }).catch(function (e) {
      if (window.console) console.error(e);
      btn.textContent = "PDF failed, try again";
      return new Promise(function (ok) { setTimeout(ok, 2500); });
    }).then(function () { btn.disabled = false; btn.innerHTML = label; });
  });
  window.__salesPdf = { collect: collect, build: build, fileName: fileName };
})();
