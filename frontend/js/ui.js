/* ==========================================================================
   SecondServe UI Utilities (Toasts, Formatting, Countdowns, Escaping)
   ========================================================================== */

const UI = {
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

    card(40, 222, 532, 108);
    label('Doctor and clinic', 58, 308);
    text(details.doctorName, 58, 286, 12, 'F2', '0.16 0.07 0.13', 68, 14);
    text(`Clinic: ${details.clinicName}`, 58, 264, 9, 'F1', '0.39 0.31 0.35', 82, 11);
    label('Location', 58, 244);
    text(details.address, 58, 228, 9, 'F1', '0.16 0.07 0.13', 86, 10);

    card(40, 76, 532, 134);
    label('Payment and booking', 58, 188);
    text(`${details.amountDescription}: ${details.amount}`, 58, 167, 10, 'F2', '0.16 0.07 0.13', 78, 12);
    text(`Payment status: ${details.paymentStatus}`, 58, 147, 9, 'F1', '0.39 0.31 0.35', 85, 11);
    text(`Payment reference: ${details.paymentReference}`, 58, 128, 9, 'F1', '0.39 0.31 0.35', 85, 11);
    text(`Booking type: ${details.bookingType}`, 58, 109, 9, 'F1', '0.39 0.31 0.35', 85, 11);
    text(`Confirmed on: ${details.confirmedOn}`, 58, 90, 9, 'F1', '0.39 0.31 0.35', 85, 11);

    text('This document confirms booking details; it is not a medical record or receipt.', 40, 52, 8, 'F1', '0.45 0.36 0.40', 100, 10);
    text('SECOND SERVE  |  Patient appointment summary', 40, 35, 8, 'F2', '0.55 0.31 0.40', 100, 10);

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