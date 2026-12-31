const DATA_URL = './data/dashboard.json';
const BASE_LAYERS = {
  'Freemap Outdoor': () => L.tileLayer('https://outdoor.tiles.freemap.sk/{z}/{x}/{y}', { maxZoom: 19, attribution: '© Freemap Slovakia' }),
  'OpenStreetMap': () => L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap contributors' }),
  'OpenTopoMap': () => L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { maxZoom: 17, attribution: 'Map data: © OpenStreetMap contributors, SRTM | Map style: © OpenTopoMap (CC-BY-SA)' }),
  'Műholdkép · Esri': () => L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Tiles © Esri' }),
};
const OVERLAY_LAYERS = {
  'Turistautak.hu': () => L.tileLayer('https://a.tile.openstreetmap.hu/tt/{z}/{x}/{y}.png', { maxZoom: 19, opacity: .8, attribution: 'Turistautak.hu' }),
  'Waymarked hiking trails': () => L.tileLayer('https://tile.waymarkedtrails.org/hiking/{z}/{x}/{y}.png', { maxZoom: 18, opacity: .8, attribution: '© Waymarked Trails, © OpenStreetMap contributors' }),
};

const METRICS = {
  pace: { label: 'Tempó', unit: 'perc/km', value: r => r.speed_m_s > 0 ? 1000 / r.speed_m_s / 60 : null, format: v => formatPace(v), invert: true },
  speed: { label: 'Sebesség', unit: 'km/h', value: r => r.speed_m_s > 0 ? r.speed_m_s * 3.6 : null, format: v => `${fmt(v, 1)} km/h` },
  heart_rate_bpm: { label: 'Pulzus', unit: 'ütés/perc', format: v => `${fmt(v, 0)} bpm` },
  cadence_spm: { label: 'Kadencia · FIT', unit: 'FIT-egység', format: v => `${fmt(v, 0)} FIT` },
  power_w: { label: 'Teljesítmény', unit: 'W', format: v => `${fmt(v, 0)} W` },
  altitude_m: { label: 'Magasság', unit: 'm', format: v => `${fmt(v, 0)} m` },
  temperature_c: { label: 'Hőmérséklet', unit: '°C', format: v => `${fmt(v, 1)} °C` },
  respiration_rate_bpm: { label: 'Légzésszám', unit: 'légzés/perc', format: v => `${fmt(v, 0)} /perc` },
  vertical_oscillation_mm: { label: 'Függőleges oszcilláció', unit: 'mm', format: v => `${fmt(v, 0)} mm` },
  ground_contact_time_ms: { label: 'Talajérintési idő', unit: 'ms', format: v => `${fmt(v, 0)} ms` },
  vertical_ratio_pct: { label: 'Függőleges arány', unit: '%', format: v => `${fmt(v, 1)}%` },
  step_length_mm: { label: 'Lépéshossz', unit: 'mm', format: v => `${fmt(v, 0)} mm` },
};

const app = { data: null, selectedId: null, selectedDetail: null, map: null, routeLayer: null, fullscreenListener: null,
  reference: { selectedId: null, map: null, routeLayer: null, fullscreenListener: null } };
