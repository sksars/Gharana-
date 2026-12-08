export const GHARANA_SHARE_ORIGIN = 'https://gharana-s.web.app';

export function getPropertyShareUrl(propertyId) {
  const safeId = encodeURIComponent(String(propertyId || '').trim());
  return `${GHARANA_SHARE_ORIGIN}/#property-${safeId}`;
}

export function getTodayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseIsoDateMidnight(isoStr) {
  if (!isoStr || typeof isoStr !== 'string') return null;
  const match = isoStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const dt = new Date(year, month, day, 0, 0, 0, 0);
  if (Number.isNaN(dt.getTime())) return null;
  return dt;
}

export function addMonthsToIsoDate(startIso, monthsCount) {
  const base = parseIsoDateMidnight(startIso) || parseIsoDateMidnight(getTodayIsoDate());
  const months = Math.max(0, Math.round(Number(monthsCount) || 0));
  if (!base || months <= 0) return startIso || getTodayIsoDate();
  const origDay = base.getDate();
  const target = new Date(base.getFullYear(), base.getMonth() + months, 1);
  const maxDayInMonth = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(origDay, maxDayInMonth));
  const y = target.getFullYear();
  const m = String(target.getMonth() + 1).padStart(2, '0');
  const d = String(target.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatShortDisplayDate(isoStr) {
  const dt = parseIsoDateMidnight(isoStr);
  if (!dt) return isoStr || '—';
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

export function getRentalAgreementStats(source) {
  const startDate = String(source?.rentalAgreementStart || source?.agreementStartDate || '').trim();
  const endDate = String(source?.rentalAgreementEnd || source?.agreementEndDate || '').trim();
  const months = Number(source?.rentalAgreementMonths ?? source?.agreementMonths ?? 0) || 0;
  const startDt = parseIsoDateMidnight(startDate);
  const endDt = parseIsoDateMidnight(endDate);

  if (!startDt || !endDt) {
    return {
      hasDates: false,
      startDate,
      endDate,
      months,
      totalDays: 0,
      elapsedDays: 0,
      remainingDays: 0,
      progressPercent: 0,
      urgency: 'none',
      label: 'No agreement timer set',
      warningText: ''
    };
  }

  const todayDt = parseIsoDateMidnight(getTodayIsoDate());
  const msPerDay = 86400000;
  const totalDays = Math.max(1, Math.round((endDt.getTime() - startDt.getTime()) / msPerDay));
  const elapsedDays = Math.max(0, Math.round((todayDt.getTime() - startDt.getTime()) / msPerDay));
  const remainingDays = Math.round((endDt.getTime() - todayDt.getTime()) / msPerDay);
  const progressPercent = Math.min(100, Math.max(0, Math.round((elapsedDays / totalDays) * 100)));

  let urgency = 'active';
  let label = '';
  let warningText = '';

  if (remainingDays < 0) {
    const overdue = Math.abs(remainingDays);
    urgency = 'expired';
    label = overdue === 1 ? 'Completed 1 day ago' : `Completed ${overdue} days ago`;
    warningText = `Agreement time completed (${formatShortDisplayDate(endDate)}). Renew agreement or mark property Available.`;
  } else if (remainingDays === 0) {
    urgency = 'expiring_soon';
    label = 'Ends today';
    warningText = `Rental agreement ends today (${formatShortDisplayDate(endDate)}). Renew or close lease.`;
  } else if (remainingDays <= 15) {
    urgency = 'expiring_soon';
    label = remainingDays === 1 ? '1 day left' : `${remainingDays} days left`;
    warningText = `Agreement ending in ${remainingDays} ${remainingDays === 1 ? 'day' : 'days'} (${formatShortDisplayDate(endDate)}).`;
  } else if (remainingDays >= 30) {
    const approxMonths = Math.floor(remainingDays / 30);
    const remDays = remainingDays % 30;
    label = remDays > 0 ? `${approxMonths}m ${remDays}d left` : `${approxMonths} months left`;
  } else {
    label = `${remainingDays} days left`;
  }

  return {
    hasDates: true,
    startDate,
    endDate,
    months,
    totalDays,
    elapsedDays,
    remainingDays,
    progressPercent,
    urgency,
    label,
    warningText
  };
}

function formatInrAmount(amount) {
  const num = Number(amount) || 0;
  return `₹${num.toLocaleString('en-IN')}`;
}

export function buildReceiptDescriptor(property, closingRec = null) {
  const listingType = closingRec?.listingType || property?.listingType || 'Sale';
  const isRental = listingType === 'Rent' || listingType === 'PG';
  const status = property?.status || (closingRec?.closingStatus === 'completed' ? (isRental ? 'Booked' : 'Sold') : 'Booked');
  const amount = Number(closingRec?.saleAmount || property?.price || 0);
  const deposit = Number(closingRec?.securityDeposit ?? property?.rentalDeposit ?? 0);
  const startDate = closingRec?.agreementStartDate || property?.rentalAgreementStart || closingRec?.soldDate || getTodayIsoDate();
  const endDate = closingRec?.agreementEndDate || property?.rentalAgreementEnd || '';
  const months = Number(closingRec?.agreementMonths ?? property?.rentalAgreementMonths ?? 0) || 0;
  const bookingDate = closingRec?.soldDate || startDate || getTodayIsoDate();
  const sellerName = closingRec?.sellerName || property?.ownerName || 'Property Owner';
  const buyerName = closingRec?.buyerName || property?.rentalTenantName || 'Verified Member';
  const propId = property?.id || closingRec?.propertyId || 'listing';
  const shortCode = String(propId).replace(/[^a-zA-Z0-9]/g, '').slice(-6).toUpperCase() || 'GHARAN';
  const typePrefix = isRental ? 'RNT' : status === 'Sold' ? 'SLD' : 'BKG';
  const receiptNumber = `GHR-${typePrefix}-${shortCode}`;

  let docTitle = 'SALE BOOKING RECEIPT';
  let statusBadge = 'PROPERTY BOOKED';
  let accentHex = '#1f5c48';

  if (isRental) {
    docTitle = closingRec?.closingStatus === 'completed' ? 'OFFICIAL RENTAL AGREEMENT RECEIPT' : 'RENTAL BOOKING RECEIPT';
    statusBadge = status === 'Booked' ? 'ACTIVE RENTAL BOOKING' : 'RENTAL RECORD';
    accentHex = '#1d4ed8';
  } else if (status === 'Sold') {
    docTitle = 'OFFICIAL PROPERTY SOLD RECEIPT';
    statusBadge = property?.saleVerified || closingRec?.adminVerificationStatus === 'verified' ? 'SALE VERIFIED ✓' : 'PROPERTY SOLD';
    accentHex = '#176b4c';
  }

  return {
    receiptNumber,
    issuedAt: new Date().toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }),
    propertyId: propId,
    propertyTitle: property?.title || 'Gharana Property Listing',
    category: property?.category || 'Property',
    locality: property?.locality || '',
    city: property?.city || '',
    bedrooms: Number(property?.bedrooms ?? 0),
    bathrooms: Number(property?.bathrooms ?? 1),
    areaSqFt: Number(property?.areaSqFt ?? 0),
    listingType,
    isRental,
    status,
    docTitle,
    statusBadge,
    accentHex,
    amount,
    amountText: isRental ? `${formatInrAmount(amount)} / mo` : formatInrAmount(amount),
    deposit,
    bookingDate,
    startDate,
    endDate,
    months,
    sellerName,
    buyerName,
    sellerSubmitted: Boolean(closingRec?.sellerSubmitted),
    buyerSubmitted: Boolean(closingRec?.buyerSubmitted),
    adminVerificationStatus: closingRec?.adminVerificationStatus || (property?.saleVerified ? 'verified' : 'pending'),
    shareUrl: getPropertyShareUrl(propId)
  };
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function wrapCanvasText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 3) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  let line = '';
  let currY = y;
  let linesUsed = 0;

  for (let i = 0; i < words.length; i += 1) {
    const testLine = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(testLine).width > maxWidth && line) {
      linesUsed += 1;
      if (linesUsed >= maxLines) {
        ctx.fillText(`${line.slice(0, Math.max(1, line.length - 3))}...`, x, currY);
        return currY + lineHeight;
      }
      ctx.fillText(line, x, currY);
      line = words[i];
      currY += lineHeight;
    } else {
      line = testLine;
    }
  }
  if (line) {
    ctx.fillText(line, x, currY);
    currY += lineHeight;
  }
  return currY;
}

