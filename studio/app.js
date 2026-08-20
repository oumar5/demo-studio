const state = {
  projects: [],
  jobs: [],
  selected: localStorage.getItem('demo-studio-project'),
  phaseSelections: new Map(),
  confirmation: null,
  refreshing: false,
  signature: '',
  view: localStorage.getItem('demo-studio-view') || 'projects',
  system: null,
  systemTasks: [],
  assets: [],
  recordings: [],
  projectSection: localStorage.getItem('demo-studio-project-section') || 'runs',
  configDoc: null,
  journeyDoc: null,
  editingStep: null,
  dirty: false,
};
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const escapeHtml = (value = '') => String(value).replace(/[&<>'"]/g, (character) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'}[character]));
const cleanText = (value = '') => String(value).replace(/[\u001b\u009b][[\]()#;?]*(?:(?:(?:[a-zA-Z\d]*(?:;[-a-zA-Z\d\/#&.:=?%@~_]+)*)?\u0007)|(?:(?:\d{1,4}(?:[;:]\d{0,4})*)?[\dA-PR-TZcf-nq-uy=><~]))/g, '');
const statusLabels = {ready: 'Prêt', draft: 'Brouillon', planned: 'Planifié', queued: 'En attente', running: 'En cours', completed: 'Terminé', failed: 'Erreur', cancelled: 'En pause', interrupted: 'Interrompu', outdated: 'À régénérer', recording: 'Enregistrement', paused: 'En pause', stopped: 'Terminé'};
let dialogTrigger = null;
let backdropPointerDown = null;
let draggedStep = null;

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: {'content-type': 'application/json', ...(options.headers || {})},
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
  return payload;
}

function notify(message, error = false) {
  const notice = $('#notice');
  notice.textContent = message;
  notice.className = `notice${error ? ' error' : ''}`;
  notice.hidden = false;
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => { notice.hidden = true; }, 5000);
}

function setSync(loading) {
  $('#sync-state').classList.toggle('loading', loading);
  $('#sync-state').lastChild.textContent = loading ? ' Synchronisation…' : ' À jour';
}

function renderSaveState() {
  const item = $('.save-state');
  if (!item) return;
  item.textContent = state.dirty ? 'Modifications non enregistrées' : 'À jour';
  item.classList.toggle('dirty', state.dirty);
}

function openDialog(dialog, trigger = document.activeElement) {
  $$('.form-error', dialog).forEach((item) => { item.hidden = true; item.textContent = ''; });
  $$('[aria-invalid]', dialog).forEach((item) => item.removeAttribute('aria-invalid'));
  dialogTrigger = trigger instanceof HTMLElement ? trigger : null;
  if (!dialog.open) dialog.showModal();
  document.body.classList.add('modal-open');
  requestAnimationFrame(() => $('input:not([type="hidden"])', dialog)?.focus());
}

function closeDialog(dialog) {
  if (!dialog?.open) return;
  dialog.close();
  document.body.classList.toggle('modal-open', $$('dialog[open]').length > 0);
  const trigger = dialogTrigger;
  dialogTrigger = null;
  requestAnimationFrame(() => trigger?.focus());
}

function formError(form, message) {
  const error = $('.form-error', form);
  error.textContent = message;
  error.hidden = false;
}

function setFormBusy(form, busy, label) {
  $$('input, select, button:not([data-close])', form).forEach((control) => { control.disabled = busy; });
  const submit = $('.submit', form);
  if (!submit) return;
  if (!submit.dataset.label) submit.dataset.label = submit.textContent;
  submit.textContent = busy ? label : submit.dataset.label;
}

function validateForm(form) {
  let valid = true;
  $$('[required]', form).forEach((input) => {
    const invalid = !input.value.trim() || !input.checkValidity();
    input.toggleAttribute('aria-invalid', invalid);
    if (invalid && valid) input.focus();
    valid = valid && !invalid;
  });
  if (!valid) formError(form, 'Vérifiez les champs indiqués avant de continuer.');
  return valid;
}

function slugify(value) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'demo-project';
}

function updateProjectTarget() {
  const form = $('#project-form');
  const parent = $('[name="parentPath"]', form).value.trim().replace(/[\\/]$/, '');
  const name = $('[name="name"]', form).value.trim();
  $('#project-target').textContent = parent ? `${parent}/${slugify(name)}` : '…';
}

function activeJob(projectId, journeyId) {
  return state.jobs.find((job) => job.projectId === projectId && job.journeyId === journeyId && ['queued', 'running'].includes(job.status));
}

function latestJob(projectId, journeyId) {
  return state.jobs.find((job) => job.projectId === projectId && job.journeyId === journeyId);
}

function runProgress(journey, job) {
  if (job) return job.progress;
  if (!journey.run) return 0;
  if (journey.run.status === 'outdated') return journey.run.outdatedPhases?.includes('capture') ? 0 : 82;
  if (journey.run.completedPhases?.includes('render')) return 100;
  if (journey.run.phase === 'render') return 82;
  if (journey.run.phase === 'avatar') return 68;
  if (journey.run.phase === 'narration') return 52;
  return Math.round((journey.run.completedChapters || 0) / Math.max(journey.chapters.length, 1) * 45);
}

function progressLabel(journey, job) {
  if (job?.status === 'queued') return 'En attente dans la file';
  if (job?.status === 'running') {
    if (job.phase === 'capture' && job.totalChapters) return `Chapitre ${(job.chapterIndex || 0) + 1}/${job.totalChapters} · étape ${Math.min((job.stepIndex || 0) + 1, job.totalSteps || 1)}/${job.totalSteps || 1}`;
    return `${statusLabels[job.phase] || job.phase || 'Préparation'} · ${job.message}`;
  }
  const run = journey.run;
  if (!run) return 'Pas encore exécuté';
  if (run.status === 'outdated') return run.outdatedPhases?.includes('render') && !journey.output
    ? 'Export manquant · montage à relancer'
    : `Configuration modifiée · reprendre à partir de ${run.outdatedPhases?.[0] || 'capture'}`;
  if (run.status === 'failed') return `Erreur · ${cleanText(run.error || run.phase)}`;
  if (run.status === 'cancelled') return 'En pause · reprise disponible';
  if (run.status === 'interrupted') return 'Interrompu · reprise disponible';
  if (run.completedPhases?.includes('render')) return 'Vidéo prête';
  if (run.phase === 'capture') return `${run.completedChapters}/${journey.chapters.length} chapitres${run.chapterId ? ` · ${run.chapterId}` : ''}`;
  return `${statusLabels[run.phase] || run.phase} · ${statusLabels[run.status] || run.status}`;
}

function renderNavigation() {
  $('#project-list').innerHTML = state.projects.map((project) => `<button class="project-link ${project.id === state.selected ? 'active' : ''}" data-project="${project.id}" title="${escapeHtml(project.path)}">${escapeHtml(project.name)}</button>`).join('');
  $('#mobile-projects').innerHTML = `${state.projects.length
    ? state.projects.map((project) => `<option value="${project.id}" ${state.view === 'projects' && project.id === state.selected ? 'selected' : ''}>${escapeHtml(project.name)}</option>`).join('')
    : '<option value="">Aucun projet</option>'}<option value="__system__" ${state.view === 'system' ? 'selected' : ''}>⚙ Système</option>`;
  $('#system-link').classList.toggle('active', state.view === 'system');
  $('.top-actions [data-action="create"]').hidden = state.view === 'system';
}

function renderEmpty() {
  $('#page-title').textContent = 'Mes projets';
  $('#content').innerHTML = `<div class="empty"><div class="empty-inner">
    <div class="empty-icon">▶</div><h2>Votre studio est prêt</h2>
    <p class="muted">Créez un espace vidéo ou importez un projet existant. Chaque projet garde ses scénarios YAML, ses captures et ses exports.</p>
    <div class="empty-actions"><button class="primary" data-action="create">Créer un projet</button><button class="ghost" data-action="import">Importer un dossier</button></div>
  </div></div>`;
}

function runButton(journey, job) {
  if (journey.status !== 'ready') return `<button class="primary" data-ready-journey="${journey.id}">Rendre prêt</button>`;
  if (job?.status === 'queued') return `<button class="danger" data-stop="${job.id}" data-stop-mode="cancel">Annuler</button>`;
  if (job) return `<button class="pause" data-stop="${job.id}" data-stop-mode="pause">Mettre en pause</button>`;
  const resumable = journey.run && ['failed', 'cancelled', 'interrupted', 'outdated'].includes(journey.run.status);
  const partial = journey.run?.completedPhases?.length > 0 && !journey.run.completedPhases.includes('render');
  const label = journey.run?.status === 'outdated' ? 'Mettre à jour' : resumable ? 'Reprendre' : partial ? 'Continuer' : journey.output ? 'Régénérer' : 'Exécuter';
  return `<button class="primary" data-run="${journey.id}" data-resume="${resumable || partial}">${label}</button>`;
}

