
  let mvpRadar;
  if (!location.pathname.startsWith('/info')) {
    try {
      mvpRadar = createMvpSchedule();
    } catch (error) {
      log('mvp', '時刻表初始化失敗', error.name);
    }
  }

  document.querySelectorAll('.log-window .log-line').forEach(line => queueLogLine(line, true));
  listenSharedSettings();
  if (canShareCharPoll()) listenRemote(charPollKey, validateCharPoll, applySharedCharPoll);
  window.addEventListener('focus', runPageRouter);
  // Remove the previous version's classes from nodes left in the live page.
  const oldRowClass = ['ro', 'wh', 'locked'].join('-');
  const oldBadgeClasses = ['lock', 'unlock'].map(kind => ['ro', 'badge', kind].join('-'));
  document.querySelectorAll(`li.${oldRowClass}`).forEach(row => row.classList.remove(oldRowClass));
  document.querySelectorAll('button[data-ro-lock]').forEach(button => button.classList.remove(...oldBadgeClasses));
  ensureHUD(); pollChars(); runPageRouter();
  let lastHudTick = -Infinity;
  setInterval(() => {
    clearTransientCharAlerts(null, Date.now() - TIMING.charAlertExpiry);
    if (document.hidden) return;
    const now = performance.now();
    if (state.smartPower && !isActiveWindow() && now - lastHudTick < TIMING.hudRefresh * 1.8) return;
    lastHudTick = now;
    ensureHUD(); updateHUD();
    if (Date.now() - lastRouterAt > 1200) readFiberForUi(refreshRareHelper);
    const itemGroup = document.querySelector(lootItemGroupSelector);
    const lootAnchor = document.querySelector(lootOpenKoreSelector) ?? itemGroup;
    if (lootAnchor) lootSyncPanels.get(lootAnchor)?.(itemGroup);
  }, TIMING.hudRefresh);
  setInterval(pollChars, charPollInterval);
})();