export function renderReceiptToCanvas(canvas, receipt) {
  if (!canvas || !receipt) return;
  const W = 1080;
  const H = 1480;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Canvas background
  ctx.fillStyle = '#f8f7f4';
  ctx.fillRect(0, 0, W, H);

  // Outer card
  ctx.save();
  drawRoundedRect(ctx, 44, 44, W - 88, H - 88, 28);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#e4e1d8';
  ctx.stroke();
  ctx.restore();

  // Top Header Band
  ctx.save();
  drawRoundedRect(ctx, 44, 44, W - 88, 210, 28);
  ctx.fillStyle = receipt.accentHex;
  ctx.fill();
  ctx.fillRect(44, 210, W - 88, 44);
  ctx.restore();

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 44px Georgia, serif';
  ctx.fillText('Gharana', 92, 118);

  ctx.font = '600 20px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.fillText('Verified Housing & Property Marketplace', 92, 152);

  // Receipt Title Pill on Header
  ctx.font = '700 22px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(receipt.docTitle, 92, 214);

  // Right-side Receipt No
  ctx.textAlign = 'right';
  ctx.font = '700 22px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(receipt.receiptNumber, W - 92, 114);
  ctx.font = '500 18px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.86)';
  ctx.fillText(`Issued: ${receipt.issuedAt}`, W - 92, 146);
  ctx.fillText(receipt.statusBadge, W - 92, 214);
  ctx.textAlign = 'left';

  let y = 310;

  // Property Title & Address Section
  ctx.fillStyle = '#767a71';
  ctx.font = '700 18px system-ui, -apple-system, sans-serif';
  ctx.fillText('PROPERTY DETAILS', 92, y);
  y += 38;

  ctx.fillStyle = '#171916';
  ctx.font = '700 34px Georgia, serif';
  y = wrapCanvasText(ctx, receipt.propertyTitle, 92, y, W - 184, 44, 2);

  ctx.fillStyle = '#52564e';
  ctx.font = '500 22px system-ui, -apple-system, sans-serif';
  const locText = [receipt.locality, receipt.city].filter(Boolean).join(', ');
  ctx.fillText(locText || 'India', 92, y + 4);
  y += 40;

  ctx.fillStyle = '#767a71';
  ctx.font = '600 20px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    `${receipt.listingType} · ${receipt.category} · ${receipt.bedrooms} BHK · ${receipt.bathrooms} Bath · ${receipt.areaSqFt.toLocaleString('en-IN')} sq.ft`,
    92,
    y + 6
  );
  y += 48;

  // Financial & Agreement Highlight Box
  const boxH = receipt.isRental ? 270 : 190;
  drawRoundedRect(ctx, 92, y, W - 184, boxH, 20);
  ctx.fillStyle = '#f4f3ee';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#e2dfd5';
  ctx.stroke();

  ctx.fillStyle = '#767a71';
  ctx.font = '700 17px system-ui, -apple-system, sans-serif';
  ctx.fillText(receipt.isRental ? 'AGREED MONTHLY RENT' : 'TRANSACTION AMOUNT', 124, y + 44);
  ctx.fillText(receipt.isRental ? 'BOOKING / START DATE' : 'CLOSING / BOOKING DATE', 560, y + 44);

  ctx.fillStyle = receipt.accentHex;
  ctx.font = '700 40px system-ui, -apple-system, sans-serif';
  ctx.fillText(receipt.amountText, 124, y + 92);

  ctx.fillStyle = '#171916';
  ctx.font = '700 28px system-ui, -apple-system, sans-serif';
  ctx.fillText(formatShortDisplayDate(receipt.bookingDate), 560, y + 90);

  if (receipt.isRental) {
    ctx.fillStyle = '#767a71';
    ctx.font = '700 17px system-ui, -apple-system, sans-serif';
    ctx.fillText('AGREEMENT PERIOD', 124, y + 156);
    ctx.fillText('SECURITY DEPOSIT', 560, y + 156);

    ctx.fillStyle = '#171916';
    ctx.font = '700 24px system-ui, -apple-system, sans-serif';
    const durLabel = receipt.months > 0 ? `${receipt.months} Months` : 'Active Term';
    const rangeLabel = receipt.endDate
      ? `${formatShortDisplayDate(receipt.startDate)} → ${formatShortDisplayDate(receipt.endDate)}`
      : formatShortDisplayDate(receipt.startDate);
    ctx.fillText(durLabel, 124, y + 194);
    ctx.font = '500 20px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#52564e';
    ctx.fillText(rangeLabel, 124, y + 228);

    ctx.fillStyle = '#171916';
    ctx.font = '700 26px system-ui, -apple-system, sans-serif';
    ctx.fillText(receipt.deposit > 0 ? formatInrAmount(receipt.deposit) : 'As Agreed', 560, y + 196);
  } else {
    ctx.fillStyle = '#52564e';
    ctx.font = '500 20px system-ui, -apple-system, sans-serif';
    ctx.fillText(`Property Status: ${receipt.status}`, 124, y + 150);
    ctx.fillText(
      `Admin Verification: ${receipt.adminVerificationStatus === 'verified' ? 'Verified ✓' : receipt.adminVerificationStatus === 'rejected' ? 'Re-upload Requested' : 'Pending Review'}`,
      560,
      150 + y
    );
  }

  y += boxH + 46;

  // Parties Section
  ctx.fillStyle = '#767a71';
  ctx.font = '700 18px system-ui, -apple-system, sans-serif';
  ctx.fillText('PARTIES INVOLVED', 92, y);
  y += 24;

  const colW = (W - 208) / 2;
  drawRoundedRect(ctx, 92, y, colW, 130, 16);
  ctx.fillStyle = '#faf9f6';
  ctx.fill();
  ctx.strokeStyle = '#e5e2d9';
  ctx.stroke();

  drawRoundedRect(ctx, 92 + colW + 24, y, colW, 130, 16);
  ctx.fillStyle = '#faf9f6';
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#767a71';
  ctx.font = '700 16px system-ui, -apple-system, sans-serif';
  ctx.fillText(receipt.isRental ? 'LANDLORD / OWNER' : 'SELLER / OWNER', 120, y + 38);
  ctx.fillText(receipt.isRental ? 'TENANT / BOOKER' : 'BUYER / BOOKER', 120 + colW + 24, y + 38);

  ctx.fillStyle = '#171916';
  ctx.font = '700 24px system-ui, -apple-system, sans-serif';
  ctx.fillText(String(receipt.sellerName).slice(0, 26), 120, y + 78);
  ctx.fillText(String(receipt.buyerName || 'Pending Assignment').slice(0, 26), 120 + colW + 24, y + 78);

  ctx.fillStyle = receipt.sellerSubmitted ? '#176b4c' : '#9a5b13';
  ctx.font = '600 17px system-ui, -apple-system, sans-serif';
  ctx.fillText(receipt.sellerSubmitted ? 'Docs & Receipt Uploaded ✓' : 'Docs Pending', 120, y + 108);

  ctx.fillStyle = receipt.buyerSubmitted ? '#176b4c' : '#9a5b13';
  ctx.fillText(receipt.buyerSubmitted ? 'Docs & Payment Proof ✓' : 'Docs Pending', 120 + colW + 24, y + 108);

  y += 174;

  // Document Verification Summary
  ctx.fillStyle = '#767a71';
  ctx.font = '700 18px system-ui, -apple-system, sans-serif';
  ctx.fillText('CLOSING & DOCUMENT RECORD', 92, y);
  y += 28;

  const rows = [
    [receipt.isRental ? 'Owner Property & Rental Agreement' : 'Seller Property / Sale Deed', receipt.sellerSubmitted ? 'Uploaded ✓' : 'Pending'],
    ['Owner Payment Acknowledgment', receipt.sellerSubmitted ? 'Uploaded ✓' : 'Pending'],
    [receipt.isRental ? 'Tenant ID & Signed Agreement' : 'Buyer ID / Signed Agreement', receipt.buyerSubmitted ? 'Uploaded ✓' : 'Pending'],
    ['Buyer / Tenant Payment Proof', receipt.buyerSubmitted ? 'Uploaded ✓' : 'Pending']
  ];

  rows.forEach(([label, val], idx) => {
    const ry = y + idx * 54;
    drawRoundedRect(ctx, 92, ry, W - 184, 44, 10);
    ctx.fillStyle = '#f8f7f4';
    ctx.fill();

    ctx.fillStyle = '#171916';
    ctx.font = '600 19px system-ui, -apple-system, sans-serif';
    ctx.fillText(label, 114, ry + 29);

    ctx.textAlign = 'right';
    ctx.fillStyle = val.includes('✓') ? '#176b4c' : '#9a5b13';
    ctx.font = '700 19px system-ui, -apple-system, sans-serif';
    ctx.fillText(val, W - 114, ry + 29);
    ctx.textAlign = 'left';
  });

  // Footer
  const footerY = H - 150;
  ctx.strokeStyle = '#e5e2d9';
  ctx.beginPath();
  ctx.moveTo(92, footerY);
  ctx.lineTo(W - 92, footerY);
  ctx.stroke();

  ctx.fillStyle = '#52564e';
  ctx.font = '600 19px system-ui, -apple-system, sans-serif';
  ctx.fillText(`Verify Property Link: ${receipt.shareUrl}`, 92, footerY + 42);

  ctx.fillStyle = '#767a71';
  ctx.font = '500 17px system-ui, -apple-system, sans-serif';
  ctx.fillText('Generated by Gharana Marketplace. Keep this receipt for your personal rental or sale records.', 92, footerY + 76);
}