function scenarioCard(project, journey) {
  const job = activeJob(project.id, journey.id);
  const last = latestJob(project.id, journey.id);
  const progress = runProgress(journey, job);
  const status = job?.status || journey.run?.status || journey.status;
  const steps = journey.chapters.reduce((sum, chapter) => sum + chapter.steps, 0);
  const logs = cleanText(last?.logs?.slice(-8).join('\n'));
  const selectedPhase = state.phaseSelections.get(journey.id) || 'all';
  const completed = new Set((journey.run?.completedPhases || []).filter((phase) => !(journey.run?.outdatedPhases || []).includes(phase)));
  const pipeline = [['capture','Capture'],['narration','Audio + sous-titres'],['avatar','Bouche'],['render','Montage + musique']];
  return `<article class="card">
    <div class="card-top"><div><h3>${escapeHtml(journey.title)}</h3><p>${escapeHtml(journey.description)}</p></div><span class="badge ${escapeHtml(status)}">${escapeHtml(statusLabels[status] || status)}</span></div>
    <div class="meta"><span>${journey.chapters.length} chapitres</span><span>${steps} étapes</span><span>${escapeHtml(journey.language.toUpperCase())}</span><span>${escapeHtml(journey.kind)}</span></div>
    <div class="progress ${job ? 'active' : ''}"><i style="width:${progress}%"></i></div>
    <div class="progress-label"><span>${escapeHtml(progressLabel(journey, job))}</span><strong>${progress}%</strong></div>
    <div class="pipeline-steps">${pipeline.map(([phase,label]) => `<span class="${completed.has(phase) ? 'done' : job?.phase === phase ? 'active' : ''}">${completed.has(phase) ? '✓ ' : ''}${label}</span>`).join('')}</div>
    ${logs && (job || last?.status === 'failed') ? `<div class="logs">${escapeHtml(logs)}</div>` : ''}
    ${journey.status !== 'ready' ? '<div class="draft-callout">Ce scénario est enregistré, mais pas encore autorisé à s’exécuter. Vérifiez-le puis utilisez <strong>Rendre prêt</strong>.</div>' : ''}
    <div class="card-actions">
      ${runButton(journey, job)}
      <select data-phase="${journey.id}" aria-label="Bloc à exécuter" ${job || journey.status !== 'ready' ? 'disabled' : ''}><option value="all" ${selectedPhase === 'all' ? 'selected' : ''}>Pipeline complet</option><option value="capture" ${selectedPhase === 'capture' ? 'selected' : ''}>Capture</option><option value="narration" ${selectedPhase === 'narration' ? 'selected' : ''}>Audio + sous-titres</option><option value="avatar" ${selectedPhase === 'avatar' ? 'selected' : ''}>Synchronisation de la bouche</option><option value="render" ${selectedPhase === 'render' ? 'selected' : ''}>Montage + musique</option></select>
      <button class="ghost" data-video="${journey.id}" ${journey.output ? '' : 'disabled'}>Voir</button>
      <button class="ghost reset" data-reset="${journey.id}" ${journey.run || journey.output ? '' : 'disabled'} title="Réinitialiser le scénario">↺</button>
    </div>
    <button class="configure-link" data-edit-journey="${journey.id}">Configurer le scénario</button>
  </article>`;
}

function projectHeader(project, body) {
  const tabs = [
    ['runs', 'Exécutions'],
    ['scenarios', 'Scénarios'],
    ['media', 'Médias'],
    ['recorder', 'Enregistrer'],
    ['config', 'Configuration'],
  ];
  return `<div class="project-head"><p class="path" title="${escapeHtml(project.path)}">${escapeHtml(project.path)}</p><div class="project-actions"><button class="ghost" data-action="refresh">Actualiser</button><button class="danger" data-remove="${project.id}">Retirer</button></div></div>
    <nav class="project-tabs" aria-label="Sections du projet">${tabs.map(([id, label]) => `<button class="${state.projectSection === id ? 'active' : ''}" data-project-tab="${id}">${label}</button>`).join('')}</nav>
    ${body}`;
}

function renderRuns(project) {
  const completed = project.journeys.filter((journey) => journey.output).length;
  const running = project.journeys.filter((journey) => activeJob(project.id, journey.id)).length;
  return `
    <div class="stats"><div class="stat"><strong>${project.journeys.length}</strong><span>Scénarios</span></div><div class="stat"><strong>${completed}</strong><span>Vidéos terminées</span></div><div class="stat"><strong>${running}</strong><span>Exécutions actives</span></div></div>
    <div class="section-title"><h2>Scénarios</h2><span class="muted">Synchronisés avec journeys/*.yaml</span></div>
    <div class="scenario-grid">${project.journeys.map((journey) => scenarioCard(project, journey)).join('') || '<div class="card"><p class="muted">Aucun scénario YAML trouvé.</p></div>'}</div>`;
}

function renderScenarioLibrary(project) {
  return `<div class="section-title"><div><h2>Structure des scénarios</h2><p class="muted">Chaque carte représente un fichier YAML, présenté sous forme lisible.</p></div><button class="primary" data-new-journey>＋ Nouveau scénario</button></div>
    <div class="library-list">${project.journeys.map((journey) => `<article class="library-card">
      <div class="library-main"><span class="badge ${journey.status}">${escapeHtml(statusLabels[journey.status] || journey.status)}</span><div><h3>${escapeHtml(journey.title)}</h3><p>${escapeHtml(journey.description)}</p><div class="meta"><span>${journey.chapters.length} chapitres</span><span>${journey.chapters.reduce((sum, chapter) => sum + chapter.steps, 0)} étapes</span><span>${escapeHtml(journey.audience)}</span></div></div></div>
      <div class="library-actions">${journey.status !== 'ready' ? `<button class="primary" data-ready-journey="${journey.id}">Rendre prêt</button>` : ''}<button class="${journey.status === 'ready' ? 'primary' : 'ghost'}" data-edit-journey="${journey.id}">Ouvrir</button><button class="ghost" data-duplicate-journey="${journey.id}" data-title="${escapeHtml(journey.title)}">Dupliquer</button></div>
    </article>`).join('') || '<div class="empty compact-empty"><p>Aucun scénario. Créez le premier parcours visuel.</p></div>'}</div>`;
}

function mediaUrl(projectId, path) {
  return `/api/projects/${projectId}/assets/file?path=${encodeURIComponent(path)}`;
}

function renderMediaLibrary(project) {
  const groups = [
    ['music', 'Musiques', 'Pistes de fond disponibles pour les scénarios.'],
    ['presenter', 'Avatars', 'Images au repos et formes de bouche.'],
    ['narration', 'Narrations générées', 'Audios produits pour chaque chapitre.'],
  ];
  return `<div class="section-title"><div><h2>Médiathèque</h2><p class="muted">Écoutez les audios et contrôlez les avatars sans manipuler les chemins.</p></div><div class="media-actions"><button class="ghost" data-media-import="music">＋ Musique</button><button class="primary" data-media-import="presenter">＋ Avatar</button></div></div>
    <div class="media-sections">${groups.map(([kind,title,description]) => {
      const items = state.assets.filter((asset) => asset.kind === kind);
      return `<section class="media-section"><div class="panel-head"><div><h3>${title}</h3><p>${description}</p></div><span class="media-count">${items.length}</span></div><div class="media-grid">${items.map((asset) => `<article class="media-card">
        ${kind === 'presenter' ? `<div class="avatar-preview"><img src="${mediaUrl(project.id, asset.path)}" alt="${escapeHtml(asset.name)}"></div>` : `<audio controls preload="metadata" src="${mediaUrl(project.id, asset.path)}"></audio>`}
        <strong>${escapeHtml(asset.name)}</strong><small>${escapeHtml(asset.path)} · ${formatBytes(asset.size)}</small>
      </article>`).join('') || '<div class="media-empty">Aucun média dans cette catégorie.</div>'}</div></section>`;
    }).join('')}</div>`;
}

function activeRecording(projectId) {
  return state.recordings.find((recording) => recording.projectId === projectId && ['recording','paused'].includes(recording.status));
}

function renderRecorder(project) {
  const recording = activeRecording(project.id);
  if (!state.configDoc) return '<div class="editor-loading"><div class="skeleton"></div></div>';
  if (!recording) return `<section class="recorder-hero"><div><p class="eyebrow">PARCOURS GUIDÉ</p><h2>Transformez vos clics en scénario</h2><p>Demo Studio ouvre le produit dans une fenêtre contrôlée, enregistre les actions utiles et génère un YAML brouillon. La vidéo finale sera ensuite produite par un rejeu propre.</p></div></section>
    <form id="recorder-start-form" class="editor-panel recorder-form"><h3>Démarrer un parcours</h3><div class="field-grid"><label>Surface<select name="surface">${Object.entries(state.configDoc.config.surfaces).map(([name,value]) => `<option value="${escapeHtml(name)}">${escapeHtml(name)} · ${escapeHtml(value.baseUrl)}</option>`).join('')}</select></label><label>Titre du premier chapitre<input name="chapterTitle" required value="Découvrir le produit"></label><label class="wide">Narration du chapitre<textarea name="narration" required>Présentez la valeur principale de ce parcours.</textarea></label></div><div class="recorder-actions"><button class="primary submit" type="submit">● Ouvrir et enregistrer</button></div><p class="form-error" role="alert" hidden></p></form>`;
  const latestPreview = recording.previews?.at(-1);
  return `<section class="recorder-live"><div><span class="recording-dot"></span><p class="eyebrow">SESSION ${escapeHtml(recording.status.toUpperCase())}</p><h2>${recording.actionCount} action${recording.actionCount > 1 ? 's' : ''} enregistrée${recording.actionCount > 1 ? 's' : ''}</h2><p class="muted">Interagissez avec la fenêtre du produit. Revenez ici pour créer un chapitre ou terminer.</p></div><div class="recorder-actions"><button class="ghost" data-recorder-toggle="${recording.status === 'paused' ? 'resume' : 'pause'}">${recording.status === 'paused' ? 'Reprendre' : 'Pause'}</button><button class="danger" data-recorder-cancel>Annuler</button></div></section>
    <div class="recorder-layout"><section class="editor-panel"><h3>Parcours enregistré</h3>${latestPreview ? `<figure class="recorder-preview"><img src="${mediaUrl(project.id, latestPreview.path)}" alt="Dernier écran enregistré"><figcaption>Dernier écran · ${recording.previews.length} aperçu${recording.previews.length > 1 ? 's' : ''}</figcaption></figure>` : '<div class="recorder-preview empty"><span>Le premier aperçu apparaîtra après une action.</span></div>'}<div class="recorded-chapters">${recording.chapters.map((chapter,index) => `<article><span>${index + 1}</span><div><strong>${escapeHtml(chapter.title)}</strong><small>${chapter.steps.length} action${chapter.steps.length > 1 ? 's' : ''} · ${escapeHtml(chapter.narration)}</small>${chapter.steps.slice(-4).map((step) => `<code>${escapeHtml(stepLabel(step))}</code>`).join('')}</div></article>`).join('')}</div></section>
    <div><form id="recorder-chapter-form" class="editor-panel"><h3>Nouveau chapitre</h3><label>Titre<input name="title" required placeholder="Ex. Configurer le projet"></label><label>Narration<textarea name="narration" required placeholder="Texte prononcé pendant ce chapitre"></textarea></label><button class="ghost submit" type="submit">＋ Ajouter le chapitre</button><p class="form-error" role="alert" hidden></p></form>
    <form id="recorder-finish-form" class="editor-panel"><h3>Terminer et générer le YAML</h3><label>Titre du scénario<input name="title" required value="Parcours enregistré"></label><label>Identifiant<input name="id" required pattern="[a-z0-9][a-z0-9-]*" value="parcours-enregistre"></label><label>Public<input name="audience" required value="Utilisateurs"></label><button class="primary submit" type="submit" ${recording.actionCount ? '' : 'disabled'}>Générer le scénario brouillon</button><p class="form-error" role="alert" hidden></p></form></div></div>`;
}

