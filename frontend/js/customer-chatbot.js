document.addEventListener('DOMContentLoaded', () => {
  if (document.body.dataset.page !== 'customer-dashboard') return;

  const panel = document.getElementById('secondserveChatPanel');
  const launcher = document.getElementById('ssChatLauncher');
  const closeButton = document.getElementById('ssChatClose');
  const messages = document.getElementById('ssChatMessages');
  const suggestions = document.getElementById('ssChatSuggestions');
  const form = document.getElementById('ssChatForm');
  const input = document.getElementById('ssChatInput');
  if (!panel || !launcher || !closeButton || !messages || !suggestions || !form || !input) return;

  const iconMarkup = `
    <svg viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <path d="M23.7 10.1a10.7 10.7 0 1 0 1.1 10.2" />
      <path d="M24.7 5.5v6.2h-6.2" />
      <path d="M10.1 16c0-1.8 2.2-2.6 3.4-.9l2.5 2.8 2.5-2.8c1.3-1.7 3.5-.9 3.5.9 0 .9-.5 1.6-1.1 2.2L16 24l-4.9-3.8c-.6-.6-1-1.3-1-2.2Z" />
    </svg>`;
  const normalizeText = (value) => String(value || '')
    .toLowerCase()
    .replace(/\b(pricing|priced|prizes?|costs?|charges?|fees?|rates?)\b/g, ' price ')
    .replace(/\b(appts?)\b/g, ' appointment ')
    .replace(/\b(availabilities|availability|avail|availble|avialable)\b/g, ' available ')
    .replace(/\bdentists?\b/g, ' dental ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const stopWords = new Set([
    'a', 'about', 'address', 'addresses', 'all', 'an', 'and', 'any', 'are', 'area',
    'at', 'available', 'availability', 'book', 'bookable', 'booking', 'bookings',
    'business', 'businesses', 'can', 'charges', 'charge', 'cheapest', 'city',
    'clinic', 'clinics', 'close', 'closing', 'cost', 'costs', 'could', 'current',
    'currently', 'dear', 'directions', 'do', 'does', 'doctor', 'doctors', 'duration',
    'every', 'expensive', 'fee', 'fees', 'for', 'from', 'give', 'have', 'hello',
    'hey', 'hi', 'hour', 'hours', 'how', 'in', 'is', 'kindly', 'least', 'less',
    'list', 'located', 'location', 'locations', 'long', 'low', 'map', 'madam',
    'me', 'minutes', 'mins', 'much', 'my', 'near', 'nearby', 'need', 'now', 'of',
    'offer', 'offered', 'offers', 'offering', 'offerings', 'open', 'opening', 'out',
    'please', 'plz', 'pls', 'price', 'prices', 'pricing', 'provider', 'providers',
    'rate', 'rates', 'related', 'right', 'see', 'service', 'services', 'show',
    'sir', 'slot', 'slots', 'some', 'tell', 'the', 'their', 'there', 'these',
    'this', 'those', 'time', 'times', 'today', 'treatment', 'treatments', 'u',
    'want', 'what', 'when', 'where', 'which', 'with', 'work', 'working', 'would',
    'you', 'your'
  ]);
  let isOpen = false;

  const setOpen = (open) => {
    isOpen = open;
    panel.hidden = !open;
    panel.setAttribute('aria-hidden', String(!open));
    launcher.setAttribute('aria-expanded', String(open));
    launcher.setAttribute('aria-label', open ? 'Close SecondServe Guide' : 'Open SecondServe Guide');
    launcher.querySelector('.ss-chat-launcher-mark').innerHTML = open
      ? '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>'
      : iconMarkup;
    if (open) {
      input.focus();
      messages.scrollTop = messages.scrollHeight;
    } else {
      launcher.focus();
    }
  };

  const addMessage = (text, sender, action) => {
    const article = document.createElement('article');
    article.className = `ss-chat-message ss-chat-message-${sender}`;

    if (sender === 'bot') {
      const avatar = document.createElement('span');
      avatar.className = 'ss-chat-avatar';
      avatar.setAttribute('aria-hidden', 'true');
      avatar.innerHTML = iconMarkup;
      article.appendChild(avatar);
    }

    const bubble = document.createElement('div');
    bubble.className = 'ss-chat-bubble';
    const paragraph = document.createElement('p');
    paragraph.textContent = text;
    bubble.appendChild(paragraph);

    if (action) {
      const link = document.createElement('a');
      link.className = 'ss-chat-action';
      link.href = action.href;
      link.textContent = `${action.label} →`;
      bubble.appendChild(link);
    }

    const time = document.createElement('time');
    time.dateTime = new Date().toISOString();
    time.textContent = new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' }).format(new Date());
    bubble.appendChild(time);
    article.appendChild(bubble);
    messages.appendChild(article);
    messages.scrollTop = messages.scrollHeight;
  };

  const wordsIn = (value) => normalizeText(value)
    .split(/\s+/)
    .filter((word) => word.length > 2 && !stopWords.has(word));

  const getContext = (query, db) => {
    const terms = wordsIn(query);
    const businesses = Array.isArray(db.businesses) ? db.businesses : [];
    const activeServices = (Array.isArray(db.services) ? db.services : [])
      .filter((service) => service.active && !service.deleted)
      .map((service) => ({
        service,
        business: businesses.find((business) => business.id === service.businessId)
      }))
      .filter((record) => record.business);

    const providerMatches = businesses.filter((business) => {
      const searchable = normalizeText([business.name, business.category, business.city, business.address].join(' '));
      return terms.some((term) => searchable.includes(term));
    });
    const serviceMatches = activeServices.filter(({ service }) => {
      const serviceWords = wordsIn(service.name);
      return terms.some((term) => serviceWords.some((word) => word.includes(term) || term.includes(word)));
    });
    const providerIds = new Set(providerMatches.map((business) => business.id));
    const scopedServiceMatches = serviceMatches.filter(({ business }) => providerIds.size === 0 || providerIds.has(business.id));
    const scopedRecords = (records) => providerIds.size > 0
      ? records.filter(({ business }) => providerIds.has(business.id))
      : records;
    const providerWords = new Set(providerMatches.flatMap((business) =>
      wordsIn([business.name, business.category, business.city, business.address].join(' '))
    ));
    const hasUnmatchedTerms = terms.some((term) =>
      !Array.from(providerWords).some((word) => word.includes(term) || term.includes(word))
    );
    const selectedServices = scopedServiceMatches.length > 0
      ? scopedServiceMatches
      : serviceMatches.length > 0
        ? serviceMatches
        : terms.length === 0 || (providerIds.size > 0 && !hasUnmatchedTerms)
          ? scopedRecords(activeServices)
          : [];

    return {
      terms,
      businesses: providerMatches,
      services: selectedServices,
      matchedServices: serviceMatches
    };
  };

  const formatPrice = (service) => service.price == null || !Number.isFinite(Number(service.price))
    ? 'price not listed'
    : UI.formatCurrency(Number(service.price));

  const formatService = ({ service, business }) =>
    `${service.name} at ${business.name}: ${formatPrice(service)}${service.durationMinutes ? ` · ${service.durationMinutes} min` : ''}.`;

  const availableSlotsFor = (records, db) => {
    const serviceIds = new Set(records.map(({ service }) => service.id));
    const today = new Date();
    const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    return (Array.isArray(db.slots) ? db.slots : [])
      .filter((slot) =>
        slot.status === 'OPEN' &&
        serviceIds.has(slot.serviceId) &&
        !(db.bookings || []).some(
          (booking) =>
            booking.slotId === slot.id &&
            (booking.status === 'PENDING_CONFIRMATION' || booking.status === 'CONFIRMED')
        )
      )
      .filter((slot) => {
        if (!slot.slotDate || slot.slotDate < todayKey) return false;
        if (slot.slotDate > todayKey || !slot.startTime) return true;
        return new Date(`${slot.slotDate}T${slot.startTime}`).getTime() > Date.now();
      })
      .sort((a, b) => `${a.slotDate}T${a.startTime}`.localeCompare(`${b.slotDate}T${b.startTime}`));
  };

  const getOperatingHours = (business) => {
    const hours = business.operatingHours || business.openingHours || business.hours;
    if (typeof hours === 'string' && hours.trim()) return hours.trim();
    const opening = business.openingTime || business.openTime;
    const closing = business.closingTime || business.closeTime;
    if (opening && closing) return `${opening}–${closing}`;
    return null;
  };

  const getMyBookings = (db) => {
    const user = Auth.getCurrentUser();
    return user
      ? (Array.isArray(db.bookings) ? db.bookings : [])
          .filter((booking) => booking.customerId === user.id)
          .slice()
          .reverse()
      : [];
  };

  const bookingSummary = (booking, db) => {
    const business = (db.businesses || []).find((item) => item.id === booking.businessId);
    const service = (db.services || []).find((item) => item.id === booking.serviceId);
    const slot = (db.slots || []).find((item) => item.id === booking.slotId);
    const payment = booking.payment;
    const amount = payment?.amount ?? service?.price;
    const bookingStatus = booking.status === 'PENDING_CONFIRMATION'
      ? 'AWAITING PROVIDER CONFIRMATION'
      : booking.status === 'DECLINED'
        ? 'DECLINED BY PROVIDER'
        : booking.status || 'STATUS UNKNOWN';
    const paymentSummary = payment?.refundStatus === 'REQUESTED'
      ? `refund requested for ${UI.formatCurrency(payment.refundAmount ?? payment.amount)}; awaiting the provider`
      : payment?.status === 'CUSTOMER_CONFIRMED'
        ? `paid${payment.verified ? ' and verified' : '; verification pending'}`
        : booking.status === 'CANCELLED' || booking.status === 'DECLINED'
          ? 'cancelled; no payment recorded'
          : booking.status === 'PENDING_CONFIRMATION'
            ? 'payment available after provider confirmation'
          : `payment due${amount == null ? '' : ` (${UI.formatCurrency(amount)})`}`;
    const appointmentTime = slot
      ? `${slot.slotDate || 'date not listed'} at ${slot.startTime || 'time not listed'}${slot.endTime ? `–${slot.endTime}` : ''}`
      : 'appointment time not listed';
    return `${service?.name || 'Appointment'} at ${business?.name || 'provider'} — ${bookingStatus}; ${appointmentTime}; ${paymentSummary}.`;
  };

  const getMyWaitlists = (db) => {
    const user = Auth.getCurrentUser();
    const entries = user && Array.isArray(db.waitlist)
      ? db.waitlist.filter((entry) => entry.customerId === user.id).slice().reverse()
      : [];
    return entries.map((entry) => {
      const business = (db.businesses || []).find((item) => item.id === entry.businessId);
      const service = (db.services || []).find((item) => item.id === entry.serviceId);
      const offer = (db.offers || []).find((item) => item.waitlistId === entry.id && item.status === 'PENDING');
      const slot = offer && (db.slots || []).find((item) => item.id === offer.slotId);
      const preferredTime = slot
        ? `offered ${slot.slotDate} at ${slot.startTime}`
        : entry.preferredDate
          ? `preferred ${entry.preferredDate}${entry.timeStart ? `, ${entry.timeStart}–${entry.timeEnd || ''}` : ''}`
          : 'no preferred time listed';
      return `${service?.name || 'Service'} at ${business?.name || 'provider'} — ${entry.status || 'WAITING'}, ${preferredTime}.`;
    });
  };

  const answerQuestion = (query, db) => {
    const normalized = normalizeText(query);
    const context = getContext(query, db);
    const records = context.services;
    const hasServiceTerm = /\b(services?|treatments?|procedures?|offerings?)\b/.test(normalized);
    const isPrice = /\b(price|amount|how much|cheap|cheapest|affordable|expensive|lowest|highest|priciest)\b/.test(normalized);
    const asksExplicitServiceList = /\b(list|show|tell|give|what|which|all|every|offer|provide)\b/.test(normalized);
    const asksBroadAvailableServices = /\b(services|treatments|procedures|offerings)\b/.test(normalized) &&
      /\b(available|availability)\b/.test(normalized) &&
      context.matchedServices.length === 0;
    const asksCatalog = hasServiceTerm && (
      isPrice || asksExplicitServiceList || asksBroadAvailableServices
    );
    const asksSchedule = /\b(slots?|available|schedule|calendar|vacant|earlier|earliest|waitlists?|waiting list|free time|next available|openings?)\b/.test(normalized) &&
      !/\b(hours?|hrs)\b/.test(normalized);
    const asksAppointmentTime = /\b(appointments?|appointment time|appointment times|timing|timings)\b/.test(normalized) &&
      /\b(when|time|timing|available|open|next|free)\b/.test(normalized);
    const isAvailability = !asksCatalog && (
      asksSchedule ||
      asksAppointmentTime ||
      (context.matchedServices.length > 0 && /\b(available|open|free)\b/.test(normalized))
    );
    const isHours = /\b(hours?|opening|closing|close|operating)\b/.test(normalized) ||
      /\b(when|what time|is|are)\b.*\b(open|close)\b/.test(normalized);
    const isLocation = /\b(where|address|location|located|directions|map|city|area)\b/.test(normalized);
    const isDuration = /\b(duration|long|minutes?|mins|time taken|takes)\b/.test(normalized);
    const asksMedicalAdvice = /\b(symptoms?|diagnos\w*|medicines?|medications?|prescriptions?|dosage|cure|disease|infection|fever|rash|allerg\w*|emergency)\b/.test(normalized) ||
      /\b(should i|what should i)\b.*\b(take|use|do|visit)\b/.test(normalized);
    const hasBookingTerm = /\b(bookings?|appointments?|visits?)\b/.test(normalized);
    const asksMyBookings = hasBookingTerm &&
      /\b(my|mine|do i have|have i|i booked|booking history|appointment history|booking status|appointment status)\b/.test(normalized) &&
      !/\b(payments?|paid|pay|refunds?|refunded|receipts?|billing)\b/.test(normalized) &&
      !/\b(cancel|cancellation|cancelled|canceled|reschedule|move)\b/.test(normalized);
    const asksCancellation = /\b(cancel|cancellation|cancelled|canceled|reschedule|rescheduling)\b/.test(normalized);
    const hasWaitlistTerm = /\b(waitlists?|waiting list)\b/.test(normalized);
    const asksMyWaitlist = hasWaitlistTerm && /\b(my|mine|status|am i|did i|do i have|have i|i joined)\b/.test(normalized);
    const asksPayment = /\b(payments?|paid|pay|refunds?|refunded|receipts?|billing)\b/.test(normalized);
    const asksHowToBook = /\b(how|where|can|want|need)\b.*\b(book|reserve|reservation|schedule)\b/.test(normalized) ||
      /\bhow to book\b/.test(normalized);
    const isGreeting = /^(hi|hello|hey|howdy|good morning|good afternoon|good evening)( there)?$/.test(normalized);
    const hasListings = records.length > 0;

    if (isGreeting) {
      return {
        text: 'Hi! I can help with provider services, prices, durations, open slots, hours, and locations. I can also look up your bookings, waitlist, and payment status.',
        action: { label: 'Explore providers', href: 'explore.html' }
      };
    }

    if (/\b(thanks|thank you|thx)\b/.test(normalized)) {
      return { text: 'You’re welcome! Ask me about a service, appointment, provider, or your account.', action: null };
    }

    if (asksMedicalAdvice && !isPrice && !asksCatalog && context.matchedServices.length === 0) {
      return {
        text: 'I can only help with SecondServe listings and appointment information, not symptoms, diagnoses, or treatment advice. Please contact a qualified healthcare professional. If this is an emergency, contact your local emergency service.',
        action: { label: 'Explore providers', href: 'explore.html' }
      };
    }

    if (asksMyBookings) {
      const bookings = getMyBookings(db).slice(0, 5);
      return {
        text: bookings.length
          ? `Here are your latest booking details: ${bookings.map((booking) => bookingSummary(booking, db)).join(' ')}`
          : 'I could not find any bookings linked to your account yet.',
        action: { label: 'View bookings', href: 'bookings.html' }
      };
    }

    if (asksCancellation) {
      return {
        text: 'I can’t change a booking in chat. Open Bookings & Waitlists and use “Cancel Booking” for a confirmed appointment. For a paid cancellation, SecondServe records a full refund request for the provider to process.',
        action: { label: 'Manage bookings', href: 'bookings.html' }
      };
    }

    if (hasWaitlistTerm) {
      if (asksMyWaitlist) {
        const entries = getMyWaitlists(db).slice(0, 5);
        return {
          text: entries.length
            ? `Your latest waitlist requests: ${entries.join(' ')}`
            : 'You do not have any waitlist requests yet. You can join a Smart Waitlist from a provider’s service listing.',
          action: { label: 'View providers', href: 'explore.html' }
        };
      }
      return {
        text: 'To join a Smart Waitlist, open Explore Providers and choose “Join Smart Waitlist” under the service you want. SecondServe will notify you if an earlier slot is offered.',
        action: { label: 'Explore providers', href: 'explore.html' }
      };
    }

    if (asksPayment) {
      const bookings = getMyBookings(db).slice(0, 5);
      const bookingPayments = bookings.map((booking) => bookingSummary(booking, db));
      const asksRefund = /\b(refunds?|refunded)\b/.test(normalized);
      return {
        text: bookings.length
          ? `${asksRefund ? 'Your recent refund and payment details' : 'Your recent payment details'}: ${bookingPayments.join(' ')}`
          : asksRefund
            ? 'I could not find a refund request linked to your account. Check Payments & Refunds for the latest status.'
            : 'Appointment payments and receipts are available in Payments & Refunds after you book.',
        action: { label: 'Open payments & refunds', href: 'payments.html' }
      };
    }

    if (asksHowToBook) {
      return {
        text: 'To request an appointment, open Explore Providers, choose a service, then select an open slot. The provider will confirm or decline your request; payment becomes available after confirmation. If no slot suits you, you can join that service’s Smart Waitlist.',
        action: { label: 'Explore providers', href: 'explore.html' }
      };
    }

    if (isLocation) {
      const businesses = context.businesses.length > 0
        ? context.businesses
        : context.terms.length === 0
          ? (Array.isArray(db.businesses) ? db.businesses : [])
          : [];
      if (businesses.length === 0) {
        return {
          text: context.terms.length
            ? 'I could not find that provider in the current listings. Check the name or browse the directory.'
            : 'Provider locations are not listed yet.',
          action: { label: 'Explore providers', href: 'explore.html' }
        };
      }
      const locations = businesses.slice(0, 5).map((business) => {
        const address = String(business.address || '').trim();
        const city = String(business.city || '').trim();
        const includesCity = address && city && address.toLowerCase().includes(city.toLowerCase());
        const location = includesCity ? address : [address, city].filter(Boolean).join(', ');
        return `${business.name || 'Provider'}: ${location || 'address not listed'}.`;
      });
      return {
        text: locations.join(' '),
        action: { label: 'Explore providers', href: 'explore.html' }
      };
    }

    if (isHours && !isAvailability) {
      const providers = context.businesses.length > 0
        ? context.businesses
        : context.terms.length > 0
          ? []
          : (Array.isArray(db.businesses) ? db.businesses : []);
      const listed = providers
        .map((business) => ({ business, hours: getOperatingHours(business) }))
        .filter((record) => record.hours);
      if (listed.length > 0) {
        return {
          text: listed.slice(0, 3).map(({ business, hours }) => `${business.name}: ${hours}.`).join(' '),
          action: { label: 'Explore providers', href: 'explore.html' }
        };
      }
      if (context.terms.length > 0 && context.businesses.length === 0) {
        return {
          text: 'I could not find that provider in the current listings. Check the provider name or browse the directory.',
          action: { label: 'Explore providers', href: 'explore.html' }
        };
      }
      const providerNames = context.businesses.map((business) => business.name).filter(Boolean);
      return {
        text: providerNames.length
          ? `${providerNames.join(', ')} ${providerNames.length === 1 ? 'has' : 'have'} not listed opening or closing hours in SecondServe yet. Please contact the provider to confirm.`
          : 'Provider opening and closing hours are not listed in SecondServe yet. Please contact the provider to confirm.',
        action: { label: 'Explore providers', href: 'explore.html' }
      };
    }

    if (isAvailability) {
      if (!hasListings) {
        return {
          text: 'I could not find a matching listed service. Try a service or provider name, or browse the provider directory.',
          action: { label: 'Explore providers', href: 'explore.html' }
        };
      }
      const slots = availableSlotsFor(records, db);
      if (slots.length === 0) {
        return {
          text: `There are no future open slots currently listed for ${records.slice(0, 3).map(({ service }) => service.name).join(', ')}. You can check again later or join a waitlist.`,
          action: { label: 'Explore providers & waitlists', href: 'explore.html' }
        };
      }
      const serviceById = new Map(records.map(({ service, business }) => [service.id, { service, business }]));
      const slotDetails = slots.slice(0, 4).map((slot) => {
        const record = serviceById.get(slot.serviceId);
        const time = slot.endTime ? `${slot.startTime}–${slot.endTime}` : slot.startTime;
        return `${record.service.name} at ${record.business.name}: ${slot.slotDate} · ${time}`;
      });
      return {
        text: `Here are the next open slots currently listed: ${slotDetails.join('; ')}.`,
        action: { label: 'Book or join a waitlist', href: 'explore.html' }
      };
    }

    if (isDuration && !isAvailability) {
      if (!hasListings) {
        return {
          text: 'I could not find a matching listed service. Try its service or provider name, or browse the directory.',
          action: { label: 'Explore providers', href: 'explore.html' }
        };
      }
      return {
        text: records.slice(0, 5).map(({ service, business }) =>
          `${service.name} at ${business.name} takes ${service.durationMinutes ? `${service.durationMinutes} minutes` : 'a duration not listed'}${service.price == null ? '' : ` and costs ${UI.formatCurrency(service.price)}`}.`
        ).join(' '),
        action: { label: 'View providers & book', href: 'explore.html' }
      };
    }

    if (isPrice || asksCatalog || context.matchedServices.length > 0) {
      if (!hasListings) {
        const hasActiveServices = (Array.isArray(db.services) ? db.services : [])
          .some((service) => service.active && !service.deleted);
        return {
          text: hasActiveServices
            ? 'I could not find a matching listed service. Try another service or provider name, or browse the directory.'
            : 'Providers have not listed any active services yet.',
          action: { label: 'Explore providers', href: 'explore.html' }
        };
      }
      const sortedRecords = /\b(cheapest|lowest|least expensive|most affordable)\b/.test(normalized)
        ? records.slice().sort((a, b) => Number(a.service.price ?? Infinity) - Number(b.service.price ?? Infinity))
        : /\b(most expensive|highest|priciest)\b/.test(normalized)
          ? records.slice().sort((a, b) => Number(b.service.price ?? -Infinity) - Number(a.service.price ?? -Infinity))
          : records;
      return {
        text: sortedRecords.slice(0, 5).map(formatService).join(' '),
        action: { label: 'View providers & book', href: 'explore.html' }
      };
    }

    if (context.matchedServices.length > 0) {
      return {
        text: records.slice(0, 5).map(formatService).join(' '),
        action: { label: 'View providers & book', href: 'explore.html' }
      };
    }

    return {
      text: 'I can help with provider services, prices, durations, available slots, opening hours, locations, booking steps, waitlists, your booking status, and payment or refund status. Try “list services and prices,” “where is Willow Dental?”, or “what is my booking status?”',
      action: { label: 'Explore providers', href: 'explore.html' }
    };
  };

  const submitQuestion = (question) => {
    const query = String(question || '').trim();
    if (!query) return;
    addMessage(query, 'user');
    suggestions.hidden = true;
    input.value = '';
    const db = MockBackend.init();
    const answer = answerQuestion(query, db);
    addMessage(answer.text, 'bot', answer.action);
  };

  launcher.addEventListener('click', () => setOpen(!isOpen));
  closeButton.addEventListener('click', () => setOpen(false));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    submitQuestion(input.value);
  });
  suggestions.querySelectorAll('[data-chat-question]').forEach((button) => {
    button.addEventListener('click', () => submitQuestion(button.dataset.chatQuestion));
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && isOpen) setOpen(false);
  });
});
