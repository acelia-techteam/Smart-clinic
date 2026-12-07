export function getClinicianAvatarUrl(clinician = {}) {
  const name = String(clinician.full_name || clinician.name || '').toLowerCase();
  const id = String(clinician.id || '').toLowerCase();
  const specialty = String(clinician.specialty || '').toLowerCase();

  if (id.includes('mary') || name.includes('mary') || specialty.includes('nurse')) {
    return '/images/doctors/nurse-mary.jpg';
  }
  if (id.includes('arjun') || name.includes('arjun') || specialty.includes('cardio')) {
    return '/images/doctors/doc-arjun.jpg';
  }
  if (id.includes('kavita') || name.includes('kavita') || specialty.includes('pediat') || specialty.includes('derma')) {
    return '/images/doctors/doc-kavita.jpg';
  }
  if (name.includes('dr. ') && (name.includes('vikram') || name.includes('raj') || name.includes('rohan') || name.includes('suresh'))) {
    return '/images/doctors/doc-arjun.jpg';
  }
  return '/images/doctors/doc-sunita.jpg';
}

export function getLocalDateIso(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getUpcomingDateOptions(daysCount = 7) {
  const list = [];
  const base = new Date();
  for (let i = 0; i < daysCount; i += 1) {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    const iso = getLocalDateIso(d);
    const dayLabel = i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : d.toLocaleDateString('en-IN', { weekday: 'short' });
    const dateLabel = d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
    list.push({ iso, dayLabel, dateLabel });
  }
  return list;
}