function renderConfigEditor(project) {
  if (!state.configDoc) return '<div class="editor-loading"><div class="skeleton"></div></div>';
  const config = state.configDoc.config;
  return `<form id="config-editor" class="editor-form">
    <div class="editor-toolbar"><div><p class="eyebrow">CONFIGURATION DU PROJET</p><h2>Paramètres généraux</h2><p class="muted">Le formulaire génère et valide <code>demo.config.yaml</code>.</p></div><div><span class="save-state">${state.dirty ? 'Modifications non enregistrées' : 'À jour'}</span><button class="primary submit" type="submit">Enregistrer</button></div></div>
    <section class="editor-panel"><h3>Projet</h3><div class="field-grid three"><label>Nom<input name="name" required value="${escapeHtml(config.project.name)}"></label><label>Langue<input name="language" required value="${escapeHtml(config.project.language)}"></label><label>Images par seconde<input name="fps" type="number" min="1" max="120" required value="${config.project.fps}"></label></div></section>
    <section class="editor-panel"><div class="panel-head"><div><h3>Génération audio et avatar</h3><p>Les moteurs restent locaux. Les chemins d’installation et consentements sont lus depuis le fichier <code>.env</code>.</p></div></div><div class="field-grid"><label>Voix<select name="narrationProvider"><option value="none" ${config.pipeline.narration.provider === 'none' ? 'selected' : ''}>Sous-titres uniquement</option><option value="chatterbox" ${config.pipeline.narration.provider === 'chatterbox' ? 'selected' : ''}>Chatterbox — local recommandé</option><option value="openvoice" ${config.pipeline.narration.provider === 'openvoice' ? 'selected' : ''}>OpenVoice — local</option></select></label><label>Animation de la bouche<select name="avatarProvider"><option value="none" ${config.pipeline.avatar.provider === 'none' ? 'selected' : ''}>Aucune</option><option value="rhubarb" ${config.pipeline.avatar.provider === 'rhubarb' ? 'selected' : ''}>Rhubarb — local CPU</option></select></label></div><p class="muted">Ordre : capture → audio → sous-titres → bouche → montage et musique.</p></section>
    <section class="editor-panel"><div class="panel-head"><div><h3>Surfaces</h3><p>Les applications web que les scénarios peuvent ouvrir.</p></div><button class="ghost" type="button" data-add-surface>＋ Ajouter</button></div><div id="surface-list">${Object.entries(config.surfaces).map(([name, value]) => `<div class="surface-row"><label>Identifiant<input data-surface-name required pattern="[a-z0-9][a-z0-9-]*" value="${escapeHtml(name)}"></label><label>URL de base<input data-surface-url type="url" required value="${escapeHtml(value.baseUrl)}"></label><button class="icon small" type="button" data-remove-surface aria-label="Retirer la surface">×</button></div>`).join('')}</div></section>
    <section class="editor-panel"><h3>Identité visuelle</h3><div class="field-grid"><label>Nom affiché<input name="logoText" required value="${escapeHtml(config.theme.logoText)}"></label><label>Couleur principale<input name="accent" required value="${escapeHtml(config.theme.accent)}"></label><label>Arrière-plan<input name="background" required value="${escapeHtml(config.theme.background)}"></label><label>Texte<input name="text" required value="${escapeHtml(config.theme.text)}"></label><label class="wide">Fond des légendes<input name="overlay" required value="${escapeHtml(config.theme.overlay)}"></label></div></section>
    <section class="editor-panel"><h3>Dossiers</h3><div class="field-grid"><label>Scénarios<input name="journeys" required value="${escapeHtml(config.paths.journeys)}"></label><label>Médias publics<input name="public" required value="${escapeHtml(config.paths.public)}"></label><label>Historique<input name="runs" required value="${escapeHtml(config.paths.runs)}"></label><label>Vidéos finales<input name="output" required value="${escapeHtml(config.paths.output)}"></label></div></section>
    <p class="form-error" role="alert" hidden></p>
  </form>`;
}

function stepLabel(step) {
  if (step.action === 'navigate') return `Ouvrir ${step.surface}:${step.path}`;
  if (step.action === 'pause') return `Pause de ${step.durationMs} ms`;
  if (step.action === 'network') return step.online ? 'Rétablir le réseau' : 'Couper le réseau';
  if (step.action === 'screenshot') return `Capture « ${step.name} »`;
  const selector = step.selector ? step.selector.role ? `${step.selector.role} « ${step.selector.name || ''} »` : step.selector.label || step.selector.text || step.selector.testId || step.selector.css : '';
  return `${{click: 'Cliquer', fill: 'Saisir', upload: 'Importer', totp: 'Code TOTP', select: 'Sélectionner', press: 'Appuyer', waitFor: 'Attendre'}[step.action] || step.action}${selector ? ` · ${selector}` : ''}`;
}

function assetField(label, name, value, kind) {
  return `<label>${label}<span class="input-action"><input name="${name}" value="${escapeHtml(value)}" placeholder="${kind === 'music' ? 'music/theme.mp3' : 'presenters/guide.png'}"><button class="ghost browse" type="button" data-asset-import="${name}" data-asset-kind="${kind}">Choisir</button></span></label>`;
}

