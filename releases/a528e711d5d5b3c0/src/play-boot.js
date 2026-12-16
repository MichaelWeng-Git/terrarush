// Classic script deliberately runs for file:// previews, where ES modules cannot.
(() => {
  const help = document.getElementById('launch-help');
  const link = document.getElementById('launch-link');
  function showHelp() {
    document.getElementById('best-menu-time').textContent = 'Open game';
    help.hidden = false;
    link.focus();
  }
  if (location.protocol === 'file:') {
    link.href = 'http://localhost:8765/play.html' + location.search + location.hash;
    showHelp();
    return;
  }
  // Catch failures that occur before play.js can install its own error handling,
  // including a missing module or an unavailable WebGL context.
  Promise.all([import('./game-access.js'),import('./menu-model.js'),import('./drive-preload.js'),import('./track-card-input.js')]).then(async ([{authorizeGame},{preloadModel},{preloadDrive},{menuInput}])=>{
    void preloadModel(location.href);
    preloadDrive(location.href);
    if(!await authorizeGame())return;
    menuInput.bind(document.querySelector('.track-card'));
    // Give the small, interactive track card a head start on the racing scene.
    await Promise.all([import('./menu-view.js'),import('./play.js')]);
  }).catch(error => {
    document.querySelector('.track-card')?.classList.remove('starting');
    document.getElementById('launch-title').textContent = 'Could not start the game';
    document.getElementById('launch-description').textContent = 'Reload the page to try again.';
    document.getElementById('launch-instructions').textContent = error.message || 'A game file could not be loaded.';
    link.href = location.href;
    link.textContent = 'Reload game';
    showHelp();
    console.error(error);
  });
})();
