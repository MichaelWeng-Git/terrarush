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
  Promise.all([import('./game-access.js'),import('./menu-model.js'),import('./drive-preload.js'),import('./track-card-input.js')]).then(async ([{authorizeGame},{preloadModel},{preloadCourses},{menuInput}])=>{
    void preloadModel(location.href);
    preloadCourses(location.href);
    if(!await authorizeGame())return;
    const {watchCourse}=await import('./course-download.js');
    const notice=document.createElement('span');
    notice.className='course-loading';notice.setAttribute('role','status');
    document.getElementById('tracks').after(notice);
    const unwatch=watchCourse(notice);
    document.addEventListener('course-ready',()=>{unwatch();notice.remove();},{once:true});
    const [{mountTrackCards},{PLAYABLE_TRACKS},{editorLayout}]=await Promise.all([
      import('./hex-track-card.js'),import('./ranked-tracks.js'),import('./menu-model.js')
    ]);
    const grid=document.getElementById('tracks');
    const tracks=editorLayout()?[{file:'editor-preview',name:'Editor preview'}]:PLAYABLE_TRACKS;
    menuInput.bind(mountTrackCards(grid,tracks));
    // Give the small, interactive track card a head start on the racing scene.
    await Promise.all([import('./menu-view.js'),import('./play.js')]);
  }).catch(error => {
    document.querySelector('.track-card.starting')?.classList.remove('starting');
    document.getElementById('launch-title').textContent = 'Could not start the game';
    document.getElementById('launch-description').textContent = 'Reload the page to try again.';
    document.getElementById('launch-instructions').textContent = error.message || 'A game file could not be loaded.';
    link.href = location.href;
    link.textContent = 'Reload game';
    showHelp();
    console.error(error);
  });
})();