function renderJourneyEditor(project) {
  if (!state.journeyDoc) return '<div class="editor-loading"><div class="skeleton"></div></div>';
  const journey = state.journeyDoc.journey;
  return `<form id="journey-editor" class="editor-form">
    <div class="editor-toolbar"><div><button class="back-link" type="button" data-project-tab="scenarios">← Tous les scénarios</button><h2>${escapeHtml(journey.title)}</h2><p class="muted">${escapeHtml(state.journeyDoc.file)} · identifiant immuable <code>${escapeHtml(journey.id)}</code></p></div><div><span class="save-state">${state.dirty ? 'Modifications non enregistrées' : 'À jour'}</span><button class="ghost submit" type="submit">Enregistrer</button>${journey.status !== 'ready' ? '<button class="primary submit" type="submit" data-save-ready>Enregistrer et rendre prêt</button>' : ''}</div></div>
    <section class="editor-panel"><h3>Informations générales</h3><div class="field-grid"><label>Titre<input name="title" required value="${escapeHtml(journey.title)}"></label><label>Public<input name="audience" required value="${escapeHtml(journey.audience)}"></label><label>Type<select name="kind">${[['overview','Vue d’ensemble'],['commercial','Commercial'],['tutorial','Tutoriel'],['proof','Preuve interne']].map(([value,label]) => `<option value="${value}" ${journey.kind === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label><label>État<select name="status"><option value="draft" ${journey.status === 'draft' ? 'selected' : ''}>Brouillon — non exécutable</option><option value="ready" ${journey.status === 'ready' ? 'selected' : ''}>Prêt — exécutable</option><option value="planned" ${journey.status === 'planned' ? 'selected' : ''}>Planifié — non exécutable</option></select><small>Le passage à « Prêt » autorise l’exécution après validation.</small></label><label>Langue<input name="language" required value="${escapeHtml(journey.language)}"></label><label>Format<input value="${journey.viewport.width} × ${journey.viewport.height}" disabled title="La taille de capture reste définie par le scénario"></label><label class="wide">Description<textarea name="description" required>${escapeHtml(journey.description)}</textarea></label></div></section>
    <details class="editor-panel"><summary><strong>Persona et présentation</strong><span>Compte de démonstration et avatar 2D</span></summary><div class="field-grid"><label class="check-label wide"><input name="personaEnabled" type="checkbox" ${journey.persona ? 'checked' : ''}> Utiliser un persona</label><label>Clé du persona<input name="personaKey" value="${escapeHtml(journey.persona?.key || 'utilisateur-demo')}"></label><label>Nom affiché<input name="personaName" value="${escapeHtml(journey.persona?.displayName || 'Utilisateur de démonstration')}"></label><label class="wide">Adresse e-mail<input name="personaEmail" type="email" value="${escapeHtml(journey.persona?.email || '')}"></label><label class="check-label wide"><input name="presenterEnabled" type="checkbox" ${journey.presenter ? 'checked' : ''}> Afficher un présentateur</label><label>Nom<input name="presenterName" value="${escapeHtml(journey.presenter?.name || 'Guide')}"></label><label>Initiales<input name="presenterInitials" maxlength="4" value="${escapeHtml(journey.presenter?.initials || 'DG')}"></label>${assetField('Image au repos', 'presenterAsset', journey.presenter?.asset || '', 'presenter')}${assetField('Petite bouche', 'presenterMouthSmall', journey.presenter?.mouthAssets?.small || '', 'presenter')}${assetField('Bouche ronde', 'presenterMouthRound', journey.presenter?.mouthAssets?.round || '', 'presenter')}${assetField('Bouche large', 'presenterMouthWide', journey.presenter?.mouthAssets?.wide || '', 'presenter')}<label>Position<select name="presenterPlacement"><option value="bottom-right" ${journey.presenter?.placement !== 'bottom-left' ? 'selected' : ''}>En bas à droite</option><option value="bottom-left" ${journey.presenter?.placement === 'bottom-left' ? 'selected' : ''}>En bas à gauche</option></select></label><label>Visibilité<select name="presenterVisibility"><option value="always" ${journey.presenter?.visibility === 'always' ? 'selected' : ''}>Toujours</option><option value="narration" ${journey.presenter?.visibility === 'narration' ? 'selected' : ''}>Pendant la narration</option><option value="never" ${journey.presenter?.visibility === 'never' ? 'selected' : ''}>Masqué</option></select></label></div></details>
    <details class="editor-panel"><summary><strong>Musique</strong><span>Piste facultative, volume et licence</span></summary><div class="field-grid"><label class="check-label wide"><input name="soundtrackEnabled" type="checkbox" ${journey.soundtrack ? 'checked' : ''}> Ajouter une musique</label>${assetField('Fichier audio', 'soundtrackAsset', journey.soundtrack?.asset || 'music/theme.mp3', 'music')}<label>Licence<input name="soundtrackLicense" value="${escapeHtml(journey.soundtrack?.license || 'Licence à renseigner')}"></label><label>Volume (dB)<input name="gainDb" type="number" max="0" value="${journey.soundtrack?.gainDb ?? -25}"></label><label>Réduction sous la voix (dB)<input name="duckingDb" type="number" max="0" value="${journey.soundtrack?.duckingDb ?? -8}"></label><label>Fondu d’entrée (ms)<input name="fadeInMs" type="number" min="0" value="${journey.soundtrack?.fadeInMs ?? 1200}"></label><label>Fondu de sortie (ms)<input name="fadeOutMs" type="number" min="0" value="${journey.soundtrack?.fadeOutMs ?? 1800}"></label><label class="check-label"><input name="soundtrackLoop" type="checkbox" ${journey.soundtrack?.loop !== false ? 'checked' : ''}> Lire en boucle</label></div><p class="muted">Le fichier est copié dans les médias publics du projet. Conservez sa licence et son origine.</p></details>
    <section class="editor-panel"><div class="panel-head"><div><h3>Préparation de session</h3><p>Ces étapes s’exécutent avant la chronologie et ne sont pas conservées dans la vidéo. Faites glisser une ligne pour la réordonner.</p></div><button class="ghost" type="button" data-add-setup-step>＋ Ajouter</button></div><div class="steps setup-steps">${journey.setup.length ? journey.setup.map((step, stepIndex) => `<div class="step-row" draggable="true" data-drag-step="${stepIndex}" data-drag-setup><span class="step-number">${stepIndex + 1}</span><div><strong>${escapeHtml(stepLabel(step))}</strong><small>${escapeHtml(step.caption || 'Étape technique')} · ${step.holdMs} ms</small></div><div class="row-actions"><button class="ghost mini" type="button" data-move-step="up" data-setup data-step="${stepIndex}" ${stepIndex === 0 ? 'disabled' : ''}>↑</button><button class="ghost mini" type="button" data-move-step="down" data-setup data-step="${stepIndex}" ${stepIndex === journey.setup.length - 1 ? 'disabled' : ''}>↓</button><button class="ghost mini" type="button" data-edit-step data-setup data-step="${stepIndex}">Modifier</button><button class="danger mini" type="button" data-remove-step data-setup data-step="${stepIndex}">×</button></div></div>`).join('') : '<p class="muted empty-steps">Aucune préparation : le scénario démarre directement.</p>'}</div></section>
    <div class="section-title"><div><h2>Chapitres</h2><p class="muted">L’ordre présenté ici est l’ordre de la vidéo.</p></div><button class="ghost" type="button" data-add-chapter>＋ Ajouter un chapitre</button></div>
    <div class="chapter-list">${journey.chapters.map((chapter, chapterIndex) => `<section class="chapter-card" data-chapter-index="${chapterIndex}">
      <div class="chapter-index">${chapterIndex + 1}</div><div class="chapter-content"><div class="field-grid"><label>Titre<input data-chapter-title required value="${escapeHtml(chapter.title)}"></label><label>Identifiant<input data-chapter-id required pattern="[a-z0-9][a-z0-9-]*" value="${escapeHtml(chapter.id)}"></label><label class="wide">Narration<textarea data-chapter-narration required>${escapeHtml(chapter.narration)}</textarea></label></div>
      <div class="chapter-process"><span>1 Capture</span><span>2 Audio</span><span>3 Sous-titres</span><span>4 Bouche</span><span>5 Composition</span></div><div class="steps"><div class="steps-head"><strong>Actions de capture · glisser pour réordonner</strong><button class="ghost mini" type="button" data-add-step="${chapterIndex}">＋ Ajouter</button></div>${chapter.steps.map((step, stepIndex) => `<div class="step-row" draggable="true" data-drag-step="${stepIndex}" data-drag-chapter="${chapterIndex}"><span class="step-number">${stepIndex + 1}</span><div><strong>${escapeHtml(stepLabel(step))}</strong><small>${escapeHtml(step.caption || 'Sans légende')} · ${step.holdMs} ms</small></div><div class="row-actions"><button class="ghost mini" type="button" data-move-step="up" data-chapter="${chapterIndex}" data-step="${stepIndex}" ${stepIndex === 0 ? 'disabled' : ''}>↑</button><button class="ghost mini" type="button" data-move-step="down" data-chapter="${chapterIndex}" data-step="${stepIndex}" ${stepIndex === chapter.steps.length - 1 ? 'disabled' : ''}>↓</button><button class="ghost mini" type="button" data-edit-step data-chapter="${chapterIndex}" data-step="${stepIndex}">Modifier</button><button class="danger mini" type="button" data-remove-step data-chapter="${chapterIndex}" data-step="${stepIndex}">×</button></div></div>`).join('')}</div></div>
      <button class="icon small chapter-remove" type="button" data-remove-chapter="${chapterIndex}" aria-label="Supprimer le chapitre" ${journey.chapters.length === 1 ? 'disabled' : ''}>×</button>
    </section>`).join('')}</div><p class="form-error" role="alert" hidden></p>
  </form>`;
}

function renderProject(project) {
  $('#page-title').textContent = project.name;
  if (!project.available) {
    $('#content').innerHTML = `<div class="empty"><div class="empty-inner"><div class="empty-icon">!</div><h2>Projet indisponible</h2><p class="muted">${escapeHtml(project.error)}</p><button class="danger" data-remove="${project.id}">Retirer de la liste</button></div></div>`;
    return;
  }
  let body = renderRuns(project);
  if (state.projectSection === 'scenarios') body = renderScenarioLibrary(project);
  if (state.projectSection === 'media') body = renderMediaLibrary(project);
  if (state.projectSection === 'recorder') body = renderRecorder(project);
  if (state.projectSection === 'config') body = renderConfigEditor(project);
  if (state.projectSection === 'editor') body = renderJourneyEditor(project);
  $('#content').innerHTML = projectHeader(project, body);
}

function formatBytes(value) {
  if (!Number.isFinite(value) || value <= 0) return '—';
  const units = ['o', 'Ko', 'Mo', 'Go', 'To'];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return `${(value / 1024 ** index).toFixed(index > 2 ? 1 : 0)} ${units[index]}`;
}

function componentCard(component) {
  const icon = component.status === 'ready' ? '✓' : component.status === 'missing' ? '!' : '○';
  const action = component.id === 'chromium' ? 'install-chromium' : component.id === 'remotion-browser' ? 'install-remotion-browser' : null;
  return `<article class="component ${component.status}"><span class="component-icon">${icon}</span><div><h3>${escapeHtml(component.name)}</h3><p>${escapeHtml(component.detail)}</p>${component.version ? `<div class="component-version">${escapeHtml(component.version)}</div>` : ''}</div>${component.installable && component.status !== 'ready' ? `<button class="ghost" data-system-action="${action}">Installer</button>` : ''}</article>`;
}

function renderSystem() {
  $('#page-title').textContent = 'Système';
  if (!state.system) {
    $('#content').innerHTML = '<div class="scenario-grid"><div class="skeleton"></div><div class="skeleton"></div></div>';
    return;
  }
  const active = state.systemTasks.find((task) => task.status === 'running' || task.status === 'queued');
  const latest = active || state.systemTasks[0];
  const required = state.system.components.filter((component) => component.status === 'missing');
  $('#content').innerHTML = `
    <section class="system-hero"><div><p class="eyebrow">ENVIRONNEMENT LOCAL</p><h2>${required.length ? `${required.length} composant${required.length > 1 ? 's' : ''} à préparer` : 'Votre système est prêt'}</h2><p>Contrôlez les moteurs nécessaires à la capture et au rendu. Les installations sont locales à Demo Studio et leur progression reste visible ici.</p></div><button class="primary" data-system-action="install-all" ${active || !required.length ? 'disabled' : ''}>${required.length ? 'Installer les composants requis' : 'Tout est installé'}</button></section>
    ${latest ? `<section class="system-task"><div class="system-task-head"><div><span class="badge ${latest.status}">${escapeHtml(statusLabels[latest.status] || latest.status)}</span><h3>${escapeHtml(latest.message)}</h3></div>${active ? `<button class="danger" data-system-stop="${active.id}">Arrêter</button>` : '<button class="ghost" data-action="system-refresh">Revérifier</button>'}</div><div class="progress ${active ? 'active' : ''}"><i style="width:${latest.progress}%"></i></div>${latest.logs.length ? `<div class="logs">${escapeHtml(latest.logs.slice(-14).join('\n'))}</div>` : ''}</section>` : ''}
    <div class="system-meta"><div><span>Demo Studio</span><strong>v${escapeHtml(state.system.demoStudioVersion)}</strong></div><div><span>Plateforme</span><strong>${escapeHtml(state.system.platform)} · ${escapeHtml(state.system.architecture)}</strong></div><div><span>Node.js</span><strong>${escapeHtml(state.system.nodeVersion)}</strong></div><div><span>Stockage libre</span><strong>${formatBytes(state.system.freeBytes)} / ${formatBytes(state.system.totalBytes)}</strong></div></div>
    <div class="section-title"><h2>Composants</h2><button class="ghost" data-action="system-refresh">Actualiser le diagnostic</button></div>
    <div class="system-grid">${state.system.components.map(componentCard).join('')}</div>`;
}

function render() {
  const project = state.projects.find((item) => item.id === state.selected);
  if (!project && state.projects[0]) {
    state.selected = state.projects[0].id;
    localStorage.setItem('demo-studio-project', state.selected);
  }
  renderNavigation();
  if (state.view === 'system') {
    renderSystem();
    return;
  }
  const selected = state.projects.find((item) => item.id === state.selected);
  selected ? renderProject(selected) : renderEmpty();
}

async function refreshSystem(force = false) {
  if (!force && state.system && !state.systemTasks.some((task) => ['queued', 'running'].includes(task.status))) return;
  try {
    const payload = await api('/api/system');
    state.system = payload.system;
    state.systemTasks = payload.tasks;
    if (state.view === 'system') render();
  } catch (error) { notify(error.message, true); }
}

async function refresh(quiet = false) {
  if (state.refreshing) return;
  state.refreshing = true;
  setSync(true);
  try {
    const [projects, jobs, recordings] = await Promise.all([api('/api/projects'), api('/api/jobs'), api('/api/recordings')]);
    const signature = JSON.stringify([projects.projects, jobs.jobs, recordings.recordings]);
    state.projects = projects.projects.filter(Boolean);
    state.jobs = jobs.jobs;
    state.recordings = recordings.recordings;
    if (signature !== state.signature) {
      state.signature = signature;
      if (!state.dirty) render();
    }
    if (state.view === 'system') await refreshSystem();
  } catch (error) {
    if (!quiet) notify(error.message, true);
  } finally {
    state.refreshing = false;
    setSync(false);
  }
}

async function browse(target, trigger) {
  const form = target === 'import' ? $('#import-form') : $('#project-form');
  const buttons = $$(`[data-browse="${target}"]`, form);
  for (const button of buttons) {
    if (!button.dataset.label) button.dataset.label = button.textContent;
    button.disabled = true;
  }
  if (trigger) trigger.textContent = 'Ouverture…';
  try {
    const result = await api('/api/system/select-directory', {method: 'POST', body: JSON.stringify({title: target === 'import' ? 'Choisir un projet Demo Studio' : 'Choisir le dossier du nouveau projet'})});
    if (result.path) {
      const input = target === 'import' ? $('[name="path"]', form) : $('[name="parentPath"]', form);
      input.value = result.path;
      input.removeAttribute('aria-invalid');
      updateProjectTarget();
    }
  } catch (error) { formError(form, error.message); }
  finally {
    for (const button of buttons) {
      button.disabled = false;
      button.textContent = button.dataset.label;
    }
  }
}

function droppedPath(dataTransfer) {
  const uri = dataTransfer.getData('text/uri-list').split(/\r?\n/).find((line) => line.startsWith('file://'));
  if (uri) {
    try {
      let path = decodeURIComponent(new URL(uri).pathname);
      if (/^\/[A-Za-z]:\//.test(path)) path = path.slice(1);
      return path.replace(/[\\/]$/, '');
    } catch {}
  }
  const file = dataTransfer.files?.[0];
  return file?.path || null;
}

async function openProjectSection(section) {
  state.projectSection = section;
  state.dirty = false;
  localStorage.setItem('demo-studio-project-section', section === 'editor' ? 'scenarios' : section);
  if (section === 'config' || section === 'recorder') {
    state.configDoc = null;
    render();
    try { state.configDoc = await api(`/api/projects/${state.selected}/config`); } catch (error) { notify(error.message, true); }
  }
  if (section === 'media') {
    state.assets = [];
    render();
    try { state.assets = (await api(`/api/projects/${state.selected}/assets`)).assets; } catch (error) { notify(error.message, true); }
  }
  render();
}

async function openJourneyEditor(id) {
  state.projectSection = 'editor';
  state.journeyDoc = null;
  state.dirty = false;
  render();
  try {
    state.journeyDoc = await api(`/api/projects/${state.selected}/journeys/${id}`);
    render();
  } catch (error) {
    notify(error.message, true);
    await openProjectSection('scenarios');
  }
}

const stepActions = {
  navigate: 'Ouvrir une page', click: 'Cliquer', clickAt: 'Cliquer à une position', fill: 'Saisir du texte', upload: 'Importer un fichier',
  totp: 'Saisir un code TOTP', select: 'Choisir une option', press: 'Appuyer sur une touche', waitFor: 'Attendre un élément',
  pause: 'Faire une pause', network: 'Modifier le réseau', screenshot: 'Prendre une capture',
};

function defaultStep(action) {
  const common = {action, holdMs: 900, focus: false};
  if (action === 'navigate') return {...common, surface: 'website', path: '/'};
  if (action === 'clickAt') return {...common, x: 100, y: 100};
  if (['click', 'waitFor'].includes(action)) return {...common, selector: {css: 'main'}};
  if (action === 'fill') return {...common, selector: {label: 'Champ'}, value: 'Valeur'};
  if (action === 'upload') return {...common, selector: {label: 'Fichier'}, pathFromEnv: 'DEMO_UPLOAD_FILE'};
  if (action === 'totp') return {...common, selector: {label: 'Code'}, secretFromEnv: 'DEMO_TOTP_SECRET'};
  if (action === 'select') return {...common, selector: {label: 'Option'}, option: 'Valeur'};
  if (action === 'press') return {...common, selector: {css: 'body'}, key: 'Enter'};
  if (action === 'pause') return {...common, durationMs: 1000};
  if (action === 'network') return {...common, online: true};
  return {...common, name: 'capture'};
}

function selectorValues(selector = {css: 'main'}) {
  const strategy = ['role', 'label', 'text', 'testId', 'css'].find((key) => selector[key] !== undefined) || 'css';
  return {strategy, value: selector[strategy] || '', name: selector.name || '', exact: selector.exact === true};
}

function selectorFields(step) {
  const selector = selectorValues(step.selector);
  return `<div class="field-grid"><label>Type de cible<select name="selectorStrategy">${[['role','Rôle accessible'],['label','Libellé'],['text','Texte'],['testId','Identifiant de test'],['css','Sélecteur CSS']].map(([value,label]) => `<option value="${value}" ${selector.strategy === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label><label>Valeur<input name="selectorValue" required value="${escapeHtml(selector.value)}"></label><label>Nom accessible<input name="selectorName" value="${escapeHtml(selector.name)}" placeholder="Uniquement avec un rôle"></label><label class="check-label inside"><input name="selectorExact" type="checkbox" ${selector.exact ? 'checked' : ''}> Correspondance exacte</label></div>`;
}

function renderStepFields(step) {
  let html = '';
  if (step.action === 'navigate') html = `<div class="field-grid"><label>Surface<input name="surface" required value="${escapeHtml(step.surface)}"></label><label>Chemin<input name="path" required value="${escapeHtml(step.path)}"></label></div>`;
  if (step.action === 'clickAt') html = `<div class="field-grid"><label>Position X<input name="x" type="number" required value="${step.x}"></label><label>Position Y<input name="y" type="number" required value="${step.y}"></label></div>`;
  if (['click','fill','upload','totp','select','press','waitFor'].includes(step.action)) html = selectorFields(step);
  if (step.action === 'fill') html += `<div class="field-grid"><label>Source<select name="sourceType"><option value="value" ${step.value !== undefined ? 'selected' : ''}>Texte</option><option value="valueFromEnv" ${step.valueFromEnv !== undefined ? 'selected' : ''}>Variable d’environnement</option></select></label><label>Valeur<input name="sourceValue" required value="${escapeHtml(step.value ?? step.valueFromEnv ?? '')}"></label></div>`;
  if (step.action === 'upload') html += `<div class="field-grid"><label>Source<select name="sourceType"><option value="path" ${step.path !== undefined ? 'selected' : ''}>Chemin</option><option value="pathFromEnv" ${step.pathFromEnv !== undefined ? 'selected' : ''}>Variable d’environnement</option></select></label><label>Valeur<input name="sourceValue" required value="${escapeHtml(step.path ?? step.pathFromEnv ?? '')}"></label></div>`;
  if (step.action === 'totp') html += `<label>Variable contenant le secret<input name="secretFromEnv" required value="${escapeHtml(step.secretFromEnv)}"></label>`;
  if (step.action === 'select') html += `<label>Option à choisir<input name="option" required value="${escapeHtml(step.option)}"></label>`;
  if (step.action === 'press') html += `<label>Touche<input name="key" required value="${escapeHtml(step.key)}"></label>`;
  if (step.action === 'waitFor') html += `<label>Délai maximal (ms)<input name="timeoutMs" type="number" min="1" max="120000" value="${step.timeoutMs || 15000}"></label>`;
  if (step.action === 'pause') html = `<label>Durée de la pause (ms)<input name="durationMs" type="number" min="100" max="120000" required value="${step.durationMs}"></label>`;
  if (step.action === 'network') html = `<label>État du réseau<select name="online"><option value="true" ${step.online ? 'selected' : ''}>En ligne</option><option value="false" ${!step.online ? 'selected' : ''}>Hors ligne</option></select></label>`;
  if (step.action === 'screenshot') html = `<label>Nom de la capture<input name="name" required pattern="[a-z0-9][a-z0-9-]*" value="${escapeHtml(step.name)}"></label>`;
  $('#step-fields').innerHTML = html;
}

function openStepEditor(chapterIndex, stepIndex, setup = false) {
  const source = setup ? state.journeyDoc.journey.setup : state.journeyDoc.journey.chapters[chapterIndex].steps;
  const step = structuredClone(source[stepIndex]);
  state.editingStep = {chapterIndex, stepIndex, setup, step};
  const form = $('#step-form');
  $('#step-action').innerHTML = Object.entries(stepActions).map(([value, label]) => `<option value="${value}" ${step.action === value ? 'selected' : ''}>${label}</option>`).join('');
  $('[name="caption"]', form).value = step.caption || '';
  $('[name="holdMs"]', form).value = step.holdMs ?? 900;
  $('[name="focus"]', form).checked = step.focus === true;
  renderStepFields(step);
  openDialog($('#step-dialog'));
}

function readSelector(form) {
  const strategy = form.elements.selectorStrategy.value;
  const selector = {[strategy]: form.elements.selectorValue.value};
  if (strategy === 'role' && form.elements.selectorName.value) selector.name = form.elements.selectorName.value;
  if (form.elements.selectorExact.checked) selector.exact = true;
  return selector;
}

function readStepForm(form) {
  const action = form.elements.action.value;
  const step = {action, holdMs: Number(form.elements.holdMs.value || 900), focus: form.elements.focus.checked};
  if (form.elements.caption.value.trim()) step.caption = form.elements.caption.value.trim();
  if (action === 'navigate') Object.assign(step, {surface: form.elements.surface.value, path: form.elements.path.value});
  if (action === 'clickAt') Object.assign(step, {x: Number(form.elements.x.value), y: Number(form.elements.y.value)});
  if (['click','fill','upload','totp','select','press','waitFor'].includes(action)) step.selector = readSelector(form);
  if (action === 'fill' || action === 'upload') step[form.elements.sourceType.value] = form.elements.sourceValue.value;
  if (action === 'totp') step.secretFromEnv = form.elements.secretFromEnv.value;
  if (action === 'select') step.option = form.elements.option.value;
  if (action === 'press') step.key = form.elements.key.value;
  if (action === 'waitFor') step.timeoutMs = Number(form.elements.timeoutMs.value);
  if (action === 'pause') step.durationMs = Number(form.elements.durationMs.value);
  if (action === 'network') step.online = form.elements.online.value === 'true';
  if (action === 'screenshot') step.name = form.elements.name.value;
  return step;
}

function syncJourneyFromForm(form) {
  const journey = state.journeyDoc.journey;
  for (const name of ['title','description','kind','status','language','audience']) journey[name] = form.elements[name].value;
  $$('.chapter-card', form).forEach((element, index) => {
    journey.chapters[index].id = $('[data-chapter-id]', element).value;
    journey.chapters[index].title = $('[data-chapter-title]', element).value;
    journey.chapters[index].narration = $('[data-chapter-narration]', element).value;
  });
  journey.persona = form.elements.personaEnabled.checked ? {
    key: form.elements.personaKey.value.trim(),
    displayName: form.elements.personaName.value.trim(),
    ...(form.elements.personaEmail.value.trim() ? {email: form.elements.personaEmail.value.trim()} : {}),
  } : undefined;
  journey.presenter = form.elements.presenterEnabled.checked ? {
    name: form.elements.presenterName.value.trim(), initials: form.elements.presenterInitials.value.trim(),
    placement: form.elements.presenterPlacement.value, visibility: form.elements.presenterVisibility.value,
    ...(form.elements.presenterAsset.value.trim() ? {asset: form.elements.presenterAsset.value.trim()} : {}),
    ...(form.elements.presenterMouthSmall.value.trim() && form.elements.presenterMouthRound.value.trim() && form.elements.presenterMouthWide.value.trim() ? {mouthAssets: {
      small: form.elements.presenterMouthSmall.value.trim(), round: form.elements.presenterMouthRound.value.trim(), wide: form.elements.presenterMouthWide.value.trim(),
    }} : {}),
  } : undefined;
  journey.soundtrack = form.elements.soundtrackEnabled.checked ? {
    asset: form.elements.soundtrackAsset.value.trim(), license: form.elements.soundtrackLicense.value.trim(),
    gainDb: Number(form.elements.gainDb.value), duckingDb: Number(form.elements.duckingDb.value),
    fadeInMs: Number(form.elements.fadeInMs.value), fadeOutMs: Number(form.elements.fadeOutMs.value),
    loop: form.elements.soundtrackLoop.checked,
  } : undefined;
  return journey;
}

async function makeJourneyReady(journeyId) {
  const document = await api(`/api/projects/${state.selected}/journeys/${journeyId}`);
  if (document.journey.status === 'ready') return document;
  document.journey.status = 'ready';
  return api(`/api/projects/${state.selected}/journeys/${journeyId}`, {
    method: 'PUT',
    body: JSON.stringify({journey: document.journey, revision: document.revision}),
  });
}

function confirmAction(title, message, label, action) {
  $('#confirm-title').textContent = title;
  $('#confirm-message').textContent = message;
  $('#confirm-button').textContent = label;
  state.confirmation = action;
  openDialog($('#confirm-dialog'));
}

document.addEventListener('click', async (event) => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest('button');
  if (!button) return;
  if (button.hasAttribute('data-close')) return closeDialog(button.closest('dialog'));
  if (button.dataset.action === 'home') {
    state.view = 'projects';
    localStorage.setItem('demo-studio-view', state.view);
    state.selected = state.projects[0]?.id || null;
    return render();
  }
  if (button.dataset.action === 'system') {
    state.view = 'system';
    localStorage.setItem('demo-studio-view', state.view);
    render();
    return refreshSystem(true);
  }
  if (button.dataset.action === 'system-refresh') return refreshSystem(true);
  if (button.dataset.action === 'create') return openDialog($('#project-dialog'), button);
  if (button.dataset.action === 'import') return openDialog($('#import-dialog'), button);
  if (button.dataset.action === 'refresh') return refresh();
  if (button.dataset.browse) return browse(button.dataset.browse, button);
  if (button.dataset.assetImport) {
    try {
      button.disabled = true;
      button.textContent = 'Choix…';
      const result = await api(`/api/projects/${state.selected}/assets/import`, {method: 'POST', body: JSON.stringify({kind: button.dataset.assetKind})});
      if (!result.cancelled) {
        const input = button.closest('form').elements[button.dataset.assetImport];
        input.value = result.asset;
        input.dispatchEvent(new Event('input', {bubbles: true}));
        notify('Média ajouté au projet. Enregistrez le scénario pour l’utiliser.');
      }
    } catch (error) { notify(error.message, true); }
    finally { button.disabled = false; button.textContent = 'Choisir'; }
    return;
  }
  if (button.dataset.mediaImport) {
    try {
      button.disabled = true;
      const kind = button.dataset.mediaImport === 'music' ? 'music' : 'presenter';
      const result = await api(`/api/projects/${state.selected}/assets/import`, {method: 'POST', body: JSON.stringify({kind})});
      if (!result.cancelled) {
        state.assets = (await api(`/api/projects/${state.selected}/assets`)).assets;
        notify(kind === 'music' ? 'Musique ajoutée à la médiathèque.' : 'Image ajoutée à la galerie des avatars.');
        render();
      }
    } catch (error) { notify(error.message, true); }
    finally { button.disabled = false; }
    return;
  }
  if (button.dataset.recorderToggle) {
    const recording = activeRecording(state.selected);
    if (!recording) return;
    try {
      button.disabled = true;
      await api(`/api/recordings/${recording.id}`, {method: 'PATCH', body: JSON.stringify({action: button.dataset.recorderToggle})});
      await refresh();
    } catch (error) { notify(error.message, true); }
    finally { button.disabled = false; }
    return;
  }
  if (button.hasAttribute('data-recorder-cancel')) {
    const recording = activeRecording(state.selected);
    if (!recording) return;
    return confirmAction('Annuler cet enregistrement ?', 'Les actions de cette session seront abandonnées et aucun YAML ne sera créé.', 'Annuler la session', async () => {
      await api(`/api/recordings/${recording.id}`, {method: 'DELETE'});
      await refresh();
    });
  }
  if (button.dataset.projectTab) {
    const change = () => openProjectSection(button.dataset.projectTab);
    if (state.dirty) return confirmAction('Abandonner les modifications ?', 'Les changements non enregistrés de ce formulaire seront perdus.', 'Abandonner', change);
    return change();
  }
  if (button.dataset.editJourney) {
    const change = () => openJourneyEditor(button.dataset.editJourney);
    if (state.dirty) return confirmAction('Abandonner les modifications ?', 'Les changements non enregistrés seront perdus.', 'Abandonner', change);
    return change();
  }
  if (button.hasAttribute('data-new-journey') || button.dataset.duplicateJourney) {
    const form = $('#journey-form');
    form.reset();
    $('[name="sourceId"]', form).value = button.dataset.duplicateJourney || '';
    $('#journey-dialog-title').textContent = button.dataset.duplicateJourney ? 'Dupliquer le scénario' : 'Créer un scénario';
    $('#journey-dialog-description').textContent = button.dataset.duplicateJourney ? 'La copie sera créée en brouillon avec son propre fichier.' : 'Commencez avec un chapitre et une première navigation.';
    if (button.dataset.duplicateJourney) {
      $('[name="title"]', form).value = `Copie de ${button.dataset.title}`;
      $('[name="id"]', form).value = `${button.dataset.duplicateJourney}-copie`;
    }
    return openDialog($('#journey-dialog'), button);
  }
  if (button.hasAttribute('data-add-surface')) {
    $('#surface-list').insertAdjacentHTML('beforeend', '<div class="surface-row"><label>Identifiant<input data-surface-name required pattern="[a-z0-9][a-z0-9-]*" value="surface"></label><label>URL de base<input data-surface-url type="url" required value="http://127.0.0.1:3000"></label><button class="icon small" type="button" data-remove-surface aria-label="Retirer la surface">×</button></div>');
    state.dirty = true; renderSaveState(); return;
  }
  if (button.hasAttribute('data-remove-surface')) {
    if ($$('.surface-row').length <= 1) return notify('Un projet doit conserver au moins une surface.', true);
    button.closest('.surface-row').remove(); state.dirty = true; renderSaveState(); return;
  }
  if (button.hasAttribute('data-add-chapter')) {
    syncJourneyFromForm($('#journey-editor'));
    const number = state.journeyDoc.journey.chapters.length + 1;
    state.journeyDoc.journey.chapters.push({id: `chapitre-${number}`, title: `Chapitre ${number}`, narration: 'Décrivez ce chapitre.', steps: [defaultStep('navigate')]});
    state.dirty = true; render(); return;
  }
  if (button.dataset.removeChapter !== undefined) {
    syncJourneyFromForm($('#journey-editor'));
    state.journeyDoc.journey.chapters.splice(Number(button.dataset.removeChapter), 1);
    state.dirty = true; render(); return;
  }
  if (button.dataset.addStep !== undefined) {
    syncJourneyFromForm($('#journey-editor'));
    const chapterIndex = Number(button.dataset.addStep);
    state.journeyDoc.journey.chapters[chapterIndex].steps.push(defaultStep('navigate'));
    state.dirty = true; render();
    return openStepEditor(chapterIndex, state.journeyDoc.journey.chapters[chapterIndex].steps.length - 1);
  }
  if (button.hasAttribute('data-add-setup-step')) {
    syncJourneyFromForm($('#journey-editor'));
    state.journeyDoc.journey.setup.push(defaultStep('navigate'));
    state.dirty = true; render();
    return openStepEditor(0, state.journeyDoc.journey.setup.length - 1, true);
  }
  if (button.hasAttribute('data-edit-step')) return openStepEditor(Number(button.dataset.chapter || 0), Number(button.dataset.step), button.hasAttribute('data-setup'));
  if (button.hasAttribute('data-remove-step')) {
    syncJourneyFromForm($('#journey-editor'));
    if (button.hasAttribute('data-setup')) state.journeyDoc.journey.setup.splice(Number(button.dataset.step), 1);
    else {
      const chapter = state.journeyDoc.journey.chapters[Number(button.dataset.chapter)];
      if (chapter.steps.length <= 1) return notify('Un chapitre doit conserver au moins une étape.', true);
      chapter.steps.splice(Number(button.dataset.step), 1);
    }
    state.dirty = true; render(); return;
  }
  if (button.dataset.moveStep) {
    syncJourneyFromForm($('#journey-editor'));
    const steps = button.hasAttribute('data-setup') ? state.journeyDoc.journey.setup : state.journeyDoc.journey.chapters[Number(button.dataset.chapter)].steps;
    const from = Number(button.dataset.step);
    const to = button.dataset.moveStep === 'up' ? from - 1 : from + 1;
    [steps[from], steps[to]] = [steps[to], steps[from]];
    state.dirty = true; render(); return;
  }
  if (button.dataset.project) {
    state.view = 'projects';
    localStorage.setItem('demo-studio-view', state.view);
    state.selected = button.dataset.project;
    state.projectSection = 'runs';
    state.configDoc = null;
    state.journeyDoc = null;
    state.dirty = false;
    localStorage.setItem('demo-studio-project', state.selected);
    return render();
  }
  try {
    if (button.dataset.readyJourney) {
      button.disabled = true;
      button.textContent = 'Validation…';
      await makeJourneyReady(button.dataset.readyJourney);
      notify('Scénario validé et rendu prêt. Vous pouvez maintenant l’exécuter.');
      await refresh();
    }
    if (button.dataset.systemAction) {
      button.disabled = true;
      await api('/api/system/tasks', {method: 'POST', body: JSON.stringify({action: button.dataset.systemAction})});
      await refreshSystem(true);
    }
    if (button.dataset.systemStop) {
      await api(`/api/system/tasks/${button.dataset.systemStop}`, {method: 'DELETE'});
      await refreshSystem(true);
    }
    if (button.dataset.run) {
      const target = state.phaseSelections.get(button.dataset.run) || 'all';
      button.disabled = true;
      button.textContent = 'Ajout à la file…';
      await api(`/api/projects/${state.selected}/journeys/${button.dataset.run}/run`, {method: 'POST', body: JSON.stringify({target, resume: button.dataset.resume === 'true'})});
      await refresh();
    }
    if (button.dataset.stop) {
      const pausing = button.dataset.stopMode === 'pause';
      confirmAction(pausing ? 'Mettre cette exécution en pause ?' : 'Annuler cette exécution ?', pausing
        ? 'Le checkpoint actuel sera conservé. Le bouton « Reprendre » permettra de continuer plus tard.'
        : 'Cette exécution quittera la file avant de commencer.', pausing ? 'Mettre en pause' : 'Annuler', async () => {
      await api(`/api/jobs/${button.dataset.stop}`, {method: 'DELETE'}); await refresh();
      });
    }
    if (button.dataset.reset) confirmAction('Réinitialiser le scénario ?', 'Les checkpoints, captures et la vidéo finale seront supprimés. Le fichier YAML restera intact.', 'Réinitialiser', async () => {
      await api(`/api/projects/${state.selected}/journeys/${button.dataset.reset}/reset`, {method: 'POST'}); await refresh();
    });
    if (button.dataset.remove) confirmAction('Retirer ce projet ?', 'Le projet disparaîtra de Demo Studio, mais aucun fichier ne sera supprimé du disque.', 'Retirer', async () => {
      await api(`/api/projects/${button.dataset.remove}`, {method: 'DELETE'});
      if (state.selected === button.dataset.remove) { state.selected = null; localStorage.removeItem('demo-studio-project'); }
      await refresh();
    });
    if (button.dataset.video) {
      $('#video').src = `/api/projects/${state.selected}/journeys/${button.dataset.video}/video`;
      openDialog($('#video-dialog'));
    }
  } catch (error) { notify(error.message, true); await refresh(true); }
});

document.addEventListener('change', (event) => {
  if (event.target.id === 'mobile-projects') {
    if (event.target.value === '__system__') {
      state.view = 'system';
      localStorage.setItem('demo-studio-view', state.view);
      render();
      void refreshSystem(true);
      return;
    }
    state.view = 'projects';
    localStorage.setItem('demo-studio-view', state.view);
    state.selected = event.target.value;
    localStorage.setItem('demo-studio-project', state.selected);
    render();
  }
  if (event.target.dataset.phase) state.phaseSelections.set(event.target.dataset.phase, event.target.value);
  if (event.target.id === 'step-action' && state.editingStep) {
    state.editingStep.step = defaultStep(event.target.value);
    renderStepFields(state.editingStep.step);
  }
});

document.addEventListener('dragstart', (event) => {
  const row = event.target.closest?.('[data-drag-step]');
  if (!row || !state.journeyDoc) return;
  syncJourneyFromForm($('#journey-editor'));
  draggedStep = {
    step: Number(row.dataset.dragStep),
    setup: row.hasAttribute('data-drag-setup'),
    chapter: row.dataset.dragChapter === undefined ? undefined : Number(row.dataset.dragChapter),
  };
  row.classList.add('drag-source');
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', String(draggedStep.step));
});

document.addEventListener('dragover', (event) => {
  const row = event.target.closest?.('[data-drag-step]');
  if (!row || !draggedStep) return;
  const sameGroup = draggedStep.setup === row.hasAttribute('data-drag-setup')
    && draggedStep.chapter === (row.dataset.dragChapter === undefined ? undefined : Number(row.dataset.dragChapter));
  if (!sameGroup) return;
  event.preventDefault();
  row.classList.add('drag-target');
});

document.addEventListener('dragleave', (event) => {
  event.target.closest?.('[data-drag-step]')?.classList.remove('drag-target');
});

document.addEventListener('drop', (event) => {
  const row = event.target.closest?.('[data-drag-step]');
  if (!row || !draggedStep) return;
  const target = Number(row.dataset.dragStep);
  const sameGroup = draggedStep.setup === row.hasAttribute('data-drag-setup')
    && draggedStep.chapter === (row.dataset.dragChapter === undefined ? undefined : Number(row.dataset.dragChapter));
  if (!sameGroup) return;
  event.preventDefault();
  const steps = draggedStep.setup
    ? state.journeyDoc.journey.setup
    : state.journeyDoc.journey.chapters[draggedStep.chapter].steps;
  const [moved] = steps.splice(draggedStep.step, 1);
  steps.splice(target, 0, moved);
  draggedStep = null;
  state.dirty = true;
  render();
});

document.addEventListener('dragend', () => {
  draggedStep = null;
  $$('.drag-source, .drag-target').forEach((row) => row.classList.remove('drag-source', 'drag-target'));
});

document.addEventListener('input', (event) => {
  if (event.target.closest('#config-editor, #journey-editor')) {
    state.dirty = true;
    renderSaveState();
  }
  if (event.target.closest('#journey-form') && event.target.name === 'title' && !event.target.form.elements.sourceId.value) {
    event.target.form.elements.id.value = slugify(event.target.value);
  }
  if (event.target.closest('#recorder-finish-form') && event.target.name === 'title') {
    event.target.form.elements.id.value = slugify(event.target.value);
  }
});

document.addEventListener('submit', async (event) => {
  const form = event.target;
  if (form.id === 'recorder-start-form') {
    event.preventDefault();
    if (!validateForm(form)) return;
    setFormBusy(form, true, 'Ouverture…');
    try {
      await api(`/api/projects/${state.selected}/recordings`, {method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(form)))});
      notify('Enregistrement démarré dans la fenêtre du produit.');
      await refresh();
    } catch (error) { formError(form, error.message); }
    finally { setFormBusy(form, false, ''); }
    return;
  }
  if (form.id === 'recorder-chapter-form') {
    event.preventDefault();
    if (!validateForm(form)) return;
    const recording = activeRecording(state.selected);
    if (!recording) return;
    setFormBusy(form, true, 'Ajout…');
    try {
      await api(`/api/recordings/${recording.id}`, {method: 'PATCH', body: JSON.stringify({action: 'chapter', ...Object.fromEntries(new FormData(form))})});
      form.reset();
      notify('Nouveau chapitre actif.');
      await refresh();
    } catch (error) { formError(form, error.message); }
    finally { setFormBusy(form, false, ''); }
    return;
  }
  if (form.id === 'recorder-finish-form') {
    event.preventDefault();
    if (!validateForm(form)) return;
    const recording = activeRecording(state.selected);
    if (!recording) return;
    setFormBusy(form, true, 'Génération…');
    try {
      const result = await api(`/api/recordings/${recording.id}/finish`, {method: 'POST', body: JSON.stringify({...Object.fromEntries(new FormData(form)), language: state.configDoc.config.project.language})});
      notify('Scénario YAML généré en brouillon. Relisez-le avant de le rendre prêt.');
      await refresh();
      await openJourneyEditor(result.journey.id);
    } catch (error) { formError(form, error.message); }
    finally { setFormBusy(form, false, ''); }
    return;
  }
  if (form.id !== 'config-editor' && form.id !== 'journey-editor') return;
  event.preventDefault();
  const makingReady = form.id === 'journey-editor' && event.submitter?.hasAttribute('data-save-ready');
  if (makingReady) form.elements.status.value = 'ready';
  if (!validateForm(form)) return;
  setFormBusy(form, true, 'Enregistrement…');
  try {
    if (form.id === 'config-editor') {
      const surfaces = {};
      for (const row of $$('.surface-row', form)) {
        const name = $('[data-surface-name]', row).value.trim();
        if (surfaces[name]) throw new Error(`La surface « ${name} » existe plusieurs fois.`);
        surfaces[name] = {baseUrl: $('[data-surface-url]', row).value.trim()};
      }
      const source = state.configDoc.config;
      const config = {
        ...source,
        project: {name: form.elements.name.value.trim(), language: form.elements.language.value.trim(), fps: Number(form.elements.fps.value)},
        surfaces,
        paths: {journeys: form.elements.journeys.value.trim(), public: form.elements.public.value.trim(), runs: form.elements.runs.value.trim(), output: form.elements.output.value.trim()},
        pipeline: {narration: {provider: form.elements.narrationProvider.value}, avatar: {provider: form.elements.avatarProvider.value}},
        theme: {background: form.elements.background.value.trim(), accent: form.elements.accent.value.trim(), text: form.elements.text.value.trim(), overlay: form.elements.overlay.value.trim(), logoText: form.elements.logoText.value.trim()},
      };
      state.configDoc = await api(`/api/projects/${state.selected}/config`, {method: 'PUT', body: JSON.stringify({config, revision: state.configDoc.revision})});
      state.dirty = false;
      notify('Configuration enregistrée. Une sauvegarde .bak a été créée.');
      await refresh();
    } else {
      const journey = syncJourneyFromForm(form);
      state.journeyDoc = await api(`/api/projects/${state.selected}/journeys/${journey.id}`, {method: 'PUT', body: JSON.stringify({journey, revision: state.journeyDoc.revision})});
      state.dirty = false;
      notify(makingReady ? 'Scénario enregistré, validé et prêt à être exécuté.' : 'Scénario enregistré et validé.');
      await refresh();
    }
    render();
  } catch (error) { formError(form, error.message); }
  finally { setFormBusy(form, false, ''); renderSaveState(); }
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  const dialog = $('dialog[open]');
  if (!dialog) return;
  event.preventDefault();
  closeDialog(dialog);
});

