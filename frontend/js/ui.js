/* ==========================================================================
   SecondServe UI Utilities (Toasts, Formatting, Countdowns, Escaping)
   ========================================================================== */

const UI = {
  openPdf(details, title = 'SecondServe Patient Details') {
    const pdfEscape = (value) => String(value == null ? '' : value)
      .normalize('NFKD')
      .replace(/[^\x20-\x7E]/g, '?')
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)');
    const commands = [];
    const text = (value, x, y, size, font, color, maxChars, leading) => {
      const source = String(value == null ? '' : value).normalize('NFKD').replace(/[^\x20-\x7E]/g, '?');
      const lines = [];
      let remaining = source;
      while (remaining.length > maxChars) {
        let splitAt = remaining.lastIndexOf(' ', maxChars);
        if (splitAt < 1) splitAt = maxChars;
        lines.push(remaining.slice(0, splitAt));
        remaining = remaining.slice(splitAt).trimStart();
      }
      lines.push(remaining);
      lines.forEach((line, index) => {
        commands.push(`${color} rg BT /${font} ${size} Tf ${x} ${y - index * leading} Td (${pdfEscape(line)}) Tj ET`);
      });
      return y - lines.length * leading;
    };
    const rect = (x, y, width, height, fill, stroke) => {
      commands.push(`q ${fill} rg ${x} ${y} ${width} ${height} re f Q`);
      if (stroke) commands.push(`q ${stroke} RG 0.8 w ${x} ${y} ${width} ${height} re S Q`);
    };
    const roundRect = (x, y, width, height, radius, fill, stroke) => {
      const k = radius * 0.5522848;
      const path = `${x + radius} ${y} m ${x + width - radius} ${y} l ${x + width - radius + k} ${y} ${x + width} ${y + radius - k} ${x + width} ${y + radius} c ${x + width} ${y + height - radius} l ${x + width} ${y + height - radius + k} ${x + width - radius + k} ${y + height} ${x + width - radius} ${y + height} c ${x + radius} ${y + height} l ${x + radius - k} ${y + height} ${x} ${y + height - radius + k} ${x} ${y + height - radius} c ${x} ${y + radius} l ${x} ${y + radius - k} ${x + radius - k} ${y} ${x + radius} ${y} c h`;
      commands.push(`q ${fill} rg ${path} f Q`);
      if (stroke) commands.push(`q ${stroke} RG 0.8 w ${path} S Q`);
    };
    const label = (value, x, y) => text(String(value).toUpperCase(), x, y, 8, 'F2', '0.55 0.31 0.40', 70, 10);
    const patientName = details.patientName || 'Not provided';
    const serviceName = details.serviceName || 'Not provided';
    const bookingStatus = details.bookingStatus || 'PENDING CONFIRMATION';

    rect(0, 0, 612, 792, '0.992 0.970 0.976');
    rect(0, 620, 612, 172, '0.12 0.07 0.10');
    rect(0, 620, 8, 172, '0.89 0.25 0.43');
    commands.push('q 0.25 0.11 0.16 rg 536 702 94 94 re f Q');
    commands.push('q 0.91 0.30 0.48 rg 523 689 72 72 re f Q');
    roundRect(42, 735, 34, 34, 9, '0.91 0.30 0.48');
    text('SS', 49, 747, 12, 'F2', '1 1 1', 5, 12);
    text('SECOND SERVE', 88, 756, 11, 'F2', '1 1 1', 25, 12);
    text('CARE COORDINATION', 88, 740, 7, 'F2', '1 0.68 0.76', 32, 9);
    text(title.toUpperCase(), 44, 698, 21, 'F2', '1 1 1', 42, 24);
    text('A clear summary of the accepted recovery appointment', 44, 676, 9, 'F1', '0.94 0.85 0.89', 76, 11);

    roundRect(438, 638, 130, 25, 12, bookingStatus === 'CONFIRMED' ? '0.18 0.47 0.36' : '0.58 0.30 0.12');
    text(bookingStatus, 450, 647, 8, 'F2', '1 1 1', 20, 10);
    text(`RESPONSE REF  ${details.reference || 'SS-CARE'}`, 44, 638, 8, 'F2', '1 0.76 0.82', 42, 10);

    roundRect(40, 480, 532, 120, 12, '1 1 1', '0.91 0.84 0.87');
    roundRect(40, 480, 6, 120, 3, '0.91 0.30 0.48');
    label('Patient details', 62, 578);
    text(patientName, 62, 551, 17, 'F2', '0.12 0.07 0.10', 45, 20);
    label('EMAIL', 62, 522);
    text(details.email || 'Not provided', 62, 505, 9, 'F1', '0.36 0.25 0.30', 48, 11);
    label('PHONE', 330, 522);
    text(details.phone || 'Not provided', 330, 505, 9, 'F1', '0.36 0.25 0.30', 34, 11);

    roundRect(40, 352, 532, 108, 12, '0.985 0.941 0.953', '0.94 0.83 0.87');
    label('Treatment & preferences', 62, 438);
    text(serviceName, 62, 415, 14, 'F2', '0.12 0.07 0.10', 48, 17);
    label('PREFERRED DATE', 62, 386);
    text(details.preferredDate || 'Not specified', 62, 369, 9, 'F1', '0.36 0.25 0.30', 38, 11);
    label('PREFERRED TIME', 330, 386);
    text(details.preferredTime || 'Not specified', 330, 369, 9, 'F1', '0.36 0.25 0.30', 34, 11);

    roundRect(40, 208, 532, 122, 12, '0.16 0.08 0.12');
    rect(40, 208, 6, 122, '0.91 0.30 0.48');
    label('Accepted appointment', 62, 306);
    text(details.appointmentDate || 'Date not provided', 62, 278, 18, 'F2', '1 1 1', 35, 20);
    text(details.appointmentTime || 'Time not provided', 62, 253, 11, 'F1', '0.98 0.83 0.88', 42, 14);
    label('HOSPITAL', 365, 306);
    text(details.hospitalName || 'SecondServe provider', 365, 282, 10, 'F2', '1 1 1', 26, 13);
    label('OFFER STATUS', 365, 252);
    text(details.offerStatus || 'ACCEPTED', 365, 235, 9, 'F2', '1 0.68 0.76', 26, 11);

    roundRect(40, 126, 532, 58, 10, '1 1 1', '0.91 0.84 0.87');
    label('Next step', 58, 162);
    text(bookingStatus === 'CONFIRMED'
      ? 'The provider has confirmed this appointment.'
      : 'Awaiting provider confirmation. The patient will be notified when confirmed.',
    58, 143, 9, 'F1', '0.27 0.18 0.22', 84, 11);
    text('PRIVATE PATIENT INFORMATION  |  Generated by SecondServe', 42, 88, 7, 'F1', '0.55 0.40 0.46', 80, 9);
    rect(42, 70, 528, 1, '0.91 0.78 0.83');
    text('Please handle patient details in accordance with your clinic privacy practices.', 42, 53, 7, 'F1', '0.55 0.40 0.46', 84, 9);

    const stream = commands.join('\n');
    const objects = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
    ];
    let pdf = '%PDF-1.4\n';
    const offsets = [0];
    objects.forEach((object, index) => {
      offsets.push(pdf.length);
      pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    });
    const crossReferenceOffset = pdf.length;
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    offsets.slice(1).forEach((offset) => {
      pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
    });
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${crossReferenceOffset}\n%%EOF`;
    const url = URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' }));
    window.open(url, '_blank', 'noopener');
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  },
  confirmDialog({
    title,
    message,
    confirmText = 'Continue',
    cancelText = 'Cancel',
    tone = 'primary',
    eyebrowText = 'SECONDSERVE · APPOINTMENT REVIEW',
    noteText = 'Please review the patient and treatment details before you decide.'
  }) {
    return new Promise((resolve) => {
      const previousFocus = document.activeElement;
      const backdrop = document.createElement('div');
      const dialog = document.createElement('section');
      const eyebrow = document.createElement('span');
      const heading = document.createElement('h2');
      const intro = document.createElement('p');
      const note = document.createElement('p');
      const actions = document.createElement('div');
      const cancelButton = document.createElement('button');
      const confirmButton = document.createElement('button');
      const titleId = `ssConfirmTitle${Date.now()}`;
      const messageId = `ssConfirmMessage${Date.now()}`;
      let settled = false;

      backdrop.className = 'offer-confirm-backdrop is-open';
      dialog.className = 'offer-confirm-dialog';
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.setAttribute('aria-labelledby', titleId);
      dialog.setAttribute('aria-describedby', messageId);
      dialog.tabIndex = -1;
      eyebrow.className = 'offer-confirm-eyebrow';
      eyebrow.textContent = eyebrowText;
      heading.id = titleId;
      heading.textContent = title;
      intro.className = 'offer-confirm-intro';
      intro.id = messageId;
      intro.textContent = message;
      note.className = 'offer-confirm-note';
      note.textContent = noteText;
      actions.className = 'offer-confirm-actions';
      cancelButton.type = 'button';
      cancelButton.className = 'btn btn-outline';
      cancelButton.textContent = cancelText;
      confirmButton.type = 'button';
      confirmButton.className = `btn ${tone === 'danger' ? 'btn-coral' : 'btn-lime'}`;
      confirmButton.textContent = confirmText;
      actions.append(cancelButton, confirmButton);
      dialog.append(eyebrow, heading, intro, note, actions);
      backdrop.appendChild(dialog);
      document.body.appendChild(backdrop);

      const finish = (confirmed) => {
        if (settled) return;
        settled = true;
        document.removeEventListener('keydown', onKeydown);
        backdrop.remove();
        if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
        resolve(confirmed);
      };
      const onKeydown = (event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          finish(false);
        } else if (event.key === 'Tab') {
          event.preventDefault();
          (document.activeElement === cancelButton ? confirmButton : cancelButton).focus();
        }
      };

      cancelButton.addEventListener('click', () => finish(false));
      confirmButton.addEventListener('click', () => finish(true));
      backdrop.addEventListener('click', (event) => {
        if (event.target === backdrop) finish(false);
      });
      document.addEventListener('keydown', onKeydown);
      cancelButton.focus();
    });
  },
  showToast(message, type = 'success') {
    let container = document.getElementById('ss-toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'ss-toast-container';
      Object.assign(container.style, {
        position: 'fixed',
        bottom: '24px',
        right: '24px',
        zIndex: '9999',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        pointerEvents: 'none'
      });
      document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    const isError = type === 'error';
    const bg = isError ? 'linear-gradient(135deg, #4A1829 0%, #2D101B 100%)' : 'linear-gradient(135deg, #24131D 0%, #3D1E2E 100%)';
    const accent = isError ? '#FF809D' : '#F07598';
    const icon = isError ? '!' : '✓';

    Object.assign(toast.style, {
      display: 'flex',
      alignItems: 'center',
      gap: '11px',
      background: bg,
      color: '#FFF5F8',
      padding: '13px 18px',
      borderRadius: '14px',
      border: `1px solid ${isError ? 'rgba(255, 128, 157, 0.35)' : 'rgba(240, 117, 152, 0.28)'}`,
      borderLeft: `4px solid ${accent}`,
      fontSize: '13.5px',
      fontWeight: '600',
      lineHeight: '1.45',
      boxShadow: '0 16px 36px rgba(30, 17, 24, 0.28)',
      backdropFilter: 'blur(12px)',
      maxWidth: '380px',
      pointerEvents: 'auto',
      opacity: '0',
      transform: 'translateY(10px)',
      transition: 'opacity 220ms ease, transform 220ms cubic-bezier(0.16, 1, 0.3, 1)'
    });

    const badge = document.createElement('span');
    badge.textContent = icon;
    Object.assign(badge.style, {
      display: 'grid',
      placeItems: 'center',
      width: '22px',
      height: '22px',
      borderRadius: '50%',
      background: isError ? 'rgba(255, 128, 157, 0.2)' : 'rgba(240, 117, 152, 0.22)',
      color: accent,
      fontSize: '12px',
      fontWeight: '800',
      flexShrink: '0'
    });

    const text = document.createElement('span');
    text.textContent = message;

    toast.appendChild(badge);
    toast.appendChild(text);
    container.appendChild(toast);

    requestAnimationFrame(() => {
      toast.style.opacity = '1';
      toast.style.transform = 'translateY(0)';
    });

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(6px)';
      setTimeout(() => toast.remove(), 240);
    }, 3600);
  },

  formatCurrency(amount) {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0
    }).format(amount || 0);
  },

  formatCountdown(expiresAtIso) {
    const diffMs = new Date(expiresAtIso).getTime() - Date.now();
    if (diffMs <= 0) return '00:00 (Expired)';
    const totalSec = Math.floor(diffMs / 1000);
    const mins = String(Math.floor(totalSec / 60)).padStart(2, '0');
    const secs = String(totalSec % 60).padStart(2, '0');
    return `${mins}:${secs}`;
  },

  downloadPdf(filename, contentLines) {
    const pdfEscape = (value) => String(value || '')
      .normalize('NFKD')
      .replace(/[^\x20-\x7E]/g, '?')
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)');
    const lines = contentLines.flatMap((line) => {
      if (!line) return [''];
      const wrapped = [];
      while (line.length > 78) {
        wrapped.push(line.slice(0, 78));
        line = line.slice(78);
      }
      wrapped.push(line);
      return wrapped;
    });
    const commands = ['BT', '/F1 17 Tf', '50 760 Td', `(${pdfEscape(lines[0])}) Tj`, '/F1 10 Tf'];
    lines.slice(1).forEach((line) => commands.push(`0 -22 Td (${pdfEscape(line)}) Tj`));
    commands.push('ET');
    const stream = commands.join('\n');
    const objects = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
    ];
    let pdf = '%PDF-1.4\n';
    const offsets = [0];
    objects.forEach((object, index) => {
      offsets.push(pdf.length);
      pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    });
    const crossReferenceOffset = pdf.length;
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    offsets.slice(1).forEach((offset) => {
      pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
    });
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${crossReferenceOffset}\n%%EOF`;

    const blob = new Blob([pdf], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  downloadAppointmentPdf(filename, details) {
    const pdfText = (value) => String(value == null ? '' : value)
      .normalize('NFKD')
      .replace(/[^\x20-\x7E]/g, '?')
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)');
    const commands = [];
    const text = (value, x, y, size, font, color, maxChars, leading) => {
      const source = String(value == null ? '' : value).normalize('NFKD').replace(/[^\x20-\x7E]/g, '?');
      const lines = [];
      let remaining = source;
      while (remaining.length > maxChars) {
        let splitAt = remaining.lastIndexOf(' ', maxChars);
        if (splitAt < 1) splitAt = maxChars;
        lines.push(remaining.slice(0, splitAt));
        remaining = remaining.slice(splitAt).trimStart();
      }
      lines.push(remaining);
      lines.forEach((line, index) => {
        commands.push(`${color} rg BT /${font} ${size} Tf ${x} ${y - index * leading} Td (${pdfText(line)}) Tj ET`);
      });
      return y - lines.length * leading;
    };
    const card = (x, y, width, height) => {
      commands.push(`q 0.985 0.965 0.973 rg ${x} ${y} ${width} ${height} re f Q`);
      commands.push(`q 0.91 0.84 0.87 RG 0.7 w ${x} ${y} ${width} ${height} re S Q`);
    };
    const label = (value, x, y) => text(value.toUpperCase(), x, y, 8, 'F2', '0.55 0.31 0.40', 75, 10);

    commands.push('q 0.16 0.07 0.13 rg 0 596 612 196 re f Q');
    commands.push('q 0.91 0.20 0.38 rg 0 596 8 196 re f Q');
    text('SECOND SERVE', 48, 748, 12, 'F2', '1 1 1', 60, 14);
    text('APPOINTMENT DOCUMENT', 48, 718, 8, 'F2', '1 0.55 0.66', 70, 10);
    text('Appointment confirmed', 48, 686, 23, 'F2', '1 1 1', 43, 26);
    text('Keep this summary for your upcoming visit.', 48, 660, 10, 'F1', '0.93 0.85 0.89', 70, 12);
    text(`BOOKING REFERENCE  #${details.bookingId}`, 48, 624, 9, 'F2', '0.91 0.96 0.72', 70, 11);

    card(40, 448, 532, 132);
    label('Appointment details', 58, 558);
    label('Service', 58, 538);
    text(details.serviceName, 58, 518, 14, 'F2', '0.16 0.07 0.13', 62, 16);
    label('Date and time', 58, 482);
    text(details.appointmentTime, 58, 463, 10, 'F2', '0.16 0.07 0.13', 74, 12);
    label('Duration', 380, 482);
    text(details.duration, 380, 463, 10, 'F2', '0.16 0.07 0.13', 30, 12);

    card(40, 342, 532, 94);
    label('Patient', 58, 414);
    text(details.patientName, 58, 391, 12, 'F2', '0.16 0.07 0.13', 65, 14);
    text(details.patientEmail || 'Contact details not provided', 58, 369, 9, 'F1', '0.39 0.31 0.35', 85, 11);

    card(40, 178, 532, 152);
    label('Doctor and clinic', 58, 308);
    text(details.doctorName || 'Provider details unavailable', 58, 286, 12, 'F2', '0.16 0.07 0.13', 38, 14);
    label('Specialty', 58, 264);
    text(details.doctorDepartment || 'Not provided', 58, 250, 9, 'F1', '0.39 0.31 0.35', 38, 11);
    label('Contact number', 58, 232);
    text(details.doctorPhone || 'Not provided', 58, 218, 9, 'F1', '0.16 0.07 0.13', 38, 11);
    label('Work email', 58, 198);
    text(details.doctorEmail || 'Not provided', 58, 184, 8, 'F1', '0.39 0.31 0.35', 44, 10);
    label('Clinic', 330, 264);
    text(details.clinicName, 330, 250, 9, 'F2', '0.16 0.07 0.13', 38, 11);
    label('Location', 330, 232);
    text(details.address, 330, 218, 9, 'F1', '0.16 0.07 0.13', 38, 11);
    label('Medical registration', 330, 198);
    text(details.doctorLicenseNumber || 'Not provided', 330, 184, 8, 'F1', '0.39 0.31 0.35', 38, 10);

    card(40, 38, 532, 126);
    label('Payment and booking', 58, 145);
    text(`${details.amountDescription}: ${details.amount}`, 58, 126, 10, 'F2', '0.16 0.07 0.13', 78, 12);
    text(`Payment status: ${details.paymentStatus}`, 58, 107, 9, 'F1', '0.39 0.31 0.35', 85, 11);
    text(`Payment reference: ${details.paymentReference}`, 58, 88, 9, 'F1', '0.39 0.31 0.35', 85, 11);
    text(`Booking type: ${details.bookingType}`, 58, 69, 9, 'F1', '0.39 0.31 0.35', 85, 11);
    text(`Confirmed on: ${details.confirmedOn}`, 58, 50, 9, 'F1', '0.39 0.31 0.35', 85, 11);

    text('This document confirms booking details; it is not a medical record or receipt.', 40, 24, 7, 'F1', '0.45 0.36 0.40', 100, 9);
    text('SECOND SERVE  |  Patient appointment summary', 40, 10, 7, 'F2', '0.55 0.31 0.40', 100, 9);

    const stream = commands.join('\n');
    const objects = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>',
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>'
    ];
    let pdf = '%PDF-1.4\n';
    const offsets = [0];
    objects.forEach((object, index) => {
      offsets.push(pdf.length);
      pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    });
    const crossReferenceOffset = pdf.length;
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    offsets.slice(1).forEach((offset) => {
      pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
    });
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${crossReferenceOffset}\n%%EOF`;

    const blob = new Blob([pdf], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  escapeHtml(str) {
    if (str == null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
};