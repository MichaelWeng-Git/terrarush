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
  import('./game-access.js').then(async ({authorizeGame})=>{
    if(await authorizeGame())await import('./play.js');
  }).catch(error => {
    document.getElementById('launch-title').textContent = 'Could not start the game';
    document.getElementById('launch-description').textContent = 'Reload the page to try again.';
    document.getElementById('launch-instructions').textContent = error.message || 'A game file could not be loaded.';
    link.href = location.href;
    link.textContent = 'Reload game';
    showHelp();
    console.error(error);
  });
})();