$('#project-form').addEventListener('input', updateProjectTarget);

$('#journey-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!validateForm(form)) return;
  const payload = Object.fromEntries(new FormData(form));
  setFormBusy(form, true, payload.sourceId ? 'Duplication…' : 'Création…');
  try {
    const result = await api(`/api/projects/${state.selected}/journeys`, {method: 'POST', body: JSON.stringify(payload)});
    closeDialog($('#journey-dialog'));
    notify(payload.sourceId ? 'Scénario dupliqué en brouillon.' : 'Scénario créé en brouillon.');
    await refresh();
    await openJourneyEditor(result.journey.id);
  } catch (error) { formError(form, error.message); }
  finally { setFormBusy(form, false, ''); }
});

$('#step-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!validateForm(form)) return;
  try {
    const {chapterIndex, stepIndex, setup} = state.editingStep;
    if (setup) state.journeyDoc.journey.setup[stepIndex] = readStepForm(form);
    else state.journeyDoc.journey.chapters[chapterIndex].steps[stepIndex] = readStepForm(form);
    state.dirty = true;
    closeDialog($('#step-dialog'));
    render();
  } catch (error) { formError(form, error.message); }
});

for (const dialog of $$('dialog')) {
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeDialog(dialog);
  });
  dialog.addEventListener('pointerdown', (event) => {
    backdropPointerDown = event.target === dialog ? dialog : null;
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog && backdropPointerDown === dialog) closeDialog(dialog);
    backdropPointerDown = null;
  });
}

