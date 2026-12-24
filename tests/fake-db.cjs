const NOW = '2026-12-24T07:00:00.000Z';

/** ฐานจำลอง: ตารางเป็น array + คีย์ UNIQUE เหมือนของจริง */
function fakeDb(tables) {
  const unique = { plan_payments: ['trans_ref'], plan_charges: ['id', 'charge_id'] };
  const fail = {};
  const from = (name) => {
    const rows = (tables[name] ||= []);
    const filters = [];
    let op = 'select', payload, single = false, max = Infinity;
    const q = {
      select: () => q, order: () => q,
      insert: (v) => { op = 'insert'; payload = v; return q; },
      update: (v) => { op = 'update'; payload = v; return q; },
      upsert: (v) => { op = 'upsert'; payload = v; return q; },
      eq: (k, v) => { filters.push((r) => r[k] === v); return q; },
      neq: (k, v) => { filters.push((r) => r[k] !== v); return q; },
      in: (k, v) => { filters.push((r) => v.includes(r[k])); return q; },
      gte: (k, v) => { filters.push((r) => String(r[k]) >= String(v)); return q; },
      limit: (n) => { max = n; return q; },
      maybeSingle: () => { single = true; return q; },
      then: (ok, bad) => Promise.resolve(run()).then(ok, bad),
    };
    const run = () => {
      const f = fail[`${name}.${op}`];
      if (f && f.times-- > 0) return { data: null, error: { message: f.message || 'db down' } };
      const hit = rows.filter((r) => filters.every((fn) => fn(r))).slice(0, max);
      if (op === 'insert') {
        for (const k of unique[name] || []) if (payload[k] && rows.some((r) => r[k] === payload[k])) return { data: null, error: { message: `duplicate key value violates unique constraint (${k})` } };
        rows.push({ created_at: NOW, ...payload });
        return { data: null, error: null };
      }
      if (op === 'update') { hit.forEach((r) => Object.assign(r, payload)); return { data: null, error: null }; }
      if (op === 'upsert') {
        const old = rows.find((r) => r.db_key === payload.db_key && r.property_id === payload.property_id);
        if (old) Object.assign(old, payload); else rows.push({ ...payload });
        return { data: null, error: null };
      }
      return { data: single ? (hit[0] ? { ...hit[0] } : null) : hit.map((r) => ({ ...r })), error: null };
    };
    return q;
  };
  return { from, fail };
}

module.exports = { fakeDb };
