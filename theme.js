// 화면 모드: 시스템 / 라이트 / 다크. 화면이 그려지기 전에 정해 깜빡임을 막는다.
(function () {
  'use strict';
  const KEY = 'my-coffee-guide.theme';
  const system = matchMedia('(prefers-color-scheme: dark)');
  let choice = 'system';
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'light' || saved === 'dark') choice = saved;
  } catch { /* 저장 공간을 쓸 수 없으면 시스템을 따른다 */ }

  function apply() {
    const dark = choice === 'dark' || (choice === 'system' && system.matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.querySelector('meta[name="theme-color"]').content = dark ? '#101716' : '#eef2f1';
  }
  system.addEventListener('change', apply);
  apply();

  window.Theme = {
    get: () => choice,
    set(next) {
      choice = next;
      apply();
      try { localStorage.setItem(KEY, next); } catch { /* 이번에만 적용된다 */ }
    },
  };
})();