for (const zone of $$('.drop-zone')) {
  for (const type of ['dragenter', 'dragover']) zone.addEventListener(type, (event) => { event.preventDefault(); zone.classList.add('dragging'); });
  for (const type of ['dragleave', 'drop']) zone.addEventListener(type, (event) => { event.preventDefault(); zone.classList.remove('dragging'); });
  zone.addEventListener('drop', (event) => {
    const path = droppedPath(event.dataTransfer);
    const form = zone.closest('form');
    if (path) {
      const input = zone.dataset.drop === 'import' ? $('[name="path"]', form) : $('[name="parentPath"]', form);
      input.value = path;
      input.removeAttribute('aria-invalid');
      updateProjectTarget();
    } else {
      formError(form, 'Le navigateur masque le chemin de ce dossier. Utilisez « Parcourir les dossiers » pour le sélectionner nativement.');
    }
  });
  zone.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') browse(zone.dataset.drop); });
}

$('#project-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!validateForm(form)) return;
  const payload = Object.fromEntries(new FormData(form));
  setFormBusy(form, true, 'Création…');
  try {
    const result = await api('/api/projects', {method: 'POST', body: JSON.stringify(payload)});
    state.selected = result.project.id;
    localStorage.setItem('demo-studio-project', state.selected);
    closeDialog(form.closest('dialog'));
    form.reset();
    $('[name="language"]', form).value = 'fr';
    $('[name="baseUrl"]', form).value = 'http://127.0.0.1:3000';
    updateProjectTarget();
    notify('Projet créé avec succès.');
    await refresh();
  } catch (error) { formError(form, error.message); }
  finally { setFormBusy(form, false, ''); }
});

$('#import-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!validateForm(form)) return;
  const payload = Object.fromEntries(new FormData(form));
  setFormBusy(form, true, 'Importation…');
  try {
    const result = await api('/api/projects/import', {method: 'POST', body: JSON.stringify(payload)});
    state.selected = result.project.id;
    localStorage.setItem('demo-studio-project', state.selected);
    closeDialog(form.closest('dialog'));
    form.reset();
    notify('Projet importé avec succès.');
    await refresh();
  } catch (error) { formError(form, error.message); }
  finally { setFormBusy(form, false, ''); }
});

$('#confirm-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = $('#confirm-button');
  button.disabled = true;
  try {
    await state.confirmation?.();
    closeDialog($('#confirm-dialog'));
  } catch (error) { notify(error.message, true); }
  finally { button.disabled = false; state.confirmation = null; }
});

$('#video-dialog').addEventListener('close', () => { $('#video').pause(); $('#video').removeAttribute('src'); $('#video').load(); });

$('#content').innerHTML = '<div class="scenario-grid"><div class="skeleton"></div><div class="skeleton"></div></div>';
await refresh();
setInterval(() => refresh(true), 1200);
