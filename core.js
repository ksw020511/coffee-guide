// 화면과 상관없는 계산·검사 규칙
(function (root) {
  'use strict';

  const MODES = {
    hot: { label: 'HOT', ratio: 15, bloom: 3, times: [0, 30, 60, 90] },
    ice: { label: 'ICE', ratio: 10, bloom: 2, times: [0, 40, 70, 100] },
  };

  // 레시피 종류. Universal은 HOT 기준으로 적고 ICE로도 내리는 레시피이며, 계산기에는 없다.
  const TYPES = { hot: 'HOT', ice: 'ICE', universal: 'Universal' };

  // 0.1g 단위 정수로 바꿔 계산해 소수 오차를 막는다.
  function calculate(type, dose) {
    const mode = MODES[type];
    const tenths = Math.round(dose * 10);
    const total = Math.floor((tenths * mode.ratio) / 10);
    const bloom = Math.floor((tenths * mode.bloom) / 10);
    const each = Math.floor((total - bloom) / 3);
    const amounts = [bloom, each, each, total - bloom - each * 2];
    return { total, pours: amounts.map((amount, i) => ({ time: mode.times[i], amount })) };
  }

  // 두 잔으로 나눌 때 한 잔의 커피 양.
  // 서버째 잰 무게가 있으면 서버를 빼고, 없으면 원두가 무게의 약 2배만큼 물을 머금는다고 보고 어림한다.
  function cupAmount({ dose, water, server, measured }) {
    const coffee = measured === null || measured === undefined ? water - dose * 2 : measured - server;
    return coffee > 0 ? Math.round(coffee / 2) : null;
  }

  function parseNumber(text) {
    const s = String(text).trim().replace(',', '.');
    return /^\d+(\.\d*)?$/.test(s) ? Number(s) : null;
  }

  function parseDose(text) {
    const s = String(text).trim().replace(',', '.');
    if (!s) return { error: '원두량을 넣어 주세요.' };
    if (!/^\d+(\.\d*)?$/.test(s)) return { error: '원두량은 숫자로 넣어 주세요.' };
    if (/\.\d{2,}$/.test(s)) return { error: '원두량은 소수 첫째 자리까지 넣을 수 있어요.' };
    const value = Number(s);
    if (value < 1 || value > 100) return { error: '원두량은 1~100g 사이로 넣어 주세요.' };
    return { value };
  }

  // "1:30", "130" → 90초, "45" → 45초. 아이폰 숫자 키보드에는 콜론이 없다.
  function parseTime(text) {
    const s = String(text).trim();
    let m = s.match(/^(\d{1,3}):(\d{1,2})$/);
    if (!m) {
      if (!/^\d{1,5}$/.test(s)) return null;
      m = [s, s.slice(0, -2) || '0', s.slice(-2)];
    }
    return Number(m[1]) * 60 + Number(m[2]);
  }

  function formatTime(seconds) {
    return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  }

  function newId() {
    return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
  const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

  // 드립 기록 한 건: 적은 때(time)와 내용
  function cleanLog(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const text = str(raw.text, 1000);
    const time = num(raw.time);
    return text && time !== null ? { id: str(raw.id, 80) || newId(), time, text } : null;
  }

  function cleanRecipe(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const name = str(raw.name, 80);
    if (!name) return null;
    const pours = (Array.isArray(raw.pours) ? raw.pours : [])
      .slice(0, 50)
      .map((p) => {
        const time = num(p && p.time);
        return { time: time === null ? null : Math.round(time), amount: num(p && p.amount) };
      })
      .filter((p) => p.time !== null || p.amount !== null);
    return {
      id: str(raw.id, 80) || newId(),
      name,
      type: Object.hasOwn(TYPES, raw.type) ? raw.type : 'hot',
      dose: num(raw.dose),
      water: num(raw.water),
      dilution: num(raw.dilution),
      temp: num(raw.temp),
      grind: str(raw.grind, 100),
      note: str(raw.note, 2000),
      hasBloom: raw.hasBloom === true,
      pours,
      coffee: num(raw.coffee) || null, // 지난번에 잰 커피 양 (서버 무게를 뺀 값)
      logs: (Array.isArray(raw.logs) ? raw.logs : []).map(cleanLog).filter(Boolean),
    };
  }

  // 사이트 주소만 받는다. https://가 없으면 붙이고, 쓸 수 없는 주소는 null.
  function normalizeUrl(text) {
    let s = String(text).trim();
    if (!s || /\s/.test(s)) return null;
    if (!/^https?:\/\//i.test(s)) {
      if (/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(s)) return null;
      s = 'https://' + s;
    }
    try {
      const url = new URL(s);
      return /[^.]\.[^.]/.test(url.hostname) ? url.href : null;
    } catch { return null; }
  }

  function cleanLink(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const name = str(raw.name, 40);
    const url = typeof raw.url === 'string' ? normalizeUrl(raw.url) : null;
    return name && url ? { id: str(raw.id, 80) || newId(), name, url } : null;
  }

  function readBackup(text) {
    let data;
    try { data = JSON.parse(text); } catch { return null; }
    if (!data || data.app !== 'my-coffee-guide' || !Array.isArray(data.recipes)) return null;
    return {
      recipes: data.recipes.map(cleanRecipe).filter(Boolean),
      links: (Array.isArray(data.links) ? data.links : []).map(cleanLink).filter(Boolean),
    };
  }

  function makeBackup(recipes, links) {
    return JSON.stringify({ app: 'my-coffee-guide', version: 1, recipes, links }, null, 2);
  }

  // 지금 있는 것은 두고, 같은 것만 백업 내용으로 바꾼다.
  function mergeById(current, incoming) {
    const map = new Map(current.map((r) => [r.id, r]));
    incoming.forEach((r) => map.set(r.id, r));
    return [...map.values()];
  }

  // 지난번에 잰 커피 양은 원두량과 물의 양이 그대로일 때만 이어서 쓴다.
  function keepCoffee(old, next) {
    return old && old.dose === next.dose && old.water === next.water ? old.coffee : null;
  }

  // 레시피 내용은 백업을 따르되, 지금까지 쌓은 드립 기록과 잰 값은 잃지 않는다.
  function mergeRecipes(current, incoming) {
    const now = new Map(current.map((r) => [r.id, r]));
    return mergeById(current, incoming.map((r) => (now.has(r.id) ? { ...r, coffee: keepCoffee(now.get(r.id), r) || r.coffee, logs: mergeById(r.logs, now.get(r.id).logs) } : r)));
  }

  const api = { MODES, TYPES, calculate, cupAmount, parseNumber, parseDose, parseTime, formatTime, newId, cleanRecipe, normalizeUrl, cleanLink, readBackup, makeBackup, mergeById, keepCoffee, mergeRecipes };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Core = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
