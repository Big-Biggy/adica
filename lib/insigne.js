'use strict';
// ADICĂ! v1 – insigne haioase pentru toată familia (se acordă o singură dată per joc).
module.exports = [
  { id: 'actor', emoji: '🎭', nume: 'Actor de Oscar', desc: '3 runde reușite la MIMEAZĂ', check: s => s.perf['MIMEAZĂ'] >= 3 },
  { id: 'picasso', emoji: '🎨', nume: 'Mic Picasso', desc: '3 runde reușite la DESENEAZĂ', check: s => s.perf['DESENEAZĂ'] >= 3 },
  { id: 'orator', emoji: '💬', nume: 'Enciclopedie vie', desc: '3 runde reușite la EXPLICĂ', check: s => s.perf['EXPLICĂ'] >= 3 },
  { id: 'star', emoji: '🎤', nume: 'Vocea familiei', desc: '3 runde reușite la FREDONEAZĂ', check: s => s.perf['FREDONEAZĂ'] >= 3 },
  { id: 'fulger', emoji: '⚡', nume: 'Gând rapid', desc: 'Ai ghicit 3 cartonașe', check: s => s.ghiciri >= 3 },
  { id: 'campion', emoji: '🏆', nume: 'Steaua arenei', desc: 'Ai adunat 6 puncte într-un joc', check: s => s.puncte >= 6 },
  { id: 'toti', emoji: '🌟', nume: 'Rapid la TOȚI JOACĂ', desc: 'Ai răspuns primul de 2 ori la TOȚI JOACĂ', check: s => s.totiPrimul >= 2 },
  { id: 'echipa', emoji: '🤝', nume: 'Spirit de echipă', desc: 'Coechipierii au ghicit de 3 ori la tine', check: s => s.ghicitDeCoechipieri >= 3 }
];
