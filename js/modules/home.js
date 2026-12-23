/* 轻匣首页模块：极致清爽，只保留全部功能入口 */
(function () {
  window.Toolbox = window.Toolbox || {};
  window.Toolbox.Modules = window.Toolbox.Modules || {};

  function render(container, app) {
    const state = app.state;
    const pendingCount = state.transactions.filter((t) => t.status === 'pending').length;

    app.setHeader('轻匣', '');

    const cardsHtml = window.Toolbox.Registry.map((mod) => {
      let badgeHtml = '';
      if (mod.id === 'ledger' && pendingCount > 0) {
        badgeHtml = `<span class="module-pill" style="background:var(--warning-soft);color:var(--warning);">${pendingCount} 待确认</span>`;
      }
      const descHtml = mod.id === 'quota' && window.Toolbox.Modules.quota && window.Toolbox.Modules.quota.renderHomeSummaryHtml
        ? `<div id="homeQuotaSummary">${window.Toolbox.Modules.quota.renderHomeSummaryHtml(app)}</div>`
        : `<div class="module-desc">${app.esc(mod.desc)}</div>`;
      return `
        <button class="module-card" type="button" data-open-route="${mod.route}">
          ${badgeHtml}
          <div class="module-icon" style="background:${mod.bg};color:${mod.color};">
            ${window.Toolbox.icon(mod.icon, 21)}
          </div>
          <div style="width:100%;min-width:0;">
            <div class="module-name">${app.esc(mod.name)}</div>
            ${descHtml}
          </div>
        </button>
      `;
    }).join('');

    container.innerHTML = `
      <div class="section-head" style="margin-top:2px;">
        <span class="section-title">全部功能</span>
        <span class="section-meta">${window.Toolbox.Registry.length} 个 · v${app.esc(state.moduleVersion)}</span>
      </div>

      <div class="module-grid">
        ${cardsHtml}
      </div>
    `;

    container.querySelectorAll('[data-open-route]').forEach((el) => {
      el.addEventListener('click', () => app.navigate(el.getAttribute('data-open-route')));
    });

    if (window.Toolbox.Modules.quota && window.Toolbox.Modules.quota.refreshHomeIfStale) {
      window.Toolbox.Modules.quota.refreshHomeIfStale(app);
    }
  }

  window.Toolbox.Modules.home = { render };
})();