const viewId = (scope, id) => scope === 'reference' ? (id === 'activity-detail' ? 'reference-detail' : `reference-${id}`) : id;
const viewState = scope => scope === 'reference' ? app.reference : app;
const number = value => {
  if (value === '' || value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};
const fmt = (value, digits = 1) => value === null || value === undefined || !Number.isFinite(Number(value)) ? '—' : new Intl.NumberFormat('hu-HU', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Number(value));
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const localDate = value => {
  if (!value) return '—';
  const date = new Date(`${String(value).slice(0, 10)}T12:00:00`);
  return new Intl.DateTimeFormat('hu-HU', { year: 'numeric', month: 'short', day: 'numeric' }).format(date).replaceAll('.', '');
};
const shortDate = value => {
  if (!value) return '—';
  const date = new Date(`${String(value).slice(0, 10)}T12:00:00`);
  return new Intl.DateTimeFormat('hu-HU', { month: 'short', day: 'numeric' }).format(date).replaceAll('.', '');
};
const duration = minutes => {
  const parsed = number(minutes);
  if (parsed === null || !Number.isFinite(parsed)) return '—';
  const total = Math.round(parsed * 60);
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
};
const formatPace = min => {
  if (!Number.isFinite(Number(min)) || Number(min) <= 0) return '—';
  const total = Math.round(Number(min) * 60);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};
const km = value => value === null || value === undefined || value === '' ? '—' : `${fmt(value, 2)} km`;
const sportLabel = activity => {
  const sport = String(activity?.sport || '').toLowerCase();
  if (sport.includes('hiking')) return 'Túra';
  if (sport.includes('running')) return String(activity?.sub_sport || '').toLowerCase().includes('treadmill') ? 'Futás · futópad' : 'Futás';
  return activity?.sport || 'Egyéb mozgás';
};
const isRun = activity => String(activity?.sport || '').toLowerCase().includes('running');

async function loadDashboard() {
  try {
    const response = await fetch(DATA_URL, { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    app.data = await response.json();
    initialize();
  } catch (error) {
    document.querySelector('main').innerHTML = `<div class="section-wrap error-banner"><strong>Az edzésadatok nem tölthetők be.</strong><p>Előbb frissítsd az adatokat a PowerShellből futtatott <code>build_dashboard_data.py</code> paranccsal, és indítsd az oldalt a projekt gyökeréből.</p><small>${esc(error.message)}</small></div>`;
  }
}

function initialize() {
  const activities = app.data.activities || [];
  const dates = activities.map(a => a.local_date).filter(Boolean).sort();
  document.getElementById('data-range').textContent = dates.length ? `${shortDate(dates[0])} — ${shortDate(dates.at(-1))} · ${activities.length} FIT` : 'Nincs FIT-adat';
  renderNextWorkout();
  renderStats();
  renderLongTerm();
  renderWeeklyChart();
  renderActivityList();
  renderReferenceList();
  renderPlan();
  document.getElementById('activity-filter').addEventListener('change', () => renderActivityList(true));
  document.getElementById('plan-filter').addEventListener('change', renderPlan);
}

function renderReferenceList() {
  const references = [...(app.data.reference_runs || [])].sort((a, b) => b.local_date.localeCompare(a.local_date));
  const list = document.getElementById('reference-list-items');
  if (!references.length) {
    list.innerHTML = '<p class="table-note">Nincs rögzített referenciafutás.</p>';
    document.getElementById('reference-detail').innerHTML = '<div class="empty-state"><h3>Nincs referenciafutás</h3></div>';
    return;
  }
  list.innerHTML = references.map(run => `<button class="activity-item reference-item" type="button" data-reference-id="${esc(run.activity_id)}"><span class="activity-item-top"><span class="activity-item-date">${esc(localDate(run.local_date))}</span><span class="activity-type">${esc(run.label)}</span></span><span class="activity-item-sub"><b>${duration(number(run.duration_s) / 60)}</b><span>${fmt(number(run.distance_m) / 1000, 0)} km</span><span>${formatPace(run.pace_min_per_km)}/km</span></span></button>`).join('');
  list.querySelectorAll('.reference-item').forEach(button => button.addEventListener('click', () => selectReference(button.dataset.referenceId)));
  selectReference(references[0].activity_id);
}

async function selectReference(id) {
  const state = app.reference;
  state.selectedId = String(id);
  document.querySelectorAll('.reference-item').forEach(button => button.classList.toggle('selected', button.dataset.referenceId === state.selectedId));
  const reference = (app.data.reference_runs || []).find(run => String(run.activity_id) === state.selectedId);
  const detailEl = document.getElementById('reference-detail');
  if (!reference?.activity) return;
  detailEl.innerHTML = '<div class="empty-state"><h3>FIT-adatok betöltése</h3></div>';
  try {
    const response = await fetch(`./data/details/${encodeURIComponent(id)}.json`, { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const detail = await response.json();
    if (state.selectedId !== String(id)) return;
    renderActivityDetail(reference.activity, detail, 'reference');
  } catch (error) {
    if (state.selectedId === String(id)) detailEl.innerHTML = `<div class="error-banner">A referencia részletei nem tölthetők be. ${esc(error.message)}</div>`;
  }
}

function getPlanById(id) {
  return (app.data.plans || []).find(plan => plan.matched_activity_id === String(id)) || null;
}

function renderNextWorkout() {
  const container = document.getElementById('next-workout');
  if (!container) return;
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const next = [...(app.data.plans || [])]
    .filter(plan => plan.planned_date >= today && !plan.matched_activity_id && !/kimaradt/i.test(plan.existing_outcome || ''))
    .sort((a, b) => a.planned_date.localeCompare(b.planned_date))[0];
  if (!next) {
    container.innerHTML = '<div class="next-workout-heading"><p class="eyebrow">KÖVETKEZŐ EDZÉS</p><h2>Nincs további betervezett alkalom</h2></div><p class="next-workout-empty">Amint frissül a terv, itt jelenik meg a következő edzés részletes leírása.</p>';
    return;
  }
  const dayOffset = Math.round((new Date(`${next.planned_date}T12:00:00`) - new Date(`${today}T12:00:00`)) / 86400000);
  const timing = dayOffset === 0 ? 'MA' : dayOffset === 1 ? 'HOLNAP' : 'KÖVETKEZŐ ALKALOM';
  const workout = [next.planned_workout, next.plan_note ? `Megjegyzés: ${next.plan_note}` : ''].filter(Boolean).join('\n\n');
  const outcome = next.existing_outcome ? `<p class="next-workout-note">Naplómegjegyzés: ${esc(next.existing_outcome)}</p>` : '';
  container.innerHTML = `<div class="next-workout-top"><div class="next-workout-heading"><p class="eyebrow">KÖVETKEZŐ EDZÉS</p><h2>${esc(localDate(next.planned_date))} <span>· ${esc(next.planned_day || '')}</span></h2></div><span class="next-workout-badge">${timing}</span></div><p class="next-workout-type">${esc(next.planned_type || 'Tervezett edzés')} · ${esc(next.week)}. tervhét</p><div class="next-workout-plan">${esc(workout || 'Ehhez az alkalomhoz nincs részletes leírás.').replaceAll('\n', '<br>')}</div>${outcome}<a class="next-workout-link" href="#plan">Ugrás a teljes tervhez <span aria-hidden="true">↓</span></a>`;
}

function completedWeekAverage() {
  const activities = app.data.activities || [];
  const latestDate = activities.map(a => a.local_date).filter(Boolean).sort().at(-1);
  if (!latestDate) return null;
  const d = new Date(`${latestDate}T12:00:00`);
  const monday = new Date(d);
  monday.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  const mondayIso = monday.toISOString().slice(0, 10);
  const complete = (app.data.weeks || []).filter(w => w.week_start < mondayIso && number(w.recorded_run_weeks_4w) >= 4 && number(w.mean_weekly_distance_4w_km) !== null);
  return complete.length ? number(complete.at(-1).mean_weekly_distance_4w_km) : null;
}

function renderStats() {
  const activities = app.data.activities || [];
  const runs = activities.filter(isRun);
  const hikes = activities.filter(a => String(a.sport || '').toLowerCase().includes('hiking'));
  const totalKm = runs.reduce((sum, a) => sum + (number(a.distance_km) || 0), 0);
  const longest = runs.reduce((max, a) => Math.max(max, number(a.distance_km) || 0), 0);
  const avg = completedWeekAverage();
  const cards = [
    ['FUTÁS', `${runs.length}`, `${hikes.length ? `+ ${hikes.length} túra külön naplózva` : 'rögzített futás'}`],
    ['ÖSSZES FUTÓTÁV', fmt(totalKm, 1), 'km · túrák nélkül'],
    ['LEGHOSSZABB FUTÁS', fmt(longest, 1), 'km · FIT alapján'],
    ['4 TELJES HÉT ÁTLAGA', avg === null ? '—' : fmt(avg, 1), 'km futás / hét'],
  ];
  document.getElementById('stats').innerHTML = cards.map(([label, value, note]) => `<article class="stat-card"><span class="stat-label">${label}</span><strong class="stat-value">${value}${label === 'FUTÁS' ? '' : label === 'ÖSSZES FUTÓTÁV' || label === 'LEGHOSSZABB FUTÁS' || label.startsWith('4 TELJES') ? `<small>${label === 'ÖSSZES FUTÓTÁV' ? ' km' : label === 'LEGHOSSZABB FUTÁS' ? ' km' : ''}</small>` : ''}</strong><span class="stat-note">${esc(note)}</span></article>`).join('');
}

function renderLongTerm() {
  const activities = app.data.activities || [];
  const runs = activities.filter(isRun).sort((a, b) => a.local_date.localeCompare(b.local_date));
  const plans = app.data.plans || [];
  const fullAvg = completedWeekAverage();
  const totalRunKm = runs.reduce((sum, a) => sum + (number(a.distance_km) || 0), 0);
  const completedWeeks = (app.data.weeks || []).filter(w => number(w.recorded_run_weeks_4w) >= 4);
  const weeksWithThreeRuns = completedWeeks.filter(w => number(w.run_count) >= 3).length;
  const plannedThrough = plans.map(p => p.planned_date).filter(Boolean).sort().at(-1);
  const longRuns = runs.filter(a => /hosszú/i.test(getPlanById(a.activity_id)?.planned_type || '') || /hosszú/i.test(getPlanById(a.activity_id)?.planned_workout || ''));
  const missedPlans = plans.filter(plan => /kimaradt/i.test(plan.existing_outcome || ''));
  const missedNote = missedPlans.length
    ? `A tervnapló szerint ${missedPlans.map(plan => `${localDate(plan.planned_date)}-i ${plan.planned_type?.toLowerCase() || 'edzés'} (${plan.planned_workout}) kimaradt: ${plan.existing_outcome}`).join('; ')}. A kimaradt alkalmakat nem kell bepótolni; a következő soron következő tervalkalommal folytasd.`
    : '';
  const lastLong = longRuns.at(-1), previousLong = longRuns.at(-2);
  const longProgress = lastLong && previousLong
    ? `Az utolsó két hosszú futás ${fmt(previousLong.distance_km, 2)} → ${fmt(lastLong.distance_km, 2)} km-re nőtt (${Math.round((number(lastLong.distance_km) / number(previousLong.distance_km) - 1) * 100)}%). Az idő ${duration(previousLong.duration_min)} → ${duration(lastLong.duration_min)}, a tempó ${formatPace(previousLong.pace_min_per_km)} → ${formatPace(lastLong.pace_min_per_km)}/km, az átlagpulzus ${fmt(previousLong.avg_hr_bpm, 0)} → ${fmt(lastLong.avg_hr_bpm, 0)} bpm: jó állóképességi jel, mert a nagyobb táv hasonló tempó és pulzus mellett sikerült.`
    : 'A hosszú futások fejlődésének megítéléséhez még legalább két összehasonlítható alkalom kell.';
  const gps = new Set(app.data.route_ids || []);
  const outdoor = runs.filter(a => gps.has(String(a.activity_id)));
  const early = outdoor.slice(0, 2), recent = outdoor.slice(-3);
  const avg = (arr, key) => arr.length ? arr.reduce((s, a) => s + (number(a[key]) || 0), 0) / arr.length : null;
  const metricMedian = (arr, key) => {
    const values = arr.map(a => number(a.record_metrics?.[key]?.median)).filter(v => v !== null).sort((a,b) => a-b);
    return values.length ? values.length % 2 ? values[(values.length-1)/2] : (values[values.length/2-1] + values[values.length/2]) / 2 : null;
  };
  const gctA = metricMedian(early, 'ground_contact_time_ms'), gctB = metricMedian(recent, 'ground_contact_time_ms');
  const stepA = metricMedian(early, 'step_length_mm'), stepB = metricMedian(recent, 'step_length_mm');
  const gctTrend = gctA !== null && gctB !== null ? `A GPS-es futások első két és legutóbbi három edzésének medián talajérintési ideje ${fmt(gctA,0)} → ${fmt(gctB,0)} ms (−${fmt(gctA-gctB,0)} ms); a kb. ${formatPace(avg(early,'pace_min_per_km'))}–${formatPace(avg(recent,'pace_min_per_km'))}/km tempó mellett ez biztató, de még rövid trend.` : 'A talajérintési idő trendjéhez kevés összevethető GPS-es alkalom van.';
  const stepTrend = stepA !== null && stepB !== null ? `A lépéshossz mediánja ${fmt(stepA,0)} → ${fmt(stepB,0)} mm (−${fmt(stepA-stepB,0)} mm), az egyes edzések között viszont ingadozik; ebből még nem látszik stabil változás, és nem cél önmagában a hosszabb lépés.` : 'A lépéshossz trendjének megítéléséhez további összehasonlítható futások kellenek.';
  const hrA = avg(early,'avg_hr_bpm'), hrB = avg(recent,'avg_hr_bpm');
  const volume = fullAvg !== null ? `Az utolsó négy lezárt, dátum szerinti héten ${fmt(fullAvg,1)} km volt az átlagos futótáv; ezek közül ${weeksWithThreeRuns} héten rögzült mindhárom futás. A heti mennyiség így a tervezett ritmushoz képest követhető.` : 'A heti mennyiség megítéléséhez még kevés lezárt hét áll rendelkezésre.';
  const otherCount = activities.length - runs.length;
  const planWeekCount = Math.max(0, ...plans.map(p => number(p.week) || 0));
  const controlPlans = plans.filter(plan => /5 km-es kontrollteszt/i.test(plan.planned_workout || ''));
  const controlPlan = controlPlans.find(plan => !plan.matched_activity_id && !/kimaradt/i.test(plan.existing_outcome || ''));
  const reference = (app.data.reference_runs || []).find(run => number(run.distance_m) === 5000);
  const latestControl = controlPlans.filter(plan => plan.matched_activity_id).at(-1);
  const controlActivity = latestControl ? activities.find(a => String(a.activity_id) === String(latestControl.matched_activity_id)) : null;
  const controlTime = number(controlActivity?.best_5k?.duration_s);
  const referenceTime = number(reference?.duration_s);
  const controlDelta = controlTime !== null && referenceTime !== null ? Math.round(controlTime - referenceTime) : null;
  const referenceNote = reference ? `<li>Az <a href="https://connect.garmin.com/app/activity/${encodeURIComponent(reference.activity_id)}" target="_blank" rel="noopener noreferrer">${esc(localDate(reference.local_date))} referenciafutás</a> legjobb 5 km-es részideje ${duration(referenceTime / 60)}, átlagtempója ${formatPace(reference.pace_min_per_km)}/km, átlagpulzusa ${fmt(reference.avg_hr_bpm, 0)} bpm. ${controlDelta !== null ? `A legutóbbi kontroll ${duration(controlTime / 60)}, ${controlDelta === 0 ? 'azonos idő' : `${duration(Math.abs(controlDelta) / 60)} ${controlDelta < 0 ? 'gyorsabb' : 'lassabb'}`} az alapidőnél.` : 'Még nincs új, összehasonlítható kontroll.'} ${controlPlan ? `A következő tervezett kontroll ${esc(localDate(controlPlan.planned_date))}.` : ''}</li>` : `<li>Még nincs rögzített 5 km-es referenciafutás. ${controlPlan ? `A következő kontroll ${esc(localDate(controlPlan.planned_date))}.` : ''}</li>`;
  const firstWeek = app.data.weeks?.[0];
  const firstRunNote = runs.some(a => a.local_date === '2026-11-03')
    ? `A november 3-i, 5,66 km-es futópados futás is bekerült: az első dátumblokk futótávja így ${fmt(firstWeek?.run_distance_km,1)} km.`
    : '';
  const html = `<p><strong>Edzői összkép:</strong> ${activities.length} Garmin-aktivitás van a naplóban: ${runs.length} futás (${fmt(totalRunKm,1)} km) és ${otherCount} túra vagy más mozgás. ${firstRunNote} ${volume}</p><p><strong>Állóképesség:</strong> ${longProgress}</p>${missedNote ? `<p><strong>Kimaradt terv:</strong> ${esc(missedNote)}</p>` : ''}<p><strong>Futómozgás GPS-es mintán:</strong> ${gctTrend} ${stepTrend} A korai és frissebb szabadtéri futások átlagpulzusa ${fmt(hrA,0)} → ${fmt(hrB,0)} bpm (${hrA !== null && hrB !== null ? `${hrB-hrA >= 0 ? '+' : ''}${fmt(hrB-hrA,0)} bpm` : '—'}). A futópados edzések beleszámítanak a futótávba és heti mennyiségbe, de GPS-es mozgástrendbe nem; az apró eltéréseket útvonal, fáradtság és időjárás is befolyásolja.</p><ul>${referenceNote}<li>A munkafüzet ${planWeekCount} számozott edzéshétre szól; a betegség miatti eltolás és a megismételt hét miatt a naptári követés ${app.data.weeks.length} dátum szerinti hétre nyúlik, ${esc(localDate(plannedThrough))}-ig. Kimaradás után a következő soron következő tervalkalommal folytasd.</li></ul>`;
  document.getElementById('long-term-copy').innerHTML = html;
}

function renderWeeklyChart() {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const rows = app.data.weeks || [];
  const width = 780, height = 220, left = 40, right = 12, top = 14, bottom = 31;
  const chartH = height - top - bottom, chartW = width - left - right;
  const maxKm = Math.max(20, ...rows.map(w => number(w.run_distance_km) || 0));
  const step = chartW / Math.max(1, rows.length);
  const barW = Math.min(15, step * .54);
  const y = value => top + chartH - (value / maxKm) * chartH;
  const parts = [];
  for (let tick = 0; tick <= maxKm; tick += 5) {
    parts.push(`<line x1="${left}" x2="${width - right}" y1="${y(tick)}" y2="${y(tick)}" class="chart-gridline"/><text x="${left - 8}" y="${y(tick) + 3}" text-anchor="end" class="chart-axis-label">${tick}</text>`);
  }
  const avgPoints = [];
  rows.forEach((week, index) => {
    const kmValue = number(week.run_distance_km) || 0;
    const x = left + index * step + (step - barW) / 2;
    const h = (kmValue / maxKm) * chartH;
    parts.push(`<rect x="${x.toFixed(1)}" y="${y(kmValue).toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(1, h).toFixed(1)}" rx="3" class="weekly-bar"><title>${esc(week.plan_week)}. tervhét · ${fmt(kmValue, 1)} km · ${esc(week.run_count)} futás / ${esc(week.planned_sessions)} tervezett alkalom</title></rect>`);
    if (week.week_start <= today && number(week.mean_weekly_distance_4w_km) !== null) {
      avgPoints.push([left + index * step + step / 2, y(number(week.mean_weekly_distance_4w_km))]);
    }
    if (index % 2 === 0 || index === rows.length - 1) parts.push(`<text x="${(left + index * step + step / 2).toFixed(1)}" y="${height - 8}" text-anchor="middle" class="chart-axis-label">${esc(week.plan_week)}</text>`);
  });
  if (avgPoints.length) {
    parts.push(`<polyline points="${avgPoints.map(([x, yy]) => `${x.toFixed(1)},${yy.toFixed(1)}`).join(' ')}" fill="none" stroke="#eaa66a" stroke-width="2" stroke-linejoin="round"/>`);
    avgPoints.forEach(([x, yy]) => parts.push(`<circle cx="${x}" cy="${yy}" r="3" fill="#eaa66a"/>`));
  }
  document.getElementById('weekly-chart').innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Heti futótáv és négyhetes átlag">${parts.join('')}</svg>`;
}

function renderActivityList(keepSelection = false) {
  const filter = document.getElementById('activity-filter').value;
  const activities = [...(app.data.activities || [])].sort((a, b) => b.local_date.localeCompare(a.local_date));
  const visible = activities.filter(a => filter === 'all' || (filter === 'running' ? isRun(a) : !isRun(a)));
  if (!keepSelection || !visible.some(a => a.activity_id === app.selectedId)) app.selectedId = visible[0]?.activity_id || null;
  document.getElementById('activity-list-items').innerHTML = visible.map(a => `
    <button class="activity-item ${a.activity_id === app.selectedId ? 'selected' : ''}" data-activity-id="${esc(a.activity_id)}" type="button">
      <span class="activity-item-top"><span class="activity-item-date">${esc(localDate(a.local_date))}</span><span class="activity-type">${esc(sportLabel(a))}</span></span>
      <span class="activity-item-sub"><b>${km(a.distance_km)}</b><span>${duration(a.duration_min)}</span><span>${formatPace(a.pace_min_per_km)}/km</span></span>
    </button>`).join('');
  document.querySelectorAll('.activity-item').forEach(button => button.addEventListener('click', () => selectActivity(button.dataset.activityId)));
  if (app.selectedId) selectActivity(app.selectedId, false);
}

async function selectActivity(id, updateList = true) {
  app.selectedId = String(id);
  if (updateList) {
    document.querySelectorAll('.activity-item').forEach(button => button.classList.toggle('selected', button.dataset.activityId === app.selectedId));
  }
  const activity = (app.data.activities || []).find(a => a.activity_id === app.selectedId);
  const detailEl = document.getElementById('activity-detail');
  if (!activity) return;
  detailEl.innerHTML = '<div class="empty-state"><span class="empty-icon">…</span><h3>FIT-adatok betöltése</h3></div>';
  try {
    const response = await fetch(`./data/details/${encodeURIComponent(app.selectedId)}.json`, { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const detail = await response.json();
    if (app.selectedId !== String(id)) return;
    app.selectedDetail = detail;
    renderActivityDetail(activity, detail);
  } catch (error) {
    if (app.selectedId !== String(id)) return;
    detailEl.innerHTML = `<div class="error-banner">A tevékenység részletes rekordjai nem tölthetők be: ${esc(error.message)}</div>`;
  }
}

function evaluationFor(plan, activity) {
  if (!plan) return { label: 'NINCS TERVPÁR', text: 'Ehhez a tevékenységhez nem találtam kapcsolódó tervsort.' };
  const dateNote = plan.date_match === 'egy nappal később'
    ? `A tervezett alkalom egy nappal később valósult meg (FIT-dátum: ${esc(localDate(activity.local_date))}).`
    : plan.date_match === 'hétvégi áthelyezés' ? `A hétvégi alkalom a tervezetthez képest másik napon valósult meg (${esc(localDate(activity.local_date))}).` : '';
  if (!isRun(activity)) {
    const activityName = sportLabel(activity).toLowerCase();
    return { label: 'HELYETTESÍTŐ MOZGÁS', text: `<strong>${esc(plan.planned_type)} helyett:</strong> ${fmt(activity.distance_km, 2)} km-es ${esc(activityName)} (${duration(activity.duration_min)}). Ez értékes általános állóképességi mozgás, de a tervezett futóedzés specifikus terhelését nem váltja ki. ${dateNote} ${plan.existing_outcome ? `A napló szerint: „${esc(plan.existing_outcome)}”.` : ''}` };
  }
  const matchNote = dateNote || 'A terv szerinti alkalom rögzült.';
  const targetMatch = String(plan.planned_workout || '').match(/(\d{2,3})\s*perc/i);
  let timeNote = 'A FIT összesített adatokat ad; a tervezett résztávok teljesülése a körökből ellenőrizhető.';
  if (targetMatch) {
    const target = Number(targetMatch[1]);
    const actual = number(activity.duration_min);
    const warmup = String(plan.plan_note || '').match(/(\d+)\s*[–-]\s*(\d+)\s*perc\s*bemelegít/i);
    const cooldown = String(plan.plan_note || '').match(/(\d+)\s*[–-]\s*(\d+)\s*perc\s*levezet/i);
    if (warmup && cooldown) {
      const lower = target + Number(warmup[1]) + Number(cooldown[1]);
      const upper = target + Number(warmup[2]) + Number(cooldown[2]);
      timeNote = `Időtartam: ${duration(actual)}. A ${target} perc főrészhez a terv ${warmup[1]}–${warmup[2]} perc bemelegítést és ${cooldown[1]}–${cooldown[2]} perc levezetést ír (${lower}–${upper} perc összesen); a rögzített idő ebbe a tartományba ${actual >= lower && actual <= upper ? 'beleesik' : 'nem esik bele'}.`;
    } else {
      const difference = actual - target;
      const delta = Math.round(difference / target * 100);
      const closeToTarget = Math.abs(difference) <= Math.max(3, target * .08);
      const adherence = closeToTarget ? 'időtartamban közel van a tervhez' : difference > 0 ? 'hosszabb a tervezettnél' : 'rövidebb a tervezettnél';
      timeNote = `Időtartam: ${duration(actual)} a tervezett ${target} perchez képest (${delta >= 0 ? '+' : ''}${delta}%); ${adherence}.`;
    }
  }
  const intervalNote = /\d+\s*[×x]\s*\d+\s*perc/i.test(plan.planned_workout || '') && !activity.coach_assessment
    ? ' Az ismétlések egyezését a FIT másodpercenkénti sebesség- és távolság-idősorából lehet vizsgálni.'
    : '';
  const activityMoment = activity.start_local || activity.local_date || '';
  const prior = (app.data.activities || []).filter(a => isRun(a)
    && String(a.activity_id) !== String(activity.activity_id)
    && (a.start_local || a.local_date || '') < activityMoment
    && getPlanById(a.activity_id)?.planned_type === plan.planned_type)
    .sort((a,b) => (a.start_local || a.local_date || '').localeCompare(b.start_local || b.local_date || '')).at(-1);
  const comparison = prior ? ` Előző hasonló edzéshez képest: ${duration(prior.duration_min)} → ${duration(activity.duration_min)}, ${formatPace(prior.pace_min_per_km)} → ${formatPace(activity.pace_min_per_km)}/km, pulzus ${fmt(prior.avg_hr_bpm,0)} → ${fmt(activity.avg_hr_bpm,0)} bpm.` : '';
  const metrics = activity.record_metrics || {};
  const mechanics = metrics.ground_contact_time_ms?.median && metrics.step_length_mm?.median ? ` A FIT-mintojen talajérintés ${fmt(metrics.ground_contact_time_ms.median,0)} ms, lépéshossz ${fmt(metrics.step_length_mm.median,0)} mm; ezeket edzések között hasonló tempó és körülmények mellett érdemes értelmezni.` : '';
  const excelNote = plan.existing_outcome ? `Excel: „${esc(plan.existing_outcome)}”.` : '';
  const coachNote = activity.coach_assessment ? `<br><strong>Edzői megjegyzés:</strong> ${esc(activity.coach_assessment)}` : '';
  return { label: activity.coach_status || 'EDZŐI ÉRTÉKELÉS', text: `<strong>${esc(plan.planned_type)} · ${esc(plan.planned_workout)}.</strong> ${timeNote} ${matchNote}${comparison}${mechanics}${intervalNote} ${excelNote}${coachNote}` };
}

function renderActivityDetail(activity, detail, scope = 'training') {
  const state = viewState(scope);
  if (state.fullscreenListener) document.removeEventListener('fullscreenchange', state.fullscreenListener);
  if (state.map) { state.map.remove(); state.map = null; }
  const plan = getPlanById(activity.activity_id);
  const reference = scope === 'reference' ? (app.data.reference_runs || []).find(run => String(run.activity_id) === String(activity.activity_id)) : null;
  const evaluation = reference ? { label: 'REFERENCIAFUTÁS', text: `Az ${esc(reference.label)} legjobb ${fmt(number(reference.distance_m) / 1000, 0)} km-es részideje ${duration(number(reference.duration_s) / 60)}, átlagtempója ${formatPace(reference.pace_min_per_km)}/km.` } : evaluationFor(plan, activity);
  const routeAvailable = (scope === 'reference' ? app.data.reference_route_ids || [] : app.data.route_ids || []).includes(String(activity.activity_id));
  const summaryMetrics = [
    ['IDŐTARTAM', duration(activity.duration_min), ''],
    ['TÁV', fmt(activity.distance_km, 2), 'km'],
    ['ÁTLAGTEMPÓ', formatPace(activity.pace_min_per_km), '/km'],
    ['ÁTLAGPULZUS', fmt(activity.avg_hr_bpm, 0), 'bpm'],
    ['MAX PULZUS', fmt(activity.max_hr_bpm, 0), 'bpm'],
    ['SZINTEMELKEDÉS', fmt(activity.ascent_m, 0), 'm'],
    ['KALÓRIA', fmt(activity.calories, 0), 'kcal'],
    ['KADENCIA · FIT', fmt(activity.avg_cadence_spm, 0), 'FIT'],
    ['ÁTLAGTELJESÍTMÉNY', fmt(activity.avg_power_w, 0), 'W'],
    ['MAX TELJESÍTMÉNY', fmt(activity.max_power_w, 0), 'W'],
    ['AEROB TRAINING EFFECT', fmt(activity.aerobic_training_effect, 1), ''],
    ['ANAEROB TRAINING EFFECT', fmt(activity.anaerobic_training_effect, 1), ''],
    ['KÖRÖK', fmt(activity.laps, 0), 'db'],
    ['FIT REKORDOK', fmt(activity.records, 0), 'db'],
  ].filter(([, value]) => value !== '—');
  const availableMetrics = Object.entries(METRICS).filter(([key, config]) => detail.records.some(row => number(config.value ? config.value(row) : row[key]) !== null));
  const actions = [
    `<a class="text-button" href="https://connect.garmin.com/app/activity/${encodeURIComponent(activity.activity_id)}" target="_blank" rel="noopener noreferrer">Garmin Connect ↗</a>`,
    routeAvailable ? `<a class="text-button" href="./gpx/${encodeURIComponent(activity.activity_id)}.gpx" download="${esc(activity.activity_id)}.gpx">↓ GPX letöltése</a>` : '',
    `<button class="text-button" id="${viewId(scope, 'export-csv')}" type="button">↓ Rekordok CSV</button>`,
  ].filter(Boolean).join('');
  const planDisplay = plan ? `<span class="detail-date">Terv: ${esc(plan.planned_type)} · ${esc(localDate(plan.planned_date))}</span>` : '';
  const laps = detail.laps || [];
  document.getElementById(viewId(scope, 'activity-detail')).innerHTML = `
    <div class="detail-top"><div><p class="eyebrow">${esc(sportLabel(activity).toUpperCase())} · GARMIN FIT</p><h3>${esc(localDate(activity.local_date))}</h3><span class="detail-date">${esc(activity.start_local?.slice(11, 16) || '')} · ${esc(activity.sub_sport || 'Garmin')} ${planDisplay ? `· ${planDisplay}` : ''}</span></div><div class="detail-actions">${actions}</div></div>
    <div class="evaluation"><span class="evaluation-label">${esc(evaluation.label)}</span><div class="evaluation-text">${evaluation.text}</div></div>
    <div class="metric-grid">${summaryMetrics.map(([label, value, unit]) => `<div class="metric-card"><span>${esc(label)}</span><strong>${esc(value)}<small>${esc(unit)}</small></strong></div>`).join('')}</div>
    <div class="subsection-heading"><div><h4>FIT-rekordok időbeli alakulása</h4><p>${fmt(detail.records.length, 0)} rekord · válassz mutatót a részletes görbéhez</p></div><label class="select-label"><span class="sr-only">Grafikonmutató</span><select id="${viewId(scope, 'metric-select')}">${availableMetrics.map(([key, config]) => `<option value="${esc(key)}">${esc(config.label)} · ${esc(config.unit)}</option>`).join('')}</select></label></div>
    <div id="${viewId(scope, 'metric-chart')}" class="metric-chart"></div>
    ${laps.length ? `<div class="subsection-heading"><div><h4>Körök</h4><p>FIT körüzenetek · ${laps.length} szakasz</p></div></div><div class="lap-table-wrap"><table class="lap-table"><thead><tr><th>KÖR</th><th>TÁV</th><th>IDŐ</th><th>TEMPÓ</th><th>ÁTL. PULZUS</th><th>MAX PULZUS</th></tr></thead><tbody>${laps.map(lap => `<tr><td>${esc(lap.lap_no)}</td><td>${fmt(number(lap.distance_m) / 1000, 2)} km</td><td>${duration(number(lap.duration_s) / 60)}</td><td>${formatPace(number(lap.avg_speed_m_s) > 0 ? 1000 / number(lap.avg_speed_m_s) / 60 : null)}/km</td><td>${fmt(lap.avg_hr_bpm, 0)} bpm</td><td>${fmt(lap.max_hr_bpm, 0)} bpm</td></tr>`).join('')}</tbody></table></div>` : ''}
    <div class="route-panel"><div class="subsection-heading"><div><h4>Útvonal</h4><p class="route-meta">A térkép a FIT GPS-pontjaiból készült GPX útvonalat mutatja.</p></div></div>${routeAvailable ? `<div id="${viewId(scope, 'route-map')}" class="route-map" aria-label="Az edzés útvonala térképen"></div><div class="route-legend"><span><i></i>rajt</span><span><i class="end"></i>cél</span></div>` : '<div class="no-route"><strong>Ehhez az edzéshez nincs GPS-útvonal</strong><span>A FIT-fájl nem tartalmaz használható GPS-pontokat. Ez beltéri vagy futópadon rögzített edzésnél megszokott.</span></div>'}</div>
    <details class="raw-details"><summary>Rekordmezők és minták (${fmt(detail.records.length, 0)} sor) · a teljes adatsor CSV-ben letölthető</summary><div class="record-table-wrap"><table class="record-table"><thead><tr><th>IDŐ</th><th>ELTELT</th><th>TÁV</th><th>SEBESSÉG</th><th>PULZUS</th><th>KADENCIA · FIT</th><th>MAGASSÁG</th><th>TELJESÍTMÉNY</th><th>HŐMÉRSÉKLET</th><th>LÉGZÉS</th><th>OSZCILLÁCIÓ</th><th>TALAJÉRINTÉS</th><th>VERTIKÁLIS ARÁNY</th><th>LÉPÉSHOSSZ</th><th>GPS</th></tr></thead><tbody>${detail.records.slice(0, 80).map(record => `<tr><td>${esc(record.timestamp || '—')}</td><td>${fmt(record.elapsed_s, 0)} s</td><td>${fmt(number(record.distance_m) / 1000, 2)} km</td><td>${record.speed_m_s ? `${fmt(number(record.speed_m_s) * 3.6, 1)} km/h` : '—'}</td><td>${fmt(record.heart_rate_bpm, 0)}</td><td>${fmt(record.cadence_spm, 0)}</td><td>${fmt(record.altitude_m, 1)}</td><td>${fmt(record.power_w, 0)}</td><td>${fmt(record.temperature_c, 1)}</td><td>${fmt(record.respiration_rate_bpm, 0)}</td><td>${fmt(record.vertical_oscillation_mm, 1)}</td><td>${fmt(record.ground_contact_time_ms, 1)}</td><td>${fmt(record.vertical_ratio_pct, 1)}</td><td>${fmt(record.step_length_mm, 0)}</td><td>${record.latitude && record.longitude ? `${fmt(record.latitude, 5)}, ${fmt(record.longitude, 5)}` : '—'}</td></tr>`).join('')}</tbody></table></div>${detail.records.length > 80 ? '<p class="table-note">A táblázat az első 80 rekordot mutatja; a „Rekordok CSV” gomb a teljes adatsort menti.</p>' : ''}</details>
    ${activity.fit_errors ? `<p class="fit-warning">FIT dekódolási jelzés: ${esc(activity.fit_errors)}</p>` : ''}`;

  const metricSelect = document.getElementById(viewId(scope, 'metric-select'));
  if (metricSelect) {
    metricSelect.addEventListener('change', () => drawMetricChart(detail.records, metricSelect.value, scope));
    drawMetricChart(detail.records, metricSelect.value, scope);
  } else {
    document.getElementById(viewId(scope, 'metric-chart')).innerHTML = '<div class="no-metrics">Ehhez az aktivitáshoz nincs idősoros rekord.</div>';
  }
  document.getElementById(viewId(scope, 'export-csv'))?.addEventListener('click', () => downloadRecordsCsv(activity, detail.records));
  if (routeAvailable) renderMap(activity.activity_id, scope);
}

function drawMetricChart(records, key, scope = 'training') {
  const container = document.getElementById(viewId(scope, 'metric-chart'));
  const config = METRICS[key];
  const pts = records.map((row, index) => {
    const raw = config.value ? config.value(row) : number(row[key]);
    const distance = number(row.distance_m);
    const x = distance !== null ? distance / 1000 : number(row.elapsed_s);
    return raw !== null && Number.isFinite(raw) && x !== null ? { x, y: raw, i: index } : null;
  }).filter(Boolean);
  if (pts.length < 2) { container.innerHTML = '<div class="no-metrics">Ehhez a mutatóhoz nincs elegendő FIT-minta.</div>'; return; }
  const width = 760, height = 220, left = 52, right = 15, top = 15, bottom = 27;
  const values = pts.map(p => p.y);
  let min = Math.min(...values), max = Math.max(...values);
  if (min === max) { min -= 1; max += 1; }
  const pad = (max - min) * .06;
  min -= pad; max += pad;
  const firstX = pts[0].x, lastX = pts.at(-1).x;
  const xWidth = Math.max(1e-9, lastX - firstX);
  const plotH = height - top - bottom, plotW = width - left - right;
  const xy = p => {
    const px = left + (p.x - firstX) / xWidth * plotW;
    const ratio = config.invert ? (max - p.y) / (max - min) : (p.y - min) / (max - min);
    return [px, top + plotH - ratio * plotH];
  };
  const path = pts.map((p, index) => { const [x, y] = xy(p); return `${index ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`; }).join(' ');
  const grid = [];
  for (let i = 0; i <= 4; i++) {
    const raw = min + (max - min) * i / 4;
    const plotted = config.invert ? max - raw : raw;
    const yy = top + plotH - ((plotted - min) / (max - min)) * plotH;
    grid.push(`<line x1="${left}" x2="${width - right}" y1="${yy}" y2="${yy}" class="chart-gridline"/><text x="${left - 8}" y="${yy + 3}" text-anchor="end" class="chart-axis-label">${esc(fmt(raw, key === 'pace' || key === 'vertical_ratio_pct' || key === 'temperature_c' ? 1 : 0))}</text>`);
  }
  const xlabel = pts.some(p => Number(records[p.i]?.distance_m) > 0) ? 'táv (km)' : 'eltelt idő (s)';
  const points = pts.filter((_, i) => i % Math.max(1, Math.floor(pts.length / 30)) === 0).map(p => { const [x, y] = xy(p); return `<circle cx="${x}" cy="${y}" r="2.4" class="chart-point"><title>${esc(config.format(p.y))} · ${fmt(p.x, 2)} ${xlabel}</title></circle>`; }).join('');
  container.innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(config.label)} idősor"><defs><linearGradient id="chartFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="#c8ed76" stop-opacity=".19"/><stop offset="100%" stop-color="#c8ed76" stop-opacity="0"/></linearGradient></defs>${grid.join('')}<path d="${path} L${(width - right).toFixed(1)},${(height - bottom).toFixed(1)} L${left},${(height - bottom).toFixed(1)} Z" class="chart-area"/><path d="${path}" class="chart-line"/>${points}<text x="${width - right}" y="${height - 5}" text-anchor="end" class="chart-axis-label">${esc(xlabel)}</text><text x="${width - right}" y="${top + 8}" text-anchor="end" class="chart-axis-label">${esc(config.unit)}</text></svg>`;
}

function renderMap(activityId, scope = 'training') {
  const state = viewState(scope);
  const element = document.getElementById(viewId(scope, 'route-map'));
  if (!element || !window.L) return;
  if (state.fullscreenListener) document.removeEventListener('fullscreenchange', state.fullscreenListener);
  if (state.map) { state.map.remove(); state.map = null; }
  const map = L.map(element, { zoomControl: true, scrollWheelZoom: true });
  const bases = Object.fromEntries(Object.entries(BASE_LAYERS).map(([name, factory]) => [name, factory()]));
  const overlays = Object.fromEntries(Object.entries(OVERLAY_LAYERS).map(([name, factory]) => [name, factory()]));
  bases['Freemap Outdoor'].addTo(map);
  L.control.layers(bases, overlays, { collapsed: true, position: 'topright' }).addTo(map);
  const fullscreenControl = L.control({ position: 'bottomleft' });
  fullscreenControl.onAdd = () => {
    const container = L.DomUtil.create('div', 'leaflet-bar route-fullscreen-control');
    const button = L.DomUtil.create('button', '', container);
    button.type = 'button';
    button.setAttribute('aria-label', 'Térkép teljes képernyőre');
    button.title = 'Teljes képernyő';
    button.innerHTML = '⛶';
    L.DomEvent.disableClickPropagation(container);
    L.DomEvent.on(button, 'click', async event => {
      L.DomEvent.stop(event);
      try {
        if (document.fullscreenElement === element) await document.exitFullscreen();
        else await element.requestFullscreen();
      } catch (error) {
        button.title = 'A teljes képernyő nem érhető el ebben a böngészőben';
        button.setAttribute('aria-label', button.title);
      }
    });
    return container;
  };
  fullscreenControl.addTo(map);
  state.fullscreenListener = () => {
    const button = element.querySelector('.route-fullscreen-control button');
    const active = document.fullscreenElement === element;
    if (button) {
      button.innerHTML = active ? '×' : '⛶';
      button.title = active ? 'Kilépés a teljes képernyőből' : 'Teljes képernyő';
      button.setAttribute('aria-label', button.title);
    }
    window.setTimeout(() => map.invalidateSize(), 120);
  };
  document.addEventListener('fullscreenchange', state.fullscreenListener);
  state.map = map;
  fetch(`./gpx/${encodeURIComponent(activityId)}.gpx`, { cache: 'no-store' }).then(response => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.text();
  }).then(xmlText => {
    if (state.selectedId !== String(activityId)) return;
    const xml = new DOMParser().parseFromString(xmlText, 'application/xml');
    if (xml.querySelector('parsererror')) throw new Error('Hibás GPX XML');
    const points = Array.from(xml.getElementsByTagNameNS('*', 'trkpt')).map(node => [Number(node.getAttribute('lat')), Number(node.getAttribute('lon'))]).filter(([lat, lon]) => Number.isFinite(lat) && Number.isFinite(lon));
    if (!points.length) throw new Error('Nincs megjeleníthető GPS-pont');
    state.routeLayer = L.polyline(points, { color: '#e34235', weight: 5, opacity: .96, lineCap: 'round', lineJoin: 'round' }).addTo(map);
    L.circleMarker(points[0], { radius: 6, color: '#fff', weight: 2, fillColor: '#38a273', fillOpacity: 1 }).bindTooltip('Rajt').addTo(map);
    L.circleMarker(points.at(-1), { radius: 6, color: '#fff', weight: 2, fillColor: '#d06d60', fillOpacity: 1 }).bindTooltip('Cél').addTo(map);
    map.fitBounds(state.routeLayer.getBounds(), { padding: [22, 22] });
    window.setTimeout(() => map.invalidateSize(), 120);
  }).catch(error => {
    element.innerHTML = `<div class="no-route">Útvonalbetöltési hiba: ${esc(error.message)}</div>`;
  });
}

function downloadRecordsCsv(activity, records) {
  if (!records.length) return;
  const headers = Object.keys(records[0]);
  const lines = [headers.join(','), ...records.map(row => headers.map(key => {
    const value = row[key] ?? '';
    return `"${String(value).replaceAll('"', '""')}"`;
  }).join(','))];
  const blob = new Blob(['\ufeff', lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `garmin_${activity.activity_id}_rekordok.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function assessmentPlanRow(plan, activity) {
  if (!activity) {
    const note = plan.existing_outcome ? `Excel-megjegyzés: ${esc(plan.existing_outcome)}.` : 'Nincs hozzá párosított Garmin-aktivitás.';
    const future = plan.planned_date >= (app.data.meta.generated_at || '').slice(0, 10);
    if (/kimaradt/i.test(plan.existing_outcome || '')) {
      return { pill: 'KIMARADT', text: `${note} Ezt az alkalmat nem kell bepótolni; a következő soron következő tervalkalommal folytasd.` };
    }
    return { pill: future ? 'TERVEZETT' : 'NINCS PÁR', text: future ? `Még nincs Garmin-adat ehhez a dátumhoz. ${note}` : `${note} Ez önmagában nem bizonyít kihagyást; lehet másik napra mentett vagy külső körülmény miatt elmaradt alkalom.` };
  }
  const evaluation = evaluationFor(plan, activity);
  return { pill: activity.coach_status || (isRun(activity) ? 'FUTÁS PÁROSÍTVA' : 'HELYETTESÍTŐ MOZGÁS'), text: evaluation.text };
}

function renderPlan() {
  const filter = document.getElementById('plan-filter').value;
  const activitiesById = new Map((app.data.activities || []).map(a => [String(a.activity_id), a]));
  const plans = app.data.plans || [];
  const filtered = plans.filter(plan => {
    const activity = activitiesById.get(String(plan.matched_activity_id));
    return filter === 'all' || (filter === 'matched' ? !!activity : !activity);
  });
  document.getElementById('plan-rows').innerHTML = filtered.map(plan => {
    const activity = activitiesById.get(String(plan.matched_activity_id));
    const assessment = assessmentPlanRow(plan, activity);
    const actual = activity ? `<strong>${esc(sportLabel(activity))} · ${km(activity.distance_km)}</strong><span>${esc(localDate(activity.local_date))} · ${duration(activity.duration_min)} · ${formatPace(activity.pace_min_per_km)}/km</span><button class="text-button activity-link" data-activity-id="${esc(activity.activity_id)}" type="button">Megnyitás</button>` : '<span>—</span>';
    const fullWorkout = `${plan.planned_workout || ''}${plan.plan_note ? `\n\nMegjegyzés: ${plan.plan_note}` : ''}${plan.existing_completion ? `\n\nExcel teljesítve mező: ${plan.existing_completion}` : ''}`;
    const outcome = plan.existing_outcome ? ` · Excel: ${plan.existing_outcome}` : '';
    const neutralPill = activity && (!isRun(activity) || String(assessment.pill).includes('RÉSZBEN')) ? 'neutral' : '';
    return `<tr><td class="plan-date">${esc(localDate(plan.planned_date))}<small>${esc(plan.week)}. tervhét · ${esc(plan.planned_day || '')}</small></td><td class="plan-workout"><strong>${esc(plan.planned_type || 'Edzés')}</strong><span>${esc(plan.planned_workout || '')}</span><details><summary>Teljes terv és megjegyzések</summary><p>${esc(fullWorkout).replaceAll('\n', '<br>')}</p></details></td><td class="plan-actual">${actual}</td><td class="plan-evaluation"><span class="status-pill ${neutralPill}">${esc(assessment.pill)}</span><p>${assessment.text}${esc(outcome)}</p></td></tr>`;
  }).join('');
  document.querySelectorAll('.activity-link').forEach(button => button.addEventListener('click', () => {
    document.getElementById('activity-filter').value = 'all';
    renderActivityList(true);
    selectActivity(button.dataset.activityId);
    document.getElementById('activities').scrollIntoView({ behavior: 'smooth' });
  }));
}

loadDashboard();
