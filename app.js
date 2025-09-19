/* Name Quiz (Offline) - Vanilla JS */
(() => {
  'use strict';

  // ---- Utilities ----
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const now = () => Date.now();
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  const fmtPct = (n) => `${Math.round(n * 100)}%`;
  const escapeHTML = (s) => String(s).replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;','\'':'&#39;'}[c]));
  const djb2 = (str) => { let h = 5381; for (let i=0;i<str.length;i++) h = ((h<<5)+h) + str.charCodeAt(i); return h >>> 0; };
  const hashString = (s) => djb2(s).toString(16).padStart(8,'0');
  const shuffle = (arr) => { for (let i=arr.length-1;i>0;i--){ const j = Math.floor(Math.random()*(i+1)); [arr[i],arr[j]]=[arr[j],arr[i]];} return arr; };
  const sample = (arr, n) => { const a = arr.slice(); shuffle(a); return a.slice(0, Math.min(n, a.length)); };

  // ---- Storage ----
  const NS = 'namequiz:v1:';
  const keyStats = (datasetKey) => `${NS}${datasetKey}:stats`;
  const keyPrefs = (datasetKey) => `${NS}${datasetKey}:prefs`;
  const keyDatasets = () => `${NS}datasets`;

  const storage = {
    getJSON(key, fallback){ try { const s = localStorage.getItem(key); return s? JSON.parse(s): fallback; } catch{ return fallback; } },
    setJSON(key, obj){ localStorage.setItem(key, JSON.stringify(obj)); },
    remove(key){ localStorage.removeItem(key); },
  };

  // ---- App State ----
  const state = {
    dataset: null,
    stats: {},
    prefs: { mode: 'all', choiceCount: 6, hideMastered: false },
    session: { seen: 0, correct: 0, incorrect: 0, streak: 0, start: now(), picksSinceMastered: 0 },
    current: null,
    imagesIndex: null,
    blobURLs: new Map(),
    savedDatasets: {},
  };

  // ---- Elements ----
  const els = {
    dirImages: $('#dirImages'),
    manageBtn: $('#manageDatasetsBtn'),
    exportBtn: $('#exportProgressBtn'),
    importFile: $('#importProgress'),
    helpBtn: $('#helpBtn'),

    modeAll: $('#modeAllNames'),
    modeMC: $('#modeMC'),
    choiceCount: $('#choiceCount'),
    choiceCountLabel: $('#choiceCountLabel'),
    search: $('#search'),
    hideMastered: $('#hideMastered'),
    highContrast: $('#highContrast'),

    options: $('#options'),
    photo: $('#photo'),
    photoAlt: $('#photoAlt'),
    fixPathBtn: $('#fixPathBtn'),
    feedback: $('#feedback'),

    reveal: $('#revealBtn'),
    skip: $('#skipBtn'),
    shuffle: $('#shuffleBtn'),
    resetSession: $('#resetSessionBtn'),
    next: $('#nextBtn'),

    statSeen: $('#statSeen'),
    statCorrect: $('#statCorrect'),
    statAccuracy: $('#statAccuracy'),
    statStreak: $('#statStreak'),
    overallStatsBtn: $('#overallStatsBtn'),

    main: $('#main'),
    empty: $('#emptyState'),

    modal: $('#modal'),
    modalTitle: $('#modalTitle'),
    modalBody: $('#modalBody'),
    modalOk: $('#modalOk'),
    modalCancel: $('#modalCancel'),
    modalClose: $('#modalClose'),
  };

  // ---- Initialization ----
  function init() {
    state.savedDatasets = storage.getJSON(keyDatasets(), {});
    bindUI();
    updateUIEnabled(false);
    setEmptyState(true);
    announce('Load a dataset to begin.');
  }

  function bindUI(){
    els.dirImages.addEventListener('change', onImagesDir);
    els.manageBtn.addEventListener('click', showDatasetsModal);
    els.exportBtn.addEventListener('click', onExportProgress);
    els.importFile.addEventListener('change', onImportProgress);
    els.helpBtn.addEventListener('click', showHelp);

    els.modeAll.addEventListener('click', ()=> setMode('all'));
    els.modeMC.addEventListener('click', ()=> setMode('mc'));
    els.choiceCount.addEventListener('input', () => {
      const v = parseInt(els.choiceCount.value,10);
      state.prefs.choiceCount = clamp(v,2,9);
      els.choiceCountLabel.textContent = String(state.prefs.choiceCount);
      persistPrefs();
      if (state.dataset && state.prefs.mode==='mc') renderOptions();
    });
    els.search.addEventListener('input', () => renderOptions());
    els.hideMastered.addEventListener('change', () => { state.prefs.hideMastered = !!els.hideMastered.checked; persistPrefs(); if (state.dataset) nextItem(); });
    els.highContrast.addEventListener('change', () => { document.body.classList.toggle('high-contrast', !!els.highContrast.checked); });

    els.options.addEventListener('click', onOptionClick);

    els.reveal.addEventListener('click', onReveal);
    els.skip.addEventListener('click', onSkip);
    els.shuffle.addEventListener('click', () => { if (state.prefs.mode==='mc'){ renderOptions(true);} });
    els.resetSession.addEventListener('click', onResetSession);
    els.next.addEventListener('click', onNext);
    els.overallStatsBtn.addEventListener('click', showStatsModal);
    els.fixPathBtn.addEventListener('click', () => fixPathForCurrent());

    document.addEventListener('keydown', onKey);

    els.modalClose.addEventListener('click', closeModal);
    els.modalCancel.addEventListener('click', closeModal);
  }

  function updateUIEnabled(enabled){
    const toToggle = [els.modeAll, els.modeMC, els.choiceCount, els.search, els.hideMastered, els.reveal, els.skip, els.shuffle, els.resetSession, els.next, els.overallStatsBtn, els.exportBtn, els.manageBtn];
    for (const el of toToggle) el.disabled = !enabled;
  }

  function setEmptyState(show){ els.empty.hidden = !show; els.main.style.visibility = show? 'hidden':'visible'; }

  function announce(text, cls){
    els.feedback.textContent = text || '';
    els.feedback.className = `feedback${cls? ' '+cls: ''}`;
  }

  // ---- Dataset Building from Images Folder ----

  function normalizeOptions(opt){ const mode = 'all-names'; const choiceCount = clamp(6,2,9); return { mode, choiceCount }; }

  function prepareDataset(dataset){
    dataset.students = dataset.students.map((s) => ({ ...s, sid: s.id || hashString(`${s.fullName}|${s.photo}`) }));
    if (!dataset.datasetKey){
      const datasetKey = `${hashString(`${dataset.datasetName}|${dataset.students.length}`)}`;
      dataset.datasetKey = datasetKey;
    }
  }

  function loadDataset(dataset){
    state.dataset = dataset;
    const prefs = storage.getJSON(keyPrefs(dataset.datasetKey), null);
    if (prefs) state.prefs = { ...state.prefs, ...prefs };
    els.choiceCount.value = String(state.prefs.choiceCount);
    els.choiceCountLabel.textContent = String(state.prefs.choiceCount);
    els.hideMastered.checked = !!state.prefs.hideMastered;

    state.stats = storage.getJSON(keyStats(dataset.datasetKey), {});
    for (const s of dataset.students) if (!state.stats[s.sid]) state.stats[s.sid] = { correct:0, incorrect:0, streak:0, boxLevel:1, lastSeen:0 };

    state.session = { seen: 0, correct: 0, incorrect: 0, streak: 0, start: now(), picksSinceMastered: 0 };
    setMode(state.prefs.mode === 'mc' ? 'mc' : 'all', { silent: true });
    nextItem();
  }

  // (CSV/JSON import removed — images-only workflow)

  // (Removed stub declarations — actual implementations below)
  function closeModal(){ els.modal.setAttribute('aria-hidden','true'); els.modalOk.onclick = null; els.modalCancel.onclick = null; }
  function openModal(title, bodyEl, { onOk=null, onCancel=null, hideOk=false }={}){
    els.modalTitle.textContent = title; els.modalBody.innerHTML = ''; els.modalBody.appendChild(bodyEl);
    els.modal.setAttribute('aria-hidden','false'); els.modalOk.style.display = hideOk ? 'none':'inline-block';
    const ok = () => { if (onOk){ const r = onOk(); if (r===false) return; } closeModal(); };
    const cancel = () => { if (onCancel) onCancel(); closeModal(); };
    els.modalOk.onclick = ok; els.modalCancel.onclick = cancel;
  }
  function showAlert(title, msg){ const d = document.createElement('div'); d.innerHTML = `<p>${escapeHTML(msg)}</p>`; openModal(title, d, { hideOk: true }); }
  function confirmModal(title, msg, onConfirm){ const d = document.createElement('div'); d.innerHTML = `<p>${escapeHTML(msg)}</p>`; openModal(title, d, { onOk: onConfirm }); }
  function showToast(msg){ announce(msg); setTimeout(()=> announce(''), 2000); }

  // ---- Quiz rendering & logic ----
  function setMode(mode, {silent=false}={}){
    state.prefs.mode = mode === 'mc' ? 'mc' : 'all';
    els.modeAll.classList.toggle('active', state.prefs.mode==='all');
    els.modeMC.classList.toggle('active', state.prefs.mode==='mc');
    storage.setJSON(keyPrefs(state.dataset?.datasetKey||'global'), state.prefs);
    if (state.dataset && !silent) renderOptions();
  }

  function renderOptions(forceShuffle=false){
    const ds = state.dataset; if (!ds) return;
    const container = els.options; container.innerHTML = '';
    const filter = (els.search.value || '').trim().toLowerCase();
    let options = [];
    if (state.prefs.mode==='all'){
      const list = ds.students.filter(s => !filter || s.fullName.toLowerCase().includes(filter));
      options = list;
    } else {
      const cur = state.current && state.current.student || pickNextStudent();
      const choiceCount = clamp(state.prefs.choiceCount, 2, 9);
      const opts = buildMCOptions(cur, choiceCount);
      options = opts;
      state.current = { student: cur, options: opts, answered: false, correct: null, revealed: false };
      if (forceShuffle){ state.current.options = shuffle(state.current.options); options = state.current.options; }
    }
    let idx = 1;
    for (const s of options){
      const btn = document.createElement('button');
      btn.className = 'opt'; btn.type = 'button'; btn.setAttribute('role','option'); btn.dataset.sid = s.sid;
      btn.innerHTML = `<span class="index">${idx<=9? idx+'.':''}</span> ${escapeHTML(s.fullName)}`;
      container.appendChild(btn);
      idx++;
    }
    const first = container.firstElementChild; if (first) first.focus();
  }

  function buildMCOptions(correct, choiceCount){
    const others = state.dataset.students.filter(x => x.sid !== correct.sid);
    const sim = (a,b) => {
      const n1 = (a.firstName||a.fullName.split(/\s+/)[0]||'').charAt(0).toLowerCase();
      const m1 = (b.firstName||b.fullName.split(/\s+/)[0]||'').charAt(0).toLowerCase();
      const n2 = (a.lastName||a.fullName.split(/\s+/).slice(-1)[0]||'').charAt(0).toLowerCase();
      const m2 = (b.lastName||b.fullName.split(/\s+/).slice(-1)[0]||'').charAt(0).toLowerCase();
      return (n1 && n1===m1) || (n2 && n2===m2);
    };
    const similar = others.filter(o => sim(o, correct));
    const pool = [...similar, ...others.filter(o => !sim(o, correct))];
    const picks = [correct, ...sample(pool, choiceCount-1)];
    return shuffle(picks);
  }

  function onOptionClick(e){
    const btn = e.target.closest('.opt'); if (!btn) return;
    if (!state.dataset) return;
    answer(btn.dataset.sid);
  }

  function answer(selectedSid){
    if (!state.current) return;
    if (state.current.answered) return;
    const correctSid = state.current.student.sid;
    const isCorrect = selectedSid === correctSid && !state.current.revealed;
    state.current.answered = true;
    state.current.correct = isCorrect;
    if (els.options.children.length){
      for (const el of els.options.children){
        const sid = el.dataset.sid;
        el.classList.toggle('correct', sid === correctSid);
        if (sid === selectedSid && !isCorrect) el.classList.add('incorrect');
        el.disabled = true;
      }
    }
    if (isCorrect){
      announce('Correct!', 'ok');
      applyResult(true);
      setTimeout(() => onNext(), 750);
    } else {
      announce(`Not quite. Correct name: ${state.current.student.fullName}`, 'no');
      applyResult(false);
    }
  }

  function applyResult(correct){
    const s = state.current.student;
    const st = state.stats[s.sid];
    if (!st) return;
    st.lastSeen = now();
    if (correct){
      st.correct += 1;
      st.streak = (st.streak||0) + 1;
      st.boxLevel = clamp((st.boxLevel||1) + 1, 1, 5);
      state.session.correct += 1;
      state.session.streak += 1;
    } else {
      st.incorrect = (st.incorrect||0) + 1;
      st.streak = 0;
      st.boxLevel = 1;
      state.session.incorrect += 1;
      state.session.streak = 0;
    }
    state.session.seen += 1;
    state.session.picksSinceMastered += 1;
    renderSessionStats();
    persistStats();
  }

  function renderSessionStats(){
    els.statSeen.textContent = String(state.session.seen);
    els.statCorrect.textContent = String(state.session.correct);
    const total = state.session.correct + state.session.incorrect;
    const acc = total ? state.session.correct / total : 0;
    els.statAccuracy.textContent = fmtPct(acc);
    els.statStreak.textContent = String(state.session.streak);
  }

  function onReveal(){
    if (!state.current) return;
    state.current.revealed = true;
    announce(`Revealed: ${state.current.student.fullName}`);
    for (const el of els.options.children){
      const sid = el.dataset.sid; if (sid === state.current.student.sid){ el.classList.add('correct'); }
    }
  }

  function onSkip(){ announce('Skipped.'); onNext(); }
  function onNext(){ nextItem(); }
  function onResetSession(){
    confirmModal('Reset session stats?', 'This resets Seen/Correct/Streak for the current session only.', () => {
      state.session = { seen: 0, correct: 0, incorrect: 0, streak: 0, start: now(), picksSinceMastered: 0 };
      renderSessionStats();
      announce('Session reset.');
    });
  }

  // ---- Selection (Leitner + recency) ----
  function weightedRandom(items){
    const total = items.reduce((a, it) => a + (it.w||0), 0);
    if (total <= 0) return items[0] && items[0].s;
    let r = Math.random() * total;
    for (const it of items){ r -= it.w; if (r <= 0) return it.s; }
    return items[items.length-1] && items[items.length-1].s;
  }

  function pickNextStudent(){
    const poolAll = state.dataset.students.slice();
    const mastered = [];
    const active = [];
    for (const s of poolAll){
      const st = state.stats[s.sid] || { boxLevel: 1, lastSeen:0, correct:0, incorrect:0, streak:0 };
      if (st.boxLevel >= 5) mastered.push({ s, st }); else active.push({ s, st });
    }
    let candidates = active;
    const mustInject = state.prefs.hideMastered && state.session.picksSinceMastered >= 19 && mastered.length > 0;
    if (mustInject){ candidates = mastered; state.session.picksSinceMastered = 0; }
    else if (state.prefs.hideMastered){ candidates = active; }
    else { candidates = active.concat(mastered); }
    const boxWeights = [0, 5, 3, 2, 1, 0.5];
    const twoDays = 1000*60*60*24*2;
    const weighted = candidates.map(({s, st}) => {
      const bl = clamp(st.boxLevel||1, 1, 5);
      let w = boxWeights[bl];
      const age = now() - (st.lastSeen||0);
      if (age > twoDays) w = Math.min(1.5*w, w*1.25);
      return { s, w: w || 0.1 };
    });
    const picked = state._customPicker ? state._customPicker() : weightedRandom(weighted);
    return picked || state.dataset.students[0];
  }

  function nextItem(){
    if (!state.dataset) return;
    const student = pickNextStudent();
    state.current = { student, options: null, answered: false, correct: null, revealed: false };
    setPhotoFor(student);
    renderOptions();
    announce('');
  }

  // ---- Images ----
  function onImagesDir(e){
    const all = Array.from(e.target.files || []);
    e.target.value = '';
    if (!all.length) return;
    const allowed = all.filter(f => /\.(jpg|jpeg|png)$/i.test(f.name));
    if (!allowed.length){ showAlert('No Images Found', 'No image files (.jpg, .jpeg, .png) found in this folder.'); return; }

    // Build images index and dataset from filenames
    const imagesMap = new Map();
    const nameCounts = new Map();
    const students = [];
    for (const f of allowed){
      const relRaw = (f.webkitRelativePath || f.name).replace(/^\\+|^\/+/, '');
      const rel = relRaw.replace(/\\/g, '/');
      imagesMap.set(rel, f);
      const base = (f.name.replace(/\.[^.]+$/,'') || 'Untitled').trim();
      const key = base.toLowerCase();
      const count = (nameCounts.get(key) || 0) + 1; nameCounts.set(key, count);
      const fullName = count === 1 ? base : `${base} (${count})`;
      const sid = hashString(rel.toLowerCase());
      students.push({ id: sid, fullName, photo: rel, tags: [] });
    }
    // Create dataset
    const pathsSorted = Array.from(imagesMap.keys()).sort();
    const signature = `imgset:${students.length}:${pathsSorted.join('|')}`;
    const datasetKey = hashString(signature);
    const datasetName = `Images Dataset (${students.length})`;
    const dataset = { datasetName, options: { mode: 'all-names', choiceCount: clamp(state.prefs.choiceCount||6,2,9) }, students, datasetKey };

    // Persist images index and dataset
    state.imagesIndex = imagesMap;
    state.blobURLs.forEach(url => URL.revokeObjectURL(url));
    state.blobURLs.clear();

    prepareDataset(dataset);
    // Save as active dataset automatically
    state.savedDatasets[dataset.datasetKey] = { datasetName: dataset.datasetName, options: dataset.options, students: dataset.students };
    storage.setJSON(keyDatasets(), state.savedDatasets);

    loadDataset(dataset);
    setEmptyState(false);
    updateUIEnabled(true);
    announce(`Dataset created: ${students.length} students. Ready to quiz.`);
  }

  function buildImageSrc(student){
    const path = student.photo.replace(/^\.\//,'');
    if (state.imagesIndex && state.imagesIndex.has(path)){
      if (!state.blobURLs.has(path)){
        const url = URL.createObjectURL(state.imagesIndex.get(path));
        state.blobURLs.set(path, url);
      }
      return state.blobURLs.get(path);
    }
    return path;
  }

  function setPhotoFor(student, {refresh=false}={}){
    const src = buildImageSrc(student);
    const img = els.photo;
    els.photoAlt.hidden = true;
    img.onload = () => { els.photoAlt.hidden = true; };
    img.onerror = () => { els.photoAlt.hidden = false; img.src = 'assets/placeholder.svg'; };
    if (refresh || img.src !== src){ img.src = src; }
  }

  function fixPathForCurrent(){
    const s = state.current && state.current.student; if (!s) return;
    const wrapper = document.createElement('div');
    wrapper.innerHTML = `
      <p>Edit the photo path for <strong>${escapeHTML(s.fullName)}</strong>.</p>
      <label>Photo path (relative to chosen Images Folder or app folder)</label>
      <input id="newPath" type="text" style="width:100%" value="${escapeHTML(s.photo)}" />
    `;
    openModal('Fix Photo Path', wrapper, {
      onOk: () => {
        const val = $('#newPath', wrapper).value.trim(); if (!val) { showToast('Path cannot be empty'); return false; }
        s.photo = val; setPhotoFor(s, {refresh:true});
      }
    });
  }

  // ---- Persistence & I/O ----
  let saveT = null;
  function persistStats(){ if (!state.dataset) return; if (saveT) clearTimeout(saveT); saveT = setTimeout(() => { storage.setJSON(keyStats(state.dataset.datasetKey), state.stats); }, 150); }
  function persistPrefs(){ if (!state.dataset) return; storage.setJSON(keyPrefs(state.dataset.datasetKey), state.prefs); }

  // Images-only flow auto-saves as active dataset

  function onExportProgress(){
    if (!state.dataset) return;
    const payload = { datasetKey: state.dataset.datasetKey, datasetName: state.dataset.datasetName, stats: state.stats };
    const blob = new Blob([JSON.stringify(payload,null,2)], {type: 'application/json'});
    downloadBlob(blob, `namequiz-progress-${state.dataset.datasetKey}.json`);
  }

  async function onImportProgress(e){
    const file = e.target.files && e.target.files[0]; e.target.value=''; if (!file) return;
    try {
      const text = await file.text();
      const obj = JSON.parse(text);
      if (!obj || !obj.datasetKey || !obj.stats) throw new Error('Invalid progress file');
      if (!state.dataset || obj.datasetKey !== state.dataset.datasetKey){
        return confirmModal('Dataset mismatch', 'Import stats for a different dataset key? Stored progress for that key will be overwritten.', () => {
          storage.setJSON(keyStats(obj.datasetKey), obj.stats);
          showToast('Imported progress for saved dataset.');
        });
      }
      state.stats = obj.stats; persistStats(); showToast('Imported progress for current dataset.');
    } catch (err){ showAlert('Import failed', String(err && err.message || err)); }
  }

  function showDatasetsModal(){
    const cont = document.createElement('div');
    const keys = Object.keys(state.savedDatasets);
    const rows = keys.map((k) => {
      const d = state.savedDatasets[k];
      return `<tr><td>${escapeHTML(d.datasetName||k)}</td><td>${(d.students||[]).length||''}</td><td><button data-k=\"${k}\" class=\"set\">Set Active</button> <button data-k=\"${k}\" class=\"reset\">Reset Progress</button></td></tr>`
    }).join('') || '<tr><td colspan="3">No saved datasets yet.</td></tr>';
    cont.innerHTML = `
      <div style=\"display:flex;gap:8px;align-items:center;justify-content:space-between\">
        <div><strong>Active:</strong> ${escapeHTML(state.dataset? state.dataset.datasetName : 'None')}</div>
        <div><label class=\"file-btn secondary\" for=\"dirImagesModal\">Build From Images Folder</label><input id=\"dirImagesModal\" type=\"file\" webkitdirectory directory multiple />
        </div>
      </div>
      <table style=\"width:100%;border-collapse:collapse;margin-top:8px\"><thead><tr><th align=\"left\">Dataset</th><th align=\"left\">Students</th><th align=\"left\">Actions</th></tr></thead><tbody>${rows}</tbody></table>
    `;
    openModal('Datasets', cont, { hideOk: true });
    cont.addEventListener('click', async (e) => {
      const btn = e.target.closest('button'); if (!btn) return; const k = btn.dataset.k; if (!k) return;
      if (btn.classList.contains('set')){
        const def = state.savedDatasets[k]; const ds = { datasetName: def.datasetName, options: def.options, students: def.students };
        prepareDataset(ds); loadDataset(ds); closeModal();
      } else if (btn.classList.contains('reset')){
        confirmModal('Reset progress?', 'This clears per-student stats for the selected dataset.', () => { storage.remove(keyStats(k)); showToast('Progress cleared.'); });
      }
    });
    const buildInput = $('#dirImagesModal', cont);
    if (buildInput){ buildInput.addEventListener('change', (ev) => { onImagesDir(ev); closeModal(); }); }
  }

  // mergeDatasets removed in images-only flow

  function showStatsModal(){
    if (!state.dataset) return;
    const rows = state.dataset.students.map(s => { const st = state.stats[s.sid] || {correct:0,incorrect:0,streak:0,boxLevel:1,lastSeen:0}; const seen = st.correct + (st.incorrect||0); const acc = seen? Math.round((st.correct/seen)*100): 0; return { name: s.fullName, correct: st.correct, incorrect: st.incorrect||0, streak: st.streak||0, box: st.boxLevel||1, acc, sid: s.sid }; }).sort((a,b)=> (b.incorrect-a.incorrect) || (a.acc-b.acc));
    const table = document.createElement('div');
    table.innerHTML = `
      <div style="display:flex;gap:8px;align-items:center;justify-content:space-between;margin-bottom:8px;">
        <div>Overall accuracy: <strong>${fmtPct(totalAccuracy())}</strong></div>
        <div><button id="quickDrillBtn" class="primary">Quick Drill (10 most missed)</button></div>
      </div>
      <table style="width:100%;border-collapse:collapse;">
        <thead><tr><th align="left">Name</th><th>Correct</th><th>Incorrect</th><th>Streak</th><th>Box</th><th>Acc%</th></tr></thead>
        <tbody>${rows.map(r => `<tr><td>${escapeHTML(r.name)}</td><td align=\"center\">${r.correct}</td><td align=\"center\">${r.incorrect}</td><td align=\"center\">${r.streak}</td><td align=\"center\">${r.box}</td><td align=\"center\">${r.acc}</td></tr>`).join('')}</tbody>
      </table>
    `;
    openModal('Stats & Review', table, { hideOk: true });
    $('#quickDrillBtn', table).addEventListener('click', () => { const mostMissed = rows.slice(0, 10).map(r => r.sid); startQuickDrill(mostMissed, 20); closeModal(); });
  }

  function startQuickDrill(sids, rounds){ const set = new Set(sids); const subset = state.dataset.students.filter(s => set.has(s.sid)); if (!subset.length) return; state._customPicker = () => subset[Math.floor(Math.random()*subset.length)]; showToast('Quick drill: focusing on most missed.'); let left = rounds; const origApply = applyResult; applyResult = function(correct){ origApply(correct); left--; if (left<=0){ state._customPicker = null; applyResult = origApply; showToast('Quick drill finished.'); } }; }
  function totalAccuracy(){ const vals = Object.values(state.stats); let c=0, t=0; for (const st of vals){ c += st.correct||0; t += (st.correct||0) + (st.incorrect||0); } return t? c/t : 0; }

  function onKey(e){ if (els.modal.getAttribute('aria-hidden') === 'false') return; if (e.key === 'Enter'){ onNext(); e.preventDefault(); } else if (e.key === ' '){ onReveal(); e.preventDefault(); } else if (e.key.toLowerCase() === 's'){ onSkip(); e.preventDefault(); } else if (e.key.toLowerCase() === 'a'){ setMode('all'); e.preventDefault(); } else if (e.key.toLowerCase() === 'm'){ setMode('mc'); e.preventDefault(); } else if (e.key.toLowerCase() === 'r'){ if (state.prefs.mode==='mc') renderOptions(true); e.preventDefault(); } else if (/^[1-9]$/.test(e.key)){ const idx = parseInt(e.key,10) - 1; const btn = els.options.children[idx]; if (btn) { btn.click(); e.preventDefault(); } } }

  function showHelp(){
    const d = document.createElement('div');
    d.innerHTML = `
      <p><strong>Usage:</strong> Build a dataset by selecting an Images Folder. The app scans .jpg/.jpeg/.png files, uses filenames as names, and starts the quiz. No data leaves your device.</p>
      <ul>
        <li>Modes: All Names (A) / Multiple Choice (M)</li>
        <li>Reveal (Space) &middot; Skip (S) &middot; Shuffle (R) &middot; Next (Enter)</li>
        <li>Number keys 1..9 choose options in MC</li>
      </ul>
      <p>Broken images show a placeholder. Use "Build Dataset From Images Folder" again to rebuild, or "Fix path." per item.</p>
      <h3>Privacy &amp; Security</h3>
      <ul>
        <li>Runs only in your browser. This app is a static web page. It does not connect to any server.</li>
        <li>No uploads. Student photos and names stay on your computer. When you select a folder, the files are read locally and displayed&mdash;never sent online.</li>
        <li>Local progress only. Quiz results are stored in your browser's LocalStorage. You can clear them anytime, or export/import progress as a JSON file on your own device.</li>
        <li>Offline safe. The page works without an internet connection. A strict Content-Security-Policy prevents network requests and third-party scripts.</li>
        <li>Transparency. You can inspect the full source code here: <a href="https://github.com/danielmantai/name-quiz" target="_blank" rel="noopener">https://github.com/danielmantai/name-quiz</a></li>
      </ul>
    `;
    openModal('Help', d, { hideOk: true });
  }

  function downloadBlob(blob, filename){ const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }

  init();
})();