export function buildReceiptTextSummary(receipt) {
  const lines = [
    `Gharana — ${receipt.docTitle}`,
    `Receipt No: ${receipt.receiptNumber}`,
    `Property: ${receipt.propertyTitle} (${receipt.listingType} · ${receipt.category})`,
    `Location: ${[receipt.locality, receipt.city].filter(Boolean).join(', ')}`,
    `Amount: ${receipt.amountText}`,
    `Status: ${receipt.status}`
  ];
  if (receipt.isRental) {
    lines.push(`Agreement: ${formatShortDisplayDate(receipt.startDate)} to ${formatShortDisplayDate(receipt.endDate)} (${receipt.months || '-'} months)`);
    if (receipt.deposit > 0) lines.push(`Security Deposit: ${formatInrAmount(receipt.deposit)}`);
  } else {
    lines.push(`Date: ${formatShortDisplayDate(receipt.bookingDate)}`);
  }
  lines.push(`Owner: ${receipt.sellerName}`);
  if (receipt.buyerName) lines.push(`${receipt.isRental ? 'Tenant' : 'Buyer'}: ${receipt.buyerName}`);
  lines.push(`Link: ${receipt.shareUrl}`);
  return lines.join('\n');
}

export function downloadReceiptPng(canvas, receipt) {
  if (!canvas || !receipt) return false;
  const dataUrl = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = `${receipt.receiptNumber.toLowerCase()}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  return true;
}
