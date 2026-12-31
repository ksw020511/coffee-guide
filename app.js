(function () {
  'use strict';
  const { MODES, TYPES, calculate, cupAmount, parseNumber, parseDose, parseTime, formatTime, newId, cleanRecipe, normalizeUrl, cleanLink, readBackup, makeBackup, mergeById, keepCoffee, mergeRecipes } = window.Core;
  const RECIPES = { key: 'my-coffee-guide.recipes', clean: cleanRecipe };
  const LINKS = { key: 'my-coffee-guide.links', clean: cleanLink };
  const app = document.getElementById('app');
  const DEFAULT_DOSE = '16'; // 계산기 원두량을 비워 두면 쓰는 값

  // ── 화면 조각 만들기 (글자는 항상 텍스트로만 넣는다) ──
  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    Object.entries(props || {}).forEach(([key, value]) => {
      if (value === null || value === undefined || value === false) return;
      if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
      else if (key === 'value') el.value = value;
      else if (key === 'disabled') el.disabled = value;
      else el.setAttribute(key, value === true ? '' : value);
    });
    el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
    return el;
  }

  // ── 저장 ──
  function load(store = RECIPES) {
    let raw = null;
    try {
      raw = localStorage.getItem(store.key);
      return raw ? JSON.parse(raw).map(store.clean).filter(Boolean) : [];
    } catch {
      // 읽을 수 없는 데이터는 덮어쓰기 전에 따로 남겨 둔다.
      try { if (raw) localStorage.setItem(store.key + '.broken', raw); } catch { /* 저장 공간을 쓸 수 없음 */ }
      return [];
    }
  }
  function save(list, store = RECIPES) {
    try {
      localStorage.setItem(store.key, JSON.stringify(list));
      return true;
    } catch {
      toast('저장하지 못했어요. 폰 저장 공간이나 Safari 설정을 확인해 주세요.');
      return false;
    }
  }
  function put(recipe) {
    const list = load();
    const i = list.findIndex((r) => r.id === recipe.id);
    if (i >= 0) list[i] = recipe;
    else list.unshift(recipe);
    return save(list);
  }

  // ── 알림과 확인 창 ──
  let toastTimer;
  function toast(text, link) {
    const box = document.getElementById('toast');
    box.replaceChildren(h('span', null, text), ...(link ? [h('a', { href: link.href, onclick: () => box.replaceChildren() }, link.text)] : []));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => box.replaceChildren(), link ? 6000 : 4000);
  }
  function ask(text, yes) {
    const dialog = document.getElementById('confirm');
    document.getElementById('confirm-text').textContent = text;
    const yesButton = document.getElementById('confirm-yes');
    yesButton.textContent = yes;
    return new Promise((resolve) => {
      let answer = false;
      yesButton.onclick = () => { answer = true; dialog.close(); };
      document.getElementById('confirm-no').onclick = () => dialog.close();
      dialog.onclose = () => resolve(answer);
      dialog.showModal();
    });
  }

  // ── 공통 조각 ──
  const bar = (href, text, action) => h('nav', { class: 'bar' }, h('a', { href }, '‹ ' + text), action);
  const trim = (n) => String(Number(n.toFixed(1)));
  const summary = (r) => [r.dose !== null && `원두 ${r.dose}g`, r.water !== null && `물 ${r.water}g`].filter(Boolean).join(', ');

  function field(id, label, input) {
    input.id = id;
    return h('div', { class: 'field' }, h('label', { for: id }, label), input);
  }

  function pourList(pours, hasBloom) {
    const known = pours.every((p) => p.amount !== null);
    const total = pours.reduce((sum, p) => sum + (p.amount || 0), 0);
    let sum = 0;
    return [
      h('div', { class: 'pours-head' }, h('span', null, '시간'), h('span', null, '붓는 양'), known && h('span', null, '저울 눈금')),
      h('ol', { class: 'pours' }, pours.map((p, i) => {
        sum += p.amount || 0;
        const step = hasBloom ? (i === 0 ? '뜸' : `${i}차`) : '';
        const fill = h('div', { class: 'fill' });
        fill.style.width = (total ? (sum / total) * 100 : 0) + '%';
        return h('li', null,
          h('span', { class: 'time number' }, p.time === null ? '–' : formatTime(p.time)),
          h('span', { class: 'step' }, step),
          h('span', { class: 'amount number' }, p.amount === null ? '–' : p.amount + 'g'),
          h('span', { class: 'scale number' }, known ? trim(sum) + 'g' : ''),
          known && h('div', { class: 'track', 'aria-hidden': 'true' }, fill));
      })),
    ];
  }

  // ── 화면 모드 ──
  function themePicker() {
    const options = [['system', '시스템'], ['light', '라이트'], ['dark', '다크']].map(([value, label]) => h('button', {
      type: 'button', 'aria-pressed': String(Theme.get() === value),
      onclick: (event) => {
        Theme.set(value);
        options.forEach((b) => b.setAttribute('aria-pressed', String(b === event.currentTarget)));
      },
    }, h('span', { class: 'swatch ' + value, 'aria-hidden': 'true' }), label));
    const menu = h('div', { class: 'theme-menu', id: 'theme-menu', role: 'group', 'aria-label': '화면 모드', 'data-open': 'false' }, options);
    const button = h('button', { type: 'button', class: 'theme-button', 'aria-label': '화면 모드', 'aria-controls': 'theme-menu', 'aria-expanded': 'false', onclick: () => toggle(menu.dataset.open === 'false') });
    const view = h('div', { class: 'theme' }, button, menu);
    const outside = (event) => { if (!view.contains(event.target)) toggle(false); };
    const escape = (event) => { if (event.key === 'Escape') { toggle(false); button.focus(); } };

    function toggle(open) {
      menu.dataset.open = String(open);
      button.setAttribute('aria-expanded', String(open));
      const change = open ? 'addEventListener' : 'removeEventListener';
      document[change]('pointerdown', outside);
      document[change]('keydown', escape);
    }
    return view;
  }

  // ── 잔 나누기: 누르면 펼쳐진다 ──
  const SERVER_KEY = 'my-coffee-guide.server';
  function serverWeight() {
    try { return parseNumber(localStorage.getItem(SERVER_KEY)) || 249; } catch { return 249; }
  }

  // remember가 있으면(내 레시피) 잰 커피 양을 기억해 다음에 회색 숫자로 보여 준다.
  function cupPanel(remember) {
    let recipe = null;
    let last = null;
    const input = (id, value) => h('input', { id, class: 'number', type: 'text', inputmode: 'decimal', maxlength: '6', autocomplete: 'off', value, oninput: show });
    const row = (id, label, el) => h('div', { class: 'inline-field' }, h('label', { for: id }, label), h('span', null, el, ' g'));
    const server = input('server', String(serverWeight()));
    const measured = input('measured', '');
    const line = (label) => {
      const value = h('strong', { class: 'number' });
      return { value, el: h('div', null, h('span', null, label), value) };
    };
    const cup = line('커피 분배');
    const added = line('가수');
    const done = line('한 잔 양');
    const diluted = h('div', { class: 'diluted' }, added.el, done.el);
    const view = h('details', { class: 'cups' },
      h('summary', null, '잔 나누기'),
      h('p', { class: 'muted' }, '저울 0 맞추고 서버 다시 재기'),
      row('server', '서버 무게', server),
      row('measured', '서버 + 커피', measured),
      h('div', { class: 'cup', 'aria-live': 'polite' }, cup.el, diluted));
    server.addEventListener('change', () => {
      const value = parseNumber(server.value);
      if (!value) { server.value = String(serverWeight()); show(); return; }
      try { localStorage.setItem(SERVER_KEY, String(value)); } catch { /* 이번에만 적용된다 */ }
    });

    function show() {
      if (!recipe) return;
      const typed = measured.value.trim() !== '';
      const weights = { server: parseNumber(server.value), measured: typed ? parseNumber(measured.value) : null };
      const valid = !typed || (weights.server !== null && weights.measured !== null);
      measured.placeholder = last && weights.server ? trim(last + weights.server) : '';
      if (!typed && last) Object.assign(weights, { server: 0, measured: last });
      const amount = valid ? cupAmount({ ...recipe, ...weights }) : null;
      if (remember && (!typed || amount !== null)) remember(typed ? Number(trim(weights.measured - weights.server)) : last);
      const about = typed ? '' : '약 ';
      cup.value.textContent = amount === null ? '–' : `${about}${amount}g`;
      // 가수도 두 잔에 반씩 넣는다.
      const water = amount !== null && recipe.dilution ? Math.round(recipe.dilution / 2) : 0;
      diluted.hidden = !water;
      added.value.textContent = `+${water}g`;
      done.value.textContent = `${about}${amount + water}g`;
    }
    view.update = (next) => {
      recipe = next && next.dose && next.water ? next : null;
      last = (recipe && recipe.coffee) || null;
      view.hidden = !recipe;
      show();
      return view;
    };
    return view;
  }

  // ── 홈 ──
  function home() {
    const count = load().length;
    return h('div', { class: 'home' },
      themePicker(),
      h('h1', null, '나의 커피 가이드'),
      h('nav', { class: 'shortcuts', 'aria-label': '바로가기' },
        h('a', { class: 'shortcut main', href: '#/recipes' }, '내 레시피', h('span', { class: 'side number' }, count ? `${count}개` : '')),
        h('a', { class: 'shortcut', href: '#/calc/ice', 'data-mode': 'ice' }, 'ICE 계산기', h('span', { class: 'side number' }, '1:10')),
        h('a', { class: 'shortcut', href: '#/calc/hot', 'data-mode': 'hot' }, 'HOT 계산기', h('span', { class: 'side number' }, '1:15'))),
      linkSection());
  }

  // ── 사이트 바로가기 ──
  // 항상 맨 위에 보이는 바로가기. 수정 화면에는 나오지 않는다.
  const FIXED_LINKS = [{ name: '분쇄도 가이드', url: 'https://community.unspecialty.com/compass/grinder' }];
  function linkSection() {
    const links = load(LINKS);
    return h('section', { class: 'links' },
      h('div', { class: 'bar' }, h('h2', null, '바로가기'), links.length > 0 && h('a', { href: '#/links' }, '수정')),
      [...FIXED_LINKS, ...links].map((l) => h('a', { class: 'link', href: l.url, target: '_blank', rel: 'noopener noreferrer' },
        h('span', null, l.name), h('span', { class: 'muted', 'aria-hidden': 'true' }, '↗'))),
      h('a', { class: 'button quiet', href: '#/link' }, '+ 바로가기 추가'));
  }

  function linkList() {
    const links = load(LINKS);
    return h('div', null,
      bar('#/', '홈'),
      h('h1', null, '바로가기 수정'),
      links.length
        ? h('ul', { class: 'list' }, links.map((l) => h('li', null,
          h('a', { href: '#/link/' + l.id }, h('span', { class: 'name' }, l.name), h('span', { class: 'muted url' }, l.url)))))
        : h('p', { class: 'empty muted' }, '등록한 바로가기가 없어요.'));
  }

  function linkEditor(id) {
    const old = id ? load(LINKS).find((l) => l.id === id) : null;
    if (id && !old) return linkList();
    const back = old ? '#/links' : '#/';
    const name = h('input', { type: 'text', maxlength: '40', autocomplete: 'off', value: old ? old.name : '' });
    const url = h('input', { type: 'text', inputmode: 'url', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', autocomplete: 'off', value: old ? old.url : '' });
    const error = h('p', { class: 'error', role: 'alert' });

    function submit(event) {
      event.preventDefault();
      const address = normalizeUrl(url.value);
      if (!name.value.trim()) { error.textContent = '이름을 적어 주세요.'; name.focus(); return; }
      if (!address) { error.textContent = '사이트 주소를 다시 확인해 주세요.'; url.focus(); return; }
      const link = cleanLink({ id: old ? old.id : newId(), name: name.value, url: address });
      if (!save(mergeById(load(LINKS), [link]), LINKS)) return;
      location.replace(back);
      toast(old ? '수정한 내용을 저장했어요.' : '바로가기를 추가했어요.');
    }
    async function remove() {
      if (!(await ask(`"${old.name}" 바로가기를 지울까요? 되돌릴 수 없어요.`, '지우기'))) return;
      const rest = load(LINKS).filter((l) => l.id !== id);
      if (!save(rest, LINKS)) return;
      location.replace(rest.length ? '#/links' : '#/');
      toast('바로가기를 지웠어요.');
    }

    return h('div', null,
      bar(back, '취소'),
      h('h1', null, old ? '바로가기 수정' : '바로가기 추가'),
      h('form', { class: 'fields', onsubmit: submit, novalidate: true },
        field('link-name', '이름', name),
        field('link-url', '주소 (URL)', url),
        error,
        h('button', { type: 'submit', class: 'button' }, '저장')),
      old && h('div', { class: 'actions' }, h('button', { type: 'button', class: 'text-button danger', onclick: remove }, '바로가기 지우기')));
  }

  // ── 계산기 ──
  function calculator(type) {
    const mode = MODES[type];
    let nameEdited = false;
    let result = null;

    const dose = h('input', {
      id: 'dose', class: 'number', type: 'text', inputmode: 'decimal', autocomplete: 'off', maxlength: '5',
      placeholder: DEFAULT_DOSE, oninput: update,
      onfocus: () => dose.select(),
    });
    const total = h('div', { class: 'big number' });
    const output = h('div');
    const name = h('input', { type: 'text', maxlength: '80', autocomplete: 'off', oninput: () => { nameEdited = name.value.trim() !== ''; } });
    const temp = h('input', { type: 'text', inputmode: 'decimal', maxlength: '5', autocomplete: 'off' });
    const grind = h('input', { type: 'text', maxlength: '100', autocomplete: 'off' });
    const dilution = h('input', { id: 'dilution', class: 'number', type: 'text', inputmode: 'decimal', maxlength: '5', autocomplete: 'off', oninput: update });
    const panel = cupPanel();
    const note = h('textarea', { maxlength: '2000' });
    const error = h('p', { class: 'error', role: 'alert' });
    const button = h('button', { type: 'submit', class: 'button' }, '내 레시피로 저장');
    const autoName = () => `${mode.label} ${result.dose}g`;

    function update() {
      const parsed = parseDose(dose.value.trim() || DEFAULT_DOSE);
      button.disabled = Boolean(parsed.error);
      if (parsed.error) {
        result = null;
        total.replaceChildren('–');
        output.replaceChildren(h('p', { class: 'message', role: 'alert' }, parsed.error));
        panel.update(null);
        return;
      }
      result = { dose: parsed.value, ...calculate(type, parsed.value) };
      total.replaceChildren(String(result.total), h('small', null, 'g'));
      output.replaceChildren(...pourList(result.pours, true));
      panel.update({ dose: result.dose, water: result.total, dilution: parseNumber(dilution.value) });
      if (!nameEdited) name.value = autoName();
    }

    function submit(event) {
      event.preventDefault();
      if (!result) return;
      const dilutionValue = dilution.value.trim() ? parseNumber(dilution.value) : null;
      if (dilution.value.trim() && dilutionValue === null) {
        error.textContent = '가수는 숫자로 넣어 주세요.';
        dilution.focus();
        return;
      }
      const tempValue = temp.value.trim() ? parseNumber(temp.value) : null;
      if (temp.value.trim() && tempValue === null) {
        error.textContent = '물 온도는 숫자로 넣어 주세요.';
        temp.focus();
        return;
      }
      error.textContent = '';
      const recipe = cleanRecipe({
        id: newId(), name: name.value.trim() || autoName(), type, dose: result.dose, water: result.total,
        dilution: dilutionValue, temp: tempValue, grind: grind.value, note: note.value, hasBloom: true, pours: result.pours,
      });
      if (!put(recipe)) return;
      [temp, grind, note].forEach((el) => { el.value = ''; });
      nameEdited = false;
      name.value = autoName();
      if (document.activeElement) document.activeElement.blur();
      toast('내 레시피에 저장했어요', { href: '#/recipe/' + recipe.id, text: '보기' });
    }

    const segment = (t) => h('a', { href: '#/calc/' + t, 'aria-current': t === type ? 'true' : null, onclick: (e) => { e.preventDefault(); location.replace('#/calc/' + t); } }, MODES[t].label);
    const view = h('div', { 'data-mode': type },
      bar('#/', '홈'),
      h('div', { class: 'segments', role: 'group', 'aria-label': '종류' }, segment('hot'), segment('ice')),
      h('form', { onsubmit: submit, novalidate: true },
        h('div', { class: 'dose' },
          h('div', null, h('label', { for: 'dose' }, '원두량'), h('div', { class: 'big number' }, dose, h('small', null, 'g'))),
          h('div', { class: 'total' }, h('span', { class: 'caption' }, '총 물양'), total)),
        output,
        h('div', { class: 'inline-field dilution' }, h('label', { for: 'dilution' }, '가수'), h('span', null, dilution, ' g')),
        panel,
        h('div', { class: 'fields' },
          h('h2', null, '저장할 때 같이 적기 (선택)'),
          field('name', '이름', name),
          h('div', { class: 'pair' }, field('temp', '물 온도 (도)', temp), field('grind', '분쇄도', grind)),
          field('note', '메모', note),
          error, button)));
    update();
    return view;
  }

  // ── 내 레시피 목록 ──
  function recipes() {
    const list = load();
    const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: restore });

    async function restore() {
      const picked = file.files[0];
      file.value = '';
      if (!picked) return;
      let incoming = null;
      try { incoming = readBackup(await picked.text()); } catch { /* 아래에서 안내 */ }
      if (!incoming) return toast('이 앱에서 만든 백업 파일이 아니에요.');
      if (!incoming.recipes.length && !incoming.links.length) return toast('백업 파일에 불러올 내용이 없어요.');
      const count = (recipeCount, linkCount) => [recipeCount && `레시피 ${recipeCount}개`, linkCount && `바로가기 ${linkCount}개`].filter(Boolean).join(', ');
      const overlap = (current, list) => list.filter((x) => current.some((y) => y.id === x.id)).length;
      const same = count(overlap(load(), incoming.recipes), overlap(load(LINKS), incoming.links));
      if (same && !(await ask(`이미 있는 ${same}는 백업 내용으로 바뀌어요. 불러올까요?`, '불러오기'))) return;
      if (save(mergeRecipes(load(), incoming.recipes)) && save(mergeById(load(LINKS), incoming.links), LINKS)) {
        render();
        toast(`${count(incoming.recipes.length, incoming.links.length)}를 불러왔어요.`);
      }
    }

    async function backup() {
      const d = new Date();
      const date = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
      const out = new File([makeBackup(load(), load(LINKS))], `coffee-guide-${date}.json`, { type: 'application/json' });
      const touch = matchMedia('(pointer: coarse)').matches;
      if (touch && navigator.canShare && navigator.canShare({ files: [out] })) {
        try { await navigator.share({ files: [out] }); return; } catch (e) { if (e.name === 'AbortError') return; }
      }
      const url = URL.createObjectURL(out);
      const link = h('a', { href: url, download: out.name });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }

    return h('div', null,
      bar('#/', '홈', list.length > 0 && h('a', { href: '#/new' }, '+ 새 레시피')),
      h('h1', null, '내 레시피'),
      list.length
        ? h('ul', { class: 'list' }, list.map((r) => h('li', { 'data-mode': r.type },
          h('a', { href: '#/recipe/' + r.id },
            h('span', { class: 'name' }, r.name),
            h('span', { class: 'kind' }, TYPES[r.type]), ' ',
            h('span', { class: 'muted number' }, summary(r))))))
        : h('div', { class: 'empty' },
          h('p', { class: 'muted' }, '아직 저장한 레시피가 없어요. 직접 적거나 계산기에서 저장해 보세요.'),
          h('a', { class: 'button', href: '#/new' }, '+ 새 레시피')),
      h('section', { class: 'backup' },
        h('h2', null, '백업'),
        h('p', { class: 'muted' }, '레시피와 바로가기는 이 폰에만 저장돼요. 가끔 백업 파일을 남겨 두세요.'),
        h('div', { class: 'pair' },
          h('button', { type: 'button', class: 'button quiet', disabled: !list.length && !load(LINKS).length, onclick: backup }, '백업 파일 저장'),
          h('button', { type: 'button', class: 'button quiet', onclick: () => file.click() }, '백업 불러오기')),
        file));
  }

  // ── 레시피 상세 ──
  function detail(id) {
    const r = load().find((x) => x.id === id);
    if (!r) return missing();
    const fact = (label, value) => value && h('div', null, h('dt', null, label), h('dd', { class: 'number' }, value));
    async function remove() {
      if (!(await ask(`"${r.name}" 레시피를 지울까요? 되돌릴 수 없어요.`, '지우기'))) return;
      if (save(load().filter((x) => x.id !== id))) {
        location.replace('#/recipes');
        toast('레시피를 지웠어요.');
      }
    }
    // 이 화면에서 넣은 숫자는 바로 저장한다. 다른 내용이 바뀌지 않게 최신 레시피에 그 값만 넣는다.
    function keep(key, value) {
      const now = load().find((x) => x.id === id);
      if (now && now[key] !== value) put({ ...now, [key]: value });
    }
    const panel = cupPanel((coffee) => keep('coffee', coffee));
    const dilution = h('input', {
      id: 'dilution', class: 'number', type: 'text', inputmode: 'decimal', maxlength: '5', autocomplete: 'off', value: r.dilution,
      oninput: () => {
        const value = parseNumber(dilution.value);
        if (value !== null || !dilution.value.trim()) keep('dilution', value);
        panel.update({ ...r, dilution: value });
      },
    });
    return h('div', { 'data-mode': r.type },
      bar('#/recipes', '내 레시피', h('a', { href: '#/edit/' + r.id }, '수정')),
      h('p', { class: 'kind' }, TYPES[r.type]),
      h('h1', null, r.name),
      h('dl', { class: 'facts' },
        fact('원두량', r.dose !== null && r.dose + 'g'),
        fact('물의 양', r.water !== null && r.water + 'g'),
        fact('비율', r.dose > 0 && r.water > 0 && '1:' + trim(r.water / r.dose)),
        fact('물 온도', r.temp !== null && r.temp + '도'),
        fact('분쇄도', r.grind)),
      r.pours.length ? pourList(r.pours, r.hasBloom) : null,
      h('div', { class: 'inline-field dilution' }, h('label', { for: 'dilution' }, '가수'), h('span', null, dilution, ' g')),
      panel.update(r),
      h('div', { class: 'notes' },
        h('section', null,
          h('div', { class: 'notes-head' }, h('h2', null, '메모')),
          h('p', { class: r.note ? 'text' : 'text muted' }, r.note || '메모 없음')),
        logColumn(r.id)),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'text-button danger', onclick: remove }, '레시피 지우기')));
  }

  // ── 드립 기록 ──
  function logDate(time) {
    const d = new Date(time);
    const day = `${d.getMonth() + 1}월 ${d.getDate()}일`;
    return d.getFullYear() === new Date().getFullYear() ? day : `${d.getFullYear()}년 ${day}`;
  }

  function logColumn(recipeId) {
    const list = h('div');
    const read = () => (load().find((r) => r.id === recipeId) || { logs: [] }).logs;
    function write(logs) {
      const recipe = load().find((r) => r.id === recipeId);
      if (!recipe || !put({ ...recipe, logs })) return false;
      show();
      return true;
    }
    function show() {
      const logs = [...read()].sort((a, b) => b.time - a.time);
      list.replaceChildren(...(logs.length
        ? logs.map((log) => h('button', { type: 'button', class: 'log', onclick: () => edit(log) },
          h('span', { class: 'date' }, logDate(log.time)), h('span', { class: 'text' }, log.text)))
        : [h('p', { class: 'text muted' }, '+를 눌러 바뀐 점을 적어 보세요')]));
    }
    function edit(log) {
      const text = h('textarea', { maxlength: '1000', 'aria-label': '드립 기록', value: log ? log.text : '', oninput: check });
      const done = h('button', { type: 'submit', class: 'button' }, '저장');
      const dialog = h('dialog', { class: 'log-dialog', 'aria-label': '드립 기록', onclose: () => dialog.remove() },
        h('form', { class: 'field', onsubmit: submit },
          h('div', { class: 'notes-head' },
            h('h2', null, log ? logDate(log.time) : '오늘 바뀐 점'),
            log && h('button', { type: 'button', class: 'text-button danger', onclick: remove }, '지우기')),
          text,
          h('div', { class: 'dialog-actions' },
            h('button', { type: 'button', class: 'button quiet', onclick: () => dialog.close() }, '취소'), done)));
      function check() { done.disabled = !text.value.trim(); }
      function submit(event) {
        event.preventDefault();
        const next = log ? { ...log, text: text.value.trim() } : { id: newId(), time: Date.now(), text: text.value.trim() };
        if (next.text && write(mergeById(read(), [next]))) dialog.close();
      }
      async function remove() {
        if (!(await ask('이 기록을 지울까요? 되돌릴 수 없어요.', '지우기'))) return;
        if (write(read().filter((l) => l.id !== log.id))) dialog.close();
      }
      check();
      document.body.append(dialog);
      dialog.showModal();
      text.focus();
    }
    show();
    return h('section', null,
      h('div', { class: 'notes-head' }, h('h2', null, '드립 기록'),
        h('button', { type: 'button', class: 'add', 'aria-label': '드립 기록 추가', onclick: () => edit() }, '+')),
      list);
  }

  function missing() {
    return h('div', null, bar('#/recipes', '내 레시피'), h('p', { class: 'empty' }, '레시피를 찾을 수 없어요.'));
  }

  // ── 직접 등록과 수정 ──
  function editor(id) {
    const old = id ? load().find((x) => x.id === id) : null;
    if (id && !old) return missing();
    let type = old ? old.type : 'hot';
    let hasBloom = old ? old.hasBloom : false;
    const text = (v) => (v === null || v === undefined ? '' : String(v));
    const numberInput = (v) => h('input', { type: 'text', inputmode: 'decimal', maxlength: '6', autocomplete: 'off', value: text(v) });

    const name = h('input', { type: 'text', maxlength: '80', autocomplete: 'off', value: old ? old.name : '' });
    const dose = numberInput(old && old.dose);
    const water = numberInput(old && old.water);
    const dilution = numberInput(old && old.dilution);
    const temp = numberInput(old && old.temp);
    const grind = h('input', { type: 'text', maxlength: '100', autocomplete: 'off', value: old ? old.grind : '' });
    const note = h('textarea', { maxlength: '2000', value: old ? old.note : '' });
    const rows = h('div');
    const error = h('p', { class: 'error', role: 'alert' });
    const view = h('div', { 'data-mode': type });

    function addRow(p) {
      const time = h('input', {
        type: 'text', inputmode: 'numeric', maxlength: '6', autocomplete: 'off', 'aria-label': '시간',
        value: p && p.time !== null ? formatTime(p.time) : '',
        onblur: () => { const t = parseTime(time.value); if (t !== null) time.value = formatTime(t); },
      });
      const amount = numberInput(p && p.amount);
      amount.setAttribute('aria-label', '붓는 양 (g)');
      const row = h('div', { class: 'pour-row' }, time, amount,
        h('button', { type: 'button', class: 'remove', 'aria-label': '이 줄 지우기', onclick: () => { if (row === rows.firstChild) hasBloom = false; row.remove(); } }, '✕'));
      row.read = () => ({ time, amount });
      rows.append(row);
      return time;
    }
    (old && old.pours.length ? old.pours : [null, null, null, null]).forEach(addRow);

    function fail(message, input) {
      error.textContent = message;
      input.focus();
      return false;
    }
    function submit(event) {
      event.preventDefault();
      error.textContent = '';
      if (!name.value.trim()) return fail('이름을 적어 주세요.', name);
      const values = {};
      for (const [key, input, label] of [['dose', dose, '원두량은'], ['water', water, '물의 양은'], ['dilution', dilution, '가수는'], ['temp', temp, '물 온도는']]) {
        values[key] = input.value.trim() ? parseNumber(input.value) : null;
        if (input.value.trim() && values[key] === null) return fail(`${label} 숫자로 넣어 주세요.`, input);
      }
      const pours = [];
      for (const row of rows.children) {
        const { time, amount } = row.read();
        const p = { time: null, amount: null };
        if (time.value.trim() && (p.time = parseTime(time.value)) === null) return fail('시간은 0:45처럼 넣어 주세요.', time);
        if (amount.value.trim() && (p.amount = parseNumber(amount.value)) === null) return fail('붓는 양은 숫자로 넣어 주세요.', amount);
        pours.push(p);
      }
      const recipe = cleanRecipe({ id: old ? old.id : newId(), name: name.value, type, ...values, grind: grind.value, note: note.value, hasBloom, pours, coffee: keepCoffee(old, values), logs: old ? old.logs : [] });
      if (!put(recipe)) return;
      location.replace('#/recipe/' + recipe.id);
      toast(old ? '수정한 내용을 저장했어요.' : '내 레시피에 저장했어요.');
    }

    const kinds = Object.keys(TYPES).map((t) => h('button', {
      type: 'button', 'aria-pressed': String(t === type),
      onclick: () => {
        type = t;
        view.dataset.mode = t;
        kinds.forEach((b, i) => b.setAttribute('aria-pressed', String(Object.keys(TYPES)[i] === t)));
      },
    }, TYPES[t]));

    view.append(
      bar(old ? '#/recipe/' + old.id : '#/recipes', '취소'),
      h('h1', null, old ? '레시피 수정' : '새 레시피'),
      h('form', { class: 'fields', onsubmit: submit, novalidate: true },
        field('name', '이름 (필수)', name),
        h('div', { class: 'segments', role: 'group', 'aria-label': '종류' }, kinds),
        h('div', { class: 'pair' }, field('dose', '원두량 (g)', dose), field('water', '물의 양 (g)', water)),
        h('div', { class: 'pair' }, field('dilution', '가수 (g)', dilution), field('temp', '물 온도 (도)', temp)),
        field('grind', '분쇄도', grind),
        h('div', { class: 'field' },
          h('span', { class: 'label' }, '푸어 순서'),
          h('div', { class: 'pour-labels', 'aria-hidden': 'true' }, h('span', null, '시간'), h('span', null, '붓는 양 (g)')),
          rows,
          h('button', { type: 'button', class: 'button quiet', onclick: () => addRow().focus() }, '+ 줄 추가')),
        field('note', '메모', note),
        error,
        h('button', { type: 'submit', class: 'button' }, '저장')));
    return view;
  }

  // ── 화면 이동 ──
  function render() {
    const [, page, arg] = location.hash.split('/');
    let view;
    if (page === 'calc') view = calculator(arg === 'ice' ? 'ice' : 'hot');
    else if (page === 'recipes') view = recipes();
    else if (page === 'recipe') view = detail(arg);
    else if (page === 'new') view = editor();
    else if (page === 'edit') view = editor(arg);
    else if (page === 'links') view = linkList();
    else if (page === 'link') view = linkEditor(arg);
    else view = home();
    app.replaceChildren(view);
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', render);
  render();

  if (location.protocol.startsWith('http')) {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  }
})();
