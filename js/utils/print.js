/* ============================================================
   print.js  v26
   ============================================================
   TWO document types:

   1. THERMAL RECEIPT (80 mm)
      - printReceipt()            → prints at counter
      - generateReceiptBase64()   → PDF base64 for SQL INSERT
      - No barcode on thermal (clean customer receipt)

   2. FOLDER DOCUMENT (A5, 148 × 210 mm)
      - generateFolderDocBase64() → A5 PDF base64 for folder drop
      - Has Code 128B barcode (Canvas PNG) so WinRx auto-attaches it
      - Uses window.electronAPI.generateA5Pdf() IPC (main.js)
   ============================================================ */

const Print = (() => {

  /* ── Code 128B encoding ────────────────────────────────────
     WinRx document inbox uses Code 128, not Code 39.
     Each entry = [b1,s1,b2,s2,b3,s3] bar/space widths (units).
     Non-stop symbols: 6 elements totalling 11 units each.
     Start A=103, Start B=104, Start C=105.
     Stop = separate 7-element pattern totalling 13 units.   */
  const C128 = [
    [2,1,2,2,2,2],[2,2,2,1,2,2],[2,2,2,2,2,1],[1,2,1,2,2,3], // 0-3
    [1,2,1,3,2,2],[1,3,1,2,2,2],[1,2,2,2,1,3],[1,2,2,3,1,2], // 4-7
    [1,3,2,2,1,2],[2,2,1,2,1,3],[2,2,1,3,1,2],[2,3,1,2,1,2], // 8-11
    [1,1,2,2,3,2],[1,2,2,1,3,2],[1,2,2,2,3,1],[1,1,3,2,2,2], // 12-15
    [1,2,3,1,2,2],[1,2,3,2,2,1],[2,2,3,2,1,1],[2,2,1,1,3,2], // 16-19
    [2,2,1,2,3,1],[2,1,3,2,1,2],[2,2,3,1,1,2],[3,1,2,1,3,1], // 20-23
    [3,1,1,2,2,2],[3,2,1,1,2,2],[3,2,1,2,2,1],[3,1,2,2,1,2], // 24-27
    [3,2,2,1,1,2],[3,2,2,2,1,1],[2,1,2,1,2,3],[2,1,2,3,2,1], // 28-31
    [2,3,2,1,2,1],[1,1,1,3,2,3],[1,3,1,1,2,3],[1,3,1,3,2,1], // 32-35
    [1,1,2,3,1,3],[1,3,2,1,1,3],[1,3,2,3,1,1],[2,1,1,3,1,3], // 36-39
    [2,3,1,1,1,3],[2,3,1,3,1,1],[1,1,2,1,3,3],[1,1,2,3,3,1], // 40-43
    [1,3,2,1,3,1],[1,1,3,1,2,3],[1,1,3,3,2,1],[1,3,3,1,2,1], // 44-47
    [3,1,3,1,2,1],[2,1,1,3,3,1],[2,3,1,1,3,1],[2,1,3,1,1,3], // 48-51
    [2,1,3,3,1,1],[2,1,3,1,3,1],[3,1,1,1,2,3],[3,1,1,3,2,1], // 52-55
    [3,3,1,1,2,1],[3,1,2,1,1,3],[3,1,2,3,1,1],[3,3,2,1,1,1], // 56-59
    [3,1,4,1,1,1],[2,2,1,4,1,1],[4,3,1,1,1,1],[1,1,1,2,2,4], // 60-63
    [1,1,1,4,2,2],[1,2,1,1,2,4],[1,2,1,4,2,1],[1,4,1,1,2,2], // 64-67
    [1,4,1,2,2,1],[1,1,2,2,1,4],[1,1,2,4,1,2],[1,2,2,1,1,4], // 68-71
    [1,2,2,4,1,1],[1,4,2,1,1,2],[1,4,2,2,1,1],[2,4,1,2,1,1], // 72-75
    [2,2,1,1,1,4],[4,1,3,1,1,1],[2,4,1,1,1,2],[1,3,4,1,1,1], // 76-79
    [1,1,1,2,4,2],[1,2,1,1,4,2],[1,2,1,2,4,1],[1,1,4,2,1,2], // 80-83
    [1,2,4,1,1,2],[1,2,4,2,1,1],[4,1,1,2,1,2],[4,2,1,1,1,2], // 84-87
    [4,2,1,2,1,1],[2,1,2,1,4,1],[2,1,4,1,2,1],[4,1,2,1,2,1], // 88-91
    [1,1,1,1,4,3],[1,1,1,3,4,1],[1,3,1,1,4,1],[1,1,4,1,1,3], // 92-95
    [1,1,4,3,1,1],[4,1,1,1,1,3],[4,1,1,3,1,1],[1,1,3,1,4,1], // 96-99
    [1,1,4,1,3,1],[3,1,1,1,4,1],[4,1,1,1,3,1],[2,1,1,4,1,2], // 100-103 (103=START A)
    [2,1,1,2,1,4],[2,1,1,2,3,2],                               // 104=START B, 105=START C
  ];
  const C128_STOP = [2,3,3,1,1,1,2]; // 13 modules, 7 elements (bar-space-…-bar)

  /* ── Helpers ───────────────────────────────────────────────*/

  function esc(v) {
    return String(v ?? '')
      .replace(/&/g,'&amp;').replace(/</g,'&lt;')
      .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  function safeImg(v) {
    return /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(String(v||'')) ? v : '';
  }

  /* ── Barcode helpers ──────────────────────────────────────────
     WinRx uses TWO separate pieces of information:

     BARS encode  → "RCPT{PHN}"  e.g. "RCPT9876543210"
       Short machine-readable ID — what WinRx scans to match the patient.
       Encoding the full label makes bars too wide and WinRx won't read it.

     TEXT label   → "RCPT{PHN} - {GIVEN} {SURNAME} {DD-Mon-YYYY}"
       Human-readable, printed above the bars for staff reference.
  ─────────────────────────────────────────────────────────────── */
  var MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

  /* What gets ENCODED in the barcode bars — RCPT{PHN}
     e.g. "RCPT6047053644" — WinRx BatchScan matches on this to auto-attach. */
  function getRxBarcodeEncoded(items, patient) {
    if (patient && patient.phn) return 'RCPT' + String(patient.phn).trim();
    var rx = (items||[]).find(function(i){ return i.item_type === 'RX' && i.rx_number; });
    return rx ? ('RCPT' + rx.rx_number) : null;
  }

  /* Human-readable TEXT LABEL shown above the bars
     e.g. "RCPT6047053644 - PATIENT TEST 01-Jan-2010" */
  function getRxBarcodeLabel(items, patient) {
    if (patient && patient.phn) {
      var phn  = String(patient.phn).trim();
      var giv  = String(patient.given_name || '').toUpperCase();
      var sur  = String(patient.surname    || '').toUpperCase();
      var name = [giv, sur].filter(Boolean).join(' ');
      var dob  = '';
      if (patient.dob) {
        var dobStr = String(patient.dob).slice(0, 10);
        var parts  = dobStr.split('-');
        if (parts.length === 3) {
          var yr = parseInt(parts[0]), mo = parseInt(parts[1]) - 1, dy = parseInt(parts[2]);
          if (!isNaN(yr) && !isNaN(mo) && !isNaN(dy))
            dob = ' ' + String(dy).padStart(2,'0') + '-' + MONTHS[mo] + '-' + yr;
        }
      }
      return 'RCPT' + phn + (name ? ' - ' + name : '') + dob;
    }
    return getRxBarcodeEncoded(items, patient) || '';
  }

  /* Backward-compat alias used by filename generation */
  function getRxBarcodeValue(items, patient) {
    return getRxBarcodeLabel(items, patient);
  }

  /* Filename: RCPT{RxNum}{Branch}.pdf — e.g. RCPT60004A.pdf */
  function barcodeFilename(bcVal) {
    return bcVal.replace(/[^a-zA-Z0-9_\-]/g, '_') + '.pdf';
  }

  /* ── Code 128B PNG (Canvas) ────────────────────────────────
     Generates a raster PNG via Canvas — embeds as a real bitmap
     in the PDF so any barcode reader (software or scanner) can
     read it reliably. SVG paths in PDFs are not scannable.

     mw   = module width in px (4 px ≈ 1 mm at 96 dpi)
     barH = bar height in px                                   */
  /* code128png(encodedText, mw, barH, displayText)
     encodedText  — string that gets encoded into bars (keep short)
     displayText  — human-readable label printed above bars (can be longer)
                    defaults to encodedText if not supplied               */
  function code128png(text, mw, barH, displayText) {
    mw   = mw   || 4;
    barH = barH || 100;
    try {
      /* Build Code 128B symbol array */
      var data = [];
      for (var i = 0; i < text.length; i++) {
        var v = text.charCodeAt(i) - 32;
        if (v < 0 || v > 95) return null;
        data.push(v);
      }
      if (!data.length) return null;

      /* Check digit: START_B(104) + Σ(position × value) mod 103 */
      var check = 104;
      for (var i = 0; i < data.length; i++) check += (i + 1) * data[i];
      check = check % 103;

      /* All symbol patterns in sequence */
      var syms = [C128[104]];
      for (var i = 0; i < data.length; i++) syms.push(C128[data[i]]);
      syms.push(C128[check]);
      syms.push(C128_STOP);

      /* Calculate total barcode body width in modules */
      var bodyMods = 0;
      for (var s = 0; s < syms.length; s++)
        for (var m = 0; m < syms[s].length; m++) bodyMods += syms[s][m];

      var quiet  = 10;           // 10-module quiet zone each side
      var totalMods = quiet + bodyMods + quiet;
      var textH  = 20;           // px above barcode for text label
      var totalW = totalMods * mw;
      var totalH = textH + barH;

      var canvas = document.createElement('canvas');
      canvas.width  = totalW;
      canvas.height = totalH;
      var ctx = canvas.getContext('2d');

      /* White background */
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, totalW, totalH);

      /* Text label ABOVE barcode — show displayText (full label) not just encoded value */
      ctx.fillStyle = '#000000';
      ctx.font = '14px Arial,Helvetica,sans-serif';
      ctx.fillText(displayText || text, quiet * mw, 14);

      /* Draw bars */
      ctx.fillStyle = '#000000';
      var px = quiet * mw;
      for (var s = 0; s < syms.length; s++) {
        var pat = syms[s];
        for (var m = 0; m < pat.length; m++) {
          var w = pat[m] * mw;
          if (m % 2 === 0) ctx.fillRect(px, textH, w, barH); // even = bar
          px += w;
        }
      }

      return canvas.toDataURL('image/png');
    } catch (e) {
      console.warn('code128png failed:', e.message);
      return null;
    }
  }

  /* ── Pharmacy config ───────────────────────────────────────*/

  async function loadPharmacy() {
    var keys = [
      'pharmacy_name','pharmacy_address','pharmacy_city','pharmacy_province',
      'pharmacy_postal','pharmacy_phone','pharmacy_website','pharmacy_gst_number',
      'receipt_header_msg','receipt_footer_msg',
      // Receipt layout customisation
      'receipt_paper_width','receipt_font','receipt_font_size','receipt_separator',
      'receipt_title',
      'receipt_show_logo','receipt_show_header_msg',
      'receipt_show_patient_name','receipt_show_patient_phn',
      'receipt_show_rx_number','receipt_show_din',
      'receipt_show_tax_detail','receipt_show_staff','receipt_show_txn_id',
      'receipt_show_footer_msg',
    ];
    var settings = await Config.getAll();
    var vals = keys.map(function(key) { return settings[key]; });
    var bool = function(v, def) { return v !== null && v !== undefined && v !== '' ? v === 'true' : def; };
    return {
      name:      vals[0] || 'Pharmacy POS',
      addrLine:  [vals[1],vals[2],vals[3],vals[4]].filter(Boolean).map(esc).join(', '),
      phone:     vals[5] || '',
      website:   vals[6] || '',
      gstNum:    vals[7] || '',
      headerMsg: vals[8] || '',
      footerMsg: vals[9] || '',
      footerImage: /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(settings.receipt_footer_image || '')
        ? settings.receipt_footer_image : '',
      logo:      safeImg(localStorage.getItem('pharmacy_logo_data') || ''),
      brand:     (typeof window !== 'undefined' && window.BRAND_KIT) ? window.BRAND_KIT : { primary:'#1e4031' },
      // Layout
      paperWidth:      vals[10] || '80',
      font:            vals[11] || 'courier',
      fontSize:        parseInt(vals[12]) || 11,
      separator:       vals[13] || 'dashed',
      title:           vals[14] || 'RECEIPT',
      showLogo:        bool(vals[15], true),
      showHeaderMsg:   bool(vals[16], true),
      showPatientName: bool(vals[17], true),
      showPatientPhn:  bool(vals[18], false),
      showRxNumber:    bool(vals[19], true),
      showDin:         bool(vals[20], false),
      showTaxDetail:   bool(vals[21], true),
      showStaff:       bool(vals[22], true),
      showTxnId:       bool(vals[23], true),
      showFooterMsg:   bool(vals[24], true),
    };
  }

  /* Build the separator line based on pharmacy setting */
  function buildSep(ph) {
    var style = ph.separator || 'dashed';
    if (style === 'stars')  return '<div style="text-align:center;letter-spacing:2px;margin:5px 0;font-size:9px;">* * * * * * * * * * * * * * * * *</div>';
    if (style === 'equals') return '<div style="text-align:center;letter-spacing:2px;margin:5px 0;font-size:9px;">= = = = = = = = = = = = = = = = =</div>';
    if (style === 'solid')  return '<hr class="rd" style="border-top:1px solid #000;"/>';
    return '<hr class="rd"/>'; // dashed (default)
  }

  /* ── Shared HTML fragment builders ────────────────────────*/

  // revealRx=true → show the real drug name (item.drug_name) on internal WinRx
  // documents; default false → patient-facing privacy label (item.description).
  function buildItemRows(items, revealRx) {
    var html = '';
    (items||[]).forEach(function(item) {
      var isRx  = item.item_type === 'RX';
      var isDsc = item.item_type === 'DISCOUNT';
      var badge = isRx ? '[Rx] ' : isDsc ? '[-] ' : '';
      var qty   = Number(item.quantity||1);
      var label = (revealRx && item.drug_name) ? item.drug_name : item.description;
      html += '<div class="ri">' +
        '<span class="rin">' + badge + esc(label) + (qty>1?' x'+qty:'') + '</span>' +
        '<span class="rip">' + Tax.fmt(Number(item.line_total||0)) + '</span>' +
        '</div>';
      if (isRx && item.rx_number) {
        html += '<div class="rrx">Rx# ' + esc(item.rx_number) +
          (item.branch_code ? '-'+esc(item.branch_code) : '') + '</div>';
      }
    });
    return html;
  }

  /* Card / authorisation details captured from the Clover terminal.
     Stored as JSON on payments.card_details (see db.js addPayment); only the
     last 4 digits are ever held, never the full PAN. Every field is optional —
     EMV app label / AID appear for chip and contactless only, and nothing at
     all is printed for cash, AR or a card paid before 1.4.11. */
  function _cardBlock(p) {
    var d = p && p.card_details;
    if (!d) return '';
    if (typeof d === 'string') {
      try { d = JSON.parse(d); } catch (_) { return ''; }
    }
    if (!d || typeof d !== 'object') return '';

    var ENTRY = {
      SWIPED: 'Swiped', KEYED: 'Manual entry', MANUAL: 'Manual entry',
      CONTACTLESS: 'Contactless', EMV_CONTACT: 'Chip', EMV_CONTACTLESS: 'Contactless',
      VAULTED: 'Stored card',
    };
    var rows = [];
    function row(label, value) {
      if (value == null || String(value).trim() === '') return;
      rows.push('<div class="rtl cd"><span>' + esc(label) + '</span><span>' + esc(String(value)) + '</span></div>');
    }

    var brand = d.cardType || d.tenderLabel;
    if (brand && d.last4)      row(String(brand), '**** **** **** ' + d.last4);
    else if (brand)            row('Card', String(brand));
    else if (d.last4)          row('Card', '**** **** **** ' + d.last4);

    row('Entry',      d.entryType ? (ENTRY[String(d.entryType).toUpperCase()] || d.entryType) : null);
    row('Auth code',  d.authCode);
    row('Reference',  d.referenceId);
    row('Trans #',    d.transactionNo);
    row('App',        d.appLabel);
    row('AID',        d.aid);
    row('CVM',        d.cvm);
    if (d.tipAmount != null && Number(d.tipAmount) > 0) row('Tip', Tax.fmt(Number(d.tipAmount) / 100));

    if (!rows.length) return '';
    return '<div class="cdw">' + rows.join('') + '</div>';
  }

  function buildPaymentRows(payments) {
    return (payments||[]).map(function(p) {
      return '<div class="rtl"><span>Paid (' + esc(p.method) + ')</span>' +
             '<span>' + Tax.fmt(Number(p.amount||0)) + '</span></div>' +
             _cardBlock(p);
    }).join('');
  }

  function buildTotals(txn, payments) {
    var gstPct  = (Tax.gstRate()*100).toFixed(1).replace(/\.0$/,'');
    var pstPct  = (Tax.pstRate()*100).toFixed(1).replace(/\.0$/,'');
    var paid    = (payments||[]).reduce(function(s,p){ return s+Number(p.amount||0); }, 0);
    var hasCash = (payments||[]).some(function(p){ return String(p.method||'').toUpperCase()==='CASH'; });
    var change  = Tax.round2(paid - Number(txn.total_amount||0));
    var html =
      '<div class="rtl"><span>Subtotal</span><span>' + Tax.fmt(Number(txn.subtotal||0)) + '</span></div>' +
      (Number(txn.gst_amount||0)>0 ? '<div class="rtl"><span>GST (' + gstPct + '%)</span><span>' + Tax.fmt(Number(txn.gst_amount||0)) + '</span></div>' : '') +
      (Number(txn.pst_amount||0)>0 ? '<div class="rtl"><span>PST (' + pstPct + '%)</span><span>' + Tax.fmt(Number(txn.pst_amount||0)) + '</span></div>' : '') +
      '<div class="rtl grand"><span>TOTAL</span><span>' + Tax.fmt(Number(txn.total_amount||0)) + '</span></div>' +
      '<hr class="rd"/>' +
      buildPaymentRows(payments) +
      (hasCash && change > 0 ? '<div class="rtl"><span>Change</span><span>' + Tax.fmt(change) + '</span></div>' : '') +
      (Number(txn.balance_owing||0) > 0 ? '<div class="rtl" style="color:red;"><span>BALANCE OWING</span><span>' + Tax.fmt(Number(txn.balance_owing||0)) + '</span></div>' : '');
    return html;
  }

  function buildRphBlock(rphInfo) {
    if (!rphInfo) return '';
    var sig  = safeImg(rphInfo.signatureDataUrl || '');
    var chk  = function(v) { return v ? '☑' : '☐'; };
    var counselling =
      chk(rphInfo.counselledAllergies)   + ' Allergies reviewed &nbsp; ' +
      chk(rphInfo.counselledSideEffects) + ' Side effects discussed &nbsp; ' +
      chk(rphInfo.counselledNewRx)       + ' New Rx counselled';
    return '<hr class="rd"/>' +
      '<div style="font-size:10px;margin:4px 0 6px;">' +
        '<div style="font-weight:bold;margin-bottom:4px;">Counselling &amp; Allergy Check (RPh):</div>' +
        '<div style="margin-bottom:6px;line-height:1.6;">' + counselling + '</div>' +
        (sig ? '<img src="' + sig + '" style="height:36px;max-width:100%;display:block;margin-bottom:2px;"/>' : '<div style="height:22px;"></div>') +
        '<div style="border-top:1px solid #000;padding-top:2px;">' +
          esc(rphInfo.name || '') +
          (rphInfo.license ? ' &nbsp;·&nbsp; Lic# ' + esc(rphInfo.license) : '') +
        '</div>' +
      '</div>';
  }

  /* ══════════════════════════════════════════════════════════
     THERMAL RECEIPT (80 mm)
     No barcode — clean counter receipt for the customer.
     ══════════════════════════════════════════════════════════*/

  async function generateReceiptHTML(txn, items, payments, patient, rphInfo, revealRx, printed = false) {
    var ph   = await loadPharmacy();
    var date = new Date(txn.transaction_date).toLocaleString(navigator.language);
    var sep  = buildSep(ph);
    var title = (ph.title || 'RECEIPT').toUpperCase();

    // Conditionally build item rows (respects showRxNumber / showDin)
    var itemRows = '';
    (items||[]).forEach(function(item) {
      var isRx  = item.item_type === 'RX';
      var isDsc = item.item_type === 'DISCOUNT';
      var badge = isRx ? '[Rx] ' : isDsc ? '[-] ' : '';
      var qty   = Number(item.quantity||1);
      var label = (revealRx && item.drug_name) ? item.drug_name : item.description;
      itemRows += '<div class="ri">' +
        '<span class="rin">' + badge + esc(label) + (qty>1?' x'+qty:'') + '</span>' +
        '<span class="rip">' + Tax.fmt(Number(item.line_total||0)) + '</span>' +
        '</div>';
      if (ph.showRxNumber && isRx && item.rx_number) {
        itemRows += '<div class="rrx">Rx# ' + esc(item.rx_number) +
          (item.branch_code ? '-'+esc(item.branch_code) : '') + '</div>';
      }
      if (ph.showDin && item.din) {
        itemRows += '<div class="rrx">DIN: ' + esc(item.din) + '</div>';
      }
    });

    // Conditionally build totals (respects showTaxDetail)
    var gstPct  = (Tax.gstRate()*100).toFixed(1).replace(/\.0$/,'');
    var pstPct  = (Tax.pstRate()*100).toFixed(1).replace(/\.0$/,'');
    var paid    = (payments||[]).reduce(function(s,p){ return s+Number(p.amount||0); }, 0);
    var hasCash = (payments||[]).some(function(p){ return String(p.method||'').toUpperCase()==='CASH'; });
    var change  = Tax.round2(paid - Number(txn.total_amount||0));
    var totalsHtml =
      '<div class="rtl"><span>Subtotal</span><span>' + Tax.fmt(Number(txn.subtotal||0)) + '</span></div>' +
      (ph.showTaxDetail && Number(txn.gst_amount||0)>0 ? '<div class="rtl"><span>GST (' + gstPct + '%)</span><span>' + Tax.fmt(Number(txn.gst_amount||0)) + '</span></div>' : '') +
      (ph.showTaxDetail && Number(txn.pst_amount||0)>0 ? '<div class="rtl"><span>PST (' + pstPct + '%)</span><span>' + Tax.fmt(Number(txn.pst_amount||0)) + '</span></div>' : '') +
      '<div class="rtl grand"><span>TOTAL</span><span>' + Tax.fmt(Number(txn.total_amount||0)) + '</span></div>' +
      sep +
      buildPaymentRows(payments) +
      (hasCash && change > 0 ? '<div class="rtl"><span>Change</span><span>' + Tax.fmt(change) + '</span></div>' : '') +
      (Number(txn.balance_owing||0) > 0 ? '<div class="rtl" style="color:red;"><span>BALANCE OWING</span><span>' + Tax.fmt(Number(txn.balance_owing||0)) + '</span></div>' : '');

    return (
      '<div class="receipt">' +
        '<div class="rh">' +
          (ph.showLogo && ph.logo ? '<div><img src="' + ph.logo + '" style="max-width:100%;max-height:40px;height:auto;display:block;margin:0 auto 4px;" onerror="this.parentNode.style.display=\'none\'"/></div>' : '') +
          '<div class="rpn" style="color:' + ph.brand.primary + ';">' + esc(ph.name).toUpperCase() + '</div>' +
          (ph.addrLine  ? '<div>' + ph.addrLine + '</div>' : '') +
          (ph.phone     ? '<div>Tel: ' + esc(ph.phone) + '</div>' : '') +
          (ph.website   ? '<div>' + esc(ph.website) + '</div>' : '') +
          (ph.gstNum    ? '<div>GST#: ' + esc(ph.gstNum) + '</div>' : '') +
          (ph.showHeaderMsg && ph.headerMsg ? '<div>' + esc(ph.headerMsg) + '</div>' : '') +
        '</div>' +
        sep +
        '<div class="rtitle">' + esc(title) + '</div>' +
        sep +
        '<div style="font-size:' + (ph.fontSize-1) + 'px;margin-bottom:6px;">' +
          (ph.showPatientName && patient ? '<div>' + esc(patient.given_name) + ' ' + esc(patient.surname) + '</div>' : '') +
          (ph.showPatientPhn  && patient && patient.phn ? '<div>PHN: ' + esc(patient.phn) + '</div>' : '') +
          '<div>Date: ' + esc(date) + '</div>' +
          (ph.showTxnId  ? '<div>Txn #' + esc(txn.transaction_id) + '</div>' : '') +
          (ph.showStaff && txn.staff_pin ? '<div>Staff: ' + esc(txn.staff_pin) + '</div>' : '') +
        '</div>' +
        sep +
        itemRows +
        sep +
        '<div class="rt">' + totalsHtml + '</div>' +
        buildRphBlock(rphInfo) +
        sep +
        '<div class="rf">' +
          (ph.showFooterMsg
            ? (ph.footerMsg ? '<div>' + esc(ph.footerMsg) + '</div>' : '<div>Thank you for choosing ' + esc(ph.name) + '!</div>')
            : '') +
          (printed && ph.footerImage ? '<img src="' + ph.footerImage +
            '" alt="Receipt footer" style="display:block;margin:6px auto 0;max-width:36mm;max-height:40mm;width:auto;height:auto;" />' : '') +
        '</div>' +
      '</div>'
    );
  }

  function wrapThermal(body, ph) {
    // ph is optional — if not provided use sensible defaults (backward compat)
    var paperMm  = parseInt((ph && ph.paperWidth) || '80') || 80;
    // Thermal printers can't print the full paper width — there's an unprintable
    // edge. Lay content out to the PRINTABLE width so silent printing doesn't clip
    // the right side. (80mm paper ≈ 72mm printable, 58mm ≈ 48mm, etc.)
    var printableMm = paperMm >= 80 ? 72 : paperMm >= 72 ? 64 : 48;
    var paperPx  = Math.round(printableMm * 3.78);   // 96 dpi ≈ 3.78 px/mm
    var innerPx  = paperPx - 12;                      // 6px padding each side
    var fontMap  = { courier:'"Courier New",Courier,monospace', arial:'Arial,Helvetica,sans-serif', system:'system-ui,sans-serif' };
    var fontFam  = fontMap[(ph && ph.font) || 'courier'] || fontMap.courier;
    var fontSize = (ph && ph.fontSize) || 11;

    return '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">' +
      '<meta name="viewport" content="width=' + paperPx + ',initial-scale=1.0,maximum-scale=1.0">' +
      '<style>' +
      '@page{size:' + printableMm + 'mm auto;margin:0;}' +
      '*{box-sizing:border-box;}html{width:' + paperPx + 'px;}' +
      'body{margin:0;padding:6px;background:#fff;width:' + paperPx + 'px;overflow:hidden;}' +
      '.receipt{font-family:' + fontFam + ';font-size:' + fontSize + 'px;width:' + innerPx + 'px;color:#000;word-wrap:break-word;overflow-wrap:break-word;}' +
      '.rh{text-align:center;margin-bottom:8px;}.rh div{font-size:' + (fontSize-1) + 'px;}.rpn{font-size:' + (fontSize+2) + 'px;font-weight:bold;letter-spacing:1px;}' +
      '.rtitle{text-align:center;font-size:' + (fontSize+1) + 'px;font-weight:bold;letter-spacing:2px;margin:4px 0;}' +
      '.rd{border:none;border-top:1px dashed #000;margin:6px 0;}' +
      '.ri{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:3px;gap:4px;}' +
      '.rin{flex:1;white-space:normal;word-break:break-word;overflow-wrap:break-word;line-height:1.3;min-width:0;}' +
      '.rip{white-space:nowrap;flex-shrink:0;padding-left:4px;}' +
      '.rrx{font-size:' + (fontSize-1) + 'px;color:#555;margin:-2px 0 3px 6px;}' +
      '.rt{margin-top:4px;}.rtl{display:flex;justify-content:space-between;margin-bottom:2px;}' +
      '.rtl.grand{font-weight:bold;font-size:' + (fontSize+1) + 'px;margin-top:3px;}' +
      // Clover card/auth details, indented under their payment line
      '.cdw{margin:1px 0 4px 8px;}' +
      '.rtl.cd{font-size:' + Math.max(7, fontSize-2) + 'px;margin-bottom:1px;}' +
      '.rf{text-align:center;margin-top:8px;font-size:' + (fontSize-1) + 'px;line-height:1.4;}' +
      '</style></head><body>' + body + '</body></html>';
  }

  /* Print thermal receipt at the counter.

     Returns { ok, via, reason } so the caller can SAY what happened:
       { ok:true,  via:'printer' }          went silently to the configured printer
       { ok:true,  via:'dialog', reason }   a print dialog was opened instead
       { ok:false, reason }                 nothing was printed

     Before 1.4.14 this returned nothing and swallowed every failure into a
     console.warn, and all four callers invoked it without `await` or `.catch()`.
     A receipt could fail to print with no trace anywhere (CLAUDE.md 1.4.14).
     NB 'dialog' means the dialog was OPENED — whether the user then printed or
     cancelled is not observable, so it is reported as a fallback, not success. */
  async function printReceipt(txn, items, payments, patient) {
    var fullDoc, ph;
    try {
      ph          = await loadPharmacy();
      var html    = await generateReceiptHTML(txn, items, payments, patient, null, false, true);
      fullDoc     = wrapThermal(html, ph);
    } catch (e) {
      return { ok: false, reason: 'Could not build the receipt: ' + e.message };
    }

    var fallbackReason = null;

    if (window.electronAPI && window.electronAPI.printReceiptHtml) {
      var printerName = await Config.get('receipt_printer');
      if (printerName) {
        try {
          var paperMm = parseInt((ph && ph.paperWidth) || '80') || 80;
          var result = await window.electronAPI.printReceiptHtml(fullDoc, printerName, paperMm);
          if (result && result.ok) return { ok: true, via: 'printer' };
          fallbackReason = (result && result.reason) || 'the printer did not accept the job';
        } catch (e) {
          fallbackReason = e.message;
        }
      } else {
        fallbackReason = 'no receipt printer is set in Settings → Printing → Receipt Printer';
      }
    }

    /* Print via browser dialog — inject an iframe with the full styled document
       so the thermal CSS (@page 80mm, .rf, .rd, etc.) is applied correctly.     */
    try {
      var frame = document.getElementById('receipt-print-frame');
      if (frame) frame.remove();
      frame = document.createElement('iframe');
      frame.id    = 'receipt-print-frame';
      frame.style.cssText = 'position:fixed;left:-9999px;top:0;width:302px;height:800px;border:none;';
      document.body.appendChild(frame);
      frame.contentDocument.open();
      frame.contentDocument.write(fullDoc);
      frame.contentDocument.close();
      setTimeout(function() {
        try {
          frame.contentWindow.focus();
          frame.contentWindow.print();
        } catch (_) { /* window closed before the dialog opened */ }
        setTimeout(function() { try { frame.remove(); } catch (_) {} }, 1000);
      }, 300);
      return { ok: true, via: 'dialog', reason: fallbackReason };
    } catch (e) {
      return { ok: false, reason: fallbackReason || e.message };
    }
  }

  /* Generate receipt as base64 PDF — for SQL INSERT into WinRx */
  async function generateReceiptBase64(txn, items, payments, patient, rphInfo) {
    try {
      var ph      = await loadPharmacy();
      var html    = await generateReceiptHTML(txn, items, payments, patient, rphInfo || null, true); // WinRx doc → real drug name
      var fullDoc = wrapThermal(html, ph);
      var bcVal   = getRxBarcodeValue(items, patient);
      var fname   = bcVal ? barcodeFilename(bcVal) : ('TXN' + txn.transaction_id + '.pdf');

      if (window.electronAPI && window.electronAPI.generateReceiptPdf) {
        var b64 = await window.electronAPI.generateReceiptPdf(fullDoc);
        if (b64) return { base64: b64, mimeType: 'application/pdf', filename: fname };
      }
      var fb = btoa(unescape(encodeURIComponent(fullDoc)));
      return { base64: fb, mimeType: 'text/html', filename: fname.replace(/\.pdf$/i, '.html') };
    } catch (e) {
      console.warn('generateReceiptBase64 failed:', e.message);
      return null;
    }
  }

  /* ══════════════════════════════════════════════════════════
     FOLDER DOCUMENT (A5, 148 × 210 mm)
     Has large Code 39 barcode. WinRx reads it and attaches
     the PDF to the correct patient Rx record automatically.
     ══════════════════════════════════════════════════════════*/

  async function buildFolderDocHTML(txn, items, payments, patient, rphInfo) {
    var ph    = await loadPharmacy();
    var date  = new Date(txn.transaction_date).toLocaleString(navigator.language);
    var bcEncoded = getRxBarcodeEncoded(items, patient);   // short — goes into bars
    var bcLabel   = getRxBarcodeLabel(items, patient);     // full  — shown as text label
    var bcImg     = bcEncoded ? code128png(bcEncoded, 4, 100, bcLabel) : null;
    var bc = bcImg ? '<img src="' + bcImg + '" style="display:block;max-width:100%;height:auto;" />' : '';

    return (
      '<div style="font-family:Arial,Helvetica,sans-serif;font-size:11pt;color:#000;">' +

        /* Pharmacy header */
        '<div style="text-align:center;margin-bottom:12px;">' +
          (ph.logo ? '<img src="' + ph.logo + '" style="max-height:55px;margin-bottom:6px;" onerror="this.style.display=\'none\'"/><br/>' : '') +
          '<div style="font-size:14pt;font-weight:bold;letter-spacing:1px;color:' + ph.brand.primary + ';">' + esc(ph.name).toUpperCase() + '</div>' +
          (ph.addrLine ? '<div style="font-size:9pt;margin-top:2px;">' + ph.addrLine + '</div>' : '') +
          (ph.phone    ? '<div style="font-size:9pt;">Tel: ' + esc(ph.phone) + '</div>' : '') +
          (ph.gstNum   ? '<div style="font-size:9pt;">GST#: ' + esc(ph.gstNum) + '</div>' : '') +
        '</div>' +

        /* Document title */
        '<div style="text-align:center;font-size:13pt;font-weight:bold;letter-spacing:.5px;' +
             'margin:8px 0 10px;text-transform:uppercase;color:' + ph.brand.primary + ';">Pick Up Confirmation</div>' +

        '<hr style="border:none;border-top:2px solid ' + ph.brand.primary + ';margin:8px 0;"/>' +

        /* Barcode — Canvas PNG raster so PDF/barcode scanners can read it */
        (bc ?
          '<div style="text-align:center;margin:14px 0 12px;">' + bc + '</div>' +
          '<hr style="border:1px solid #000;margin:8px 0;"/>'
        : '') +

        /* Patient + transaction info */
        '<table style="width:100%;font-size:10pt;border-collapse:collapse;margin-bottom:8px;">' +
          '<tr>' +
            '<td style="vertical-align:top;width:55%;">' +
              (patient ?
                '<strong>' + esc(patient.given_name) + ' ' + esc(patient.surname) + '</strong>' +
                (patient.phn ? '<br/>PHN: ' + esc(patient.phn) : '')
              : '') +
            '</td>' +
            '<td style="vertical-align:top;text-align:right;width:45%;">' +
              '<div>Date: ' + esc(date) + '</div>' +
              '<div>Txn #' + esc(txn.transaction_id) + '</div>' +
              (txn.staff_pin ? '<div>Staff: ' + esc(txn.staff_pin) + '</div>' : '') +
            '</td>' +
          '</tr>' +
        '</table>' +

        '<hr style="border-top:1px dashed #000;margin:6px 0;"/>' +

        /* Items (WinRx folder doc → real drug name) */
        '<div class="ri-wrap">' + buildItemRows(items, true) + '</div>' +

        '<hr style="border-top:1px dashed #000;margin:6px 0;"/>' +

        /* Totals */
        '<div class="rt">' + buildTotals(txn, payments) + '</div>' +

        /* RPh signature */
        buildRphBlock(rphInfo || null) +

        '<hr style="border:1px solid #000;margin:12px 0 8px;"/>' +
        '<div style="text-align:center;font-size:9pt;color:#444;">' +
          (ph.showFooterMsg
            ? (ph.footerMsg ? esc(ph.footerMsg) : 'Thank you for choosing ' + esc(ph.name))
            : '') +
        '</div>' +
      '</div>'
    );
  }

  function wrapA5(body) {
    /* Use CSS @page for sizing — avoids pixel/DPI mismatch when Chromium
       renders to PDF. Content uses 100% width so it adapts to whatever
       page width the PDF renderer resolves A5 to.                        */
    return '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">' +
      '<style>' +
      '@page{size:A5 portrait;margin:12mm;}' +
      '*{box-sizing:border-box;margin:0;padding:0;}' +
      'html,body{background:#fff;font-family:Arial,Helvetica,sans-serif;font-size:11pt;color:#000;width:100%;}' +
      '.ri{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:4px;gap:8px;}' +
      '.rin{flex:1;word-break:break-word;overflow-wrap:break-word;line-height:1.4;}' +
      '.rip{white-space:nowrap;flex-shrink:0;padding-left:6px;}' +
      '.rrx{font-size:9pt;color:#555;margin:-3px 0 4px 10px;}' +
      '.rd{border:none;border-top:1px dashed #000;margin:5px 0;}' +
      '.rtl{display:flex;justify-content:space-between;margin-bottom:3px;}' +
      '.rtl.grand{font-weight:bold;font-size:13pt;margin-top:4px;}' +
      '.cdw{margin:1px 0 5px 10px;}' +
      '.rtl.cd{font-size:8pt;color:#333;margin-bottom:1px;}' +
      '.rt{font-size:10pt;}' +
      '</style></head><body>' + body + '</body></html>';
  }

  /* The A5 Pick Up Confirmation, with the large RCPT barcode.
     NOTHING CALLS THIS since 2.1.21 removed the watched-folder drop. It is
     kept because it is the ONLY document the POS can produce carrying a
     scannable RCPT barcode (the thermal receipt has none — 1.4.24), so
     deleting it would lose that capability rather than just some code.
     Delete both this and buildFolderDocHTML if the barcode is never wanted. */
  async function generateFolderDocBase64(txn, items, payments, patient, rphInfo) {
    try {
      var html    = await buildFolderDocHTML(txn, items, payments, patient, rphInfo || null);
      var fullDoc = wrapA5(html);
      var bcVal   = getRxBarcodeValue(items, patient);
      var fname   = bcVal ? barcodeFilename(bcVal) : ('TXN' + txn.transaction_id + '.pdf');

      /* Use the dedicated A5 IPC handler — NOT generate-receipt-pdf which is hardcoded to 80mm */
      if (window.electronAPI && window.electronAPI.generateA5Pdf) {
        var b64 = await window.electronAPI.generateA5Pdf(fullDoc);
        if (b64) return { base64: b64, mimeType: 'application/pdf', filename: fname };
      }
      /* Fallback if IPC not available (browser / older build) */
      var fb = btoa(unescape(encodeURIComponent(fullDoc)));
      return { base64: fb, mimeType: 'text/html', filename: fname.replace(/\.pdf$/i, '.html') };
    } catch (e) {
      console.warn('generateFolderDocBase64 failed:', e.message);
      return null;
    }
  }

  /* ── Public API ────────────────────────────────────────────*/
  return {
    generateReceiptHTML,
    printReceipt,
    generateReceiptBase64,
    generateFolderDocBase64,
    getRxBarcodeValue,
    code128png,   // exposed for shelf-tags.js
  };

})();
