/* Public GitHub Pages practice library. Reads the same lessons as the study dashboard. */
'use strict';
(() => {
  const views = {topics: 'Topics', notes: 'Lesson notes', quizzes: 'Quizzes', writing: 'Descriptive writing', previous: 'Previous papers', samples: 'Sample papers'};
  const form = document.getElementById('filters');
  const results = document.getElementById('library-content');
  const viewLinks = document.getElementById('view-links');
  const detail = document.getElementById('filter-detail');
  const perPage = 12;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const plural = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`;
  const searchText = value => String(value || '').trim().toLocaleLowerCase();
  const asText = value => Array.isArray(value) ? value.join(' ') : value || '';
  const tags = names => names.filter(Boolean).map(name => `<span>${esc(name)}</span>`).join(' · ');
  let feed, papers, paperError = false, allQuestions, allLessons, posts, subjects;
  let selected, timer = null, timerTick, currentPaper, focusedEntryKey = '';
  const attempts = new Map();
  const topicAnswers = new Map();

  function route() {
    const [page, query = ''] = location.hash.slice(1).split('?');
    const params = new URLSearchParams(query);
    return {view: Object.hasOwn(views, page) ? page : 'topics', exam: params.get('exam') || '', subject: params.get('subject') || '',
      q: params.get('q') || '', topic: params.get('topic') || '', paper: params.get('paper') || '', item: params.get('item') || '',
      page: Math.max(1, parseInt(params.get('page'), 10) || 1)};
  }
  function url(view, changes = {}) {
    const data = {...selected, view, ...changes};
    const params = new URLSearchParams();
    if (!data.paper || data.paper !== selected.paper) data.item = '';
    for (const field of ['exam','subject','q','topic','paper','item','page']) {
      if (data[field] && !(field === 'page' && data[field] === 1)) params.set(field, data[field]);
    }
    return `#${view}${params.size ? '?' + params : ''}`;
  }
  function viewUrl(view) { return url(view, {topic:'', paper:'', page:1}); }
  function external(label, address) {
    try {
      const u = new URL(address);
      if (u.protocol === 'https:' && !u.username && !u.password) return `<a href="${esc(u.href)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
    } catch {}
    return '';
  }
  const postLabels = ids => (ids || []).map(id => posts.get(id)?.short_name).filter(Boolean);
  const subjectLabel = id => subjects.get(id)?.name || '';
  const lessonLink = lesson => `./#lesson/${encodeURIComponent(lesson.id)}`;
  const sampleItemLink = (p,id) => '#samples?' + new URLSearchParams({paper:p.id,item:id});
  function sourceLinks(entry) {
    const links = [];
    if (entry.lesson) links.push({key:entry.lesson.id,url:lessonLink(entry.lesson),text:'Day '+entry.lesson.day_number+' notes',title:entry.lesson.title});
    for (const {paper,id} of entry.papers) links.push({key:paper.id,url:sampleItemLink(paper,id),text:'Sample paper · '+paper.title,title:'Open this question in its sample paper'});
    return links;
  }
  const sourceAnchor = ref => `<a href="${esc(ref.url)}" title="${esc(ref.title)}">${esc(ref.text)}</a>`;

  function buildQuestionIndex() {
    const resourcePosts = new Map();
    for (const resource of feed.resources) {
      if (!resource.lesson_id) continue;
      const ids = resourcePosts.get(resource.lesson_id) || new Set();
      resource.post_ids.forEach(id => ids.add(id));
      resourcePosts.set(resource.lesson_id, ids);
    }
    allLessons = feed.lessons.filter(lesson => lesson.status === 'ready').map(lesson => {
      const examIds = new Set([...lesson.post_ids, ...(resourcePosts.get(lesson.id) || [])]);
      return {lesson,exams:[...examIds]};
    });
    const byPrompt = new Map();
    const byId = new Map();
    function add(question,examIds,lesson,paper) {
      const prompt = searchText(question.prompt).replace(/\s+/g,' ');
      const entry = byPrompt.get(prompt) || byId.get(question.id) || {question,exams:new Set(),lesson:null,papers:[]};
      for (const id of examIds) entry.exams.add(id);
      if (lesson) entry.lesson ||= lesson;
      if (paper && !entry.papers.some(ref=>ref.paper.id===paper.id)) entry.papers.push({paper,id:question.id});
      byPrompt.set(prompt,entry);
      byId.set(question.id,entry);
    }
    for (const {lesson,exams} of allLessons) for (const q of lesson.questions) {
      add(q,exams.filter(id => posts.get(id)?.subject_ids.includes(q.subject_id)),lesson,null);
    }
    for (const paper of papers.sample_papers || []) for (const section of paper.sections) {
      for (const q of section.questions) {
        if (!Array.isArray(q.options) || !subjects.has(q.subject_id)) continue;
        add(q,paper.post_ids,null,paper);
      }
    }
    allQuestions = [...new Set(byId.values())];
  }
  function questionList() {
    const needle = searchText(selected.q);
    return allQuestions.filter(({question:q,lesson,exams,papers:refs}) =>
      (!selected.exam || exams.has(selected.exam)) && (!selected.subject || selected.subject === q.subject_id) &&
      (!selected.topic || selected.topic === q.topic) &&
      (!needle || searchText([q.topic,q.prompt,subjectLabel(q.subject_id),lesson?.title,...refs.map(ref=>ref.paper.title)].join(' ')).includes(needle)));
  }
  function paperList(items) {
    const needle = searchText(selected.q);
    return items.filter(p => (!selected.exam || p.post_ids.includes(selected.exam)) &&
      (!selected.subject || p.subject_ids.includes(selected.subject)) &&
      (!needle || searchText([p.title,p.stage,p.exam_year,p.format,...postLabels(p.post_ids),...p.subject_ids.map(subjectLabel),
        ...(p.sections || []).flatMap(s => s.questions.map(q => q.topic))].join(' ')).includes(needle)));
  }
  function options(items, value, prompt) {
    return `<option value="">${prompt}</option>` + items.map(([id,label]) =>
      `<option value="${esc(id)}" ${value === id ? 'selected' : ''}>${esc(label)}</option>`).join('');
  }
  function showFilters() {
    const {exam,subject,q,view,paper} = selected;
    form.hidden = Boolean(paper);
    form.elements.exam.innerHTML = options(feed.posts.map(p => [p.id,p.name]),exam,'All exams');
    form.elements.subject.innerHTML = options(feed.subjects.map(s => [s.id,s.name]),subject,'All subjects');
    form.elements.q.value = q;
    viewLinks.innerHTML = Object.entries(views).map(([id,name]) => `<a href="${esc(viewUrl(id))}" ${view === id ? 'aria-current="page"' : ''}>${name}</a>`).join('');
    const post = posts.get(exam);
    const links = [];
    if (post && !paper) links.push(`<a href="./#post/${encodeURIComponent(post.id)}">Open ${esc(post.short_name)} syllabus, calendar and resources</a>`);
    if (!paper && (exam || subject || q || selected.topic)) links.push(`<a href="#${view}">Clear filters</a>`);
    detail.innerHTML = links.join(' · ');
  }
  function listing(title, items, card, label, intro = '') {
    const pages = Math.max(1, Math.ceil(items.length / perPage));
    const page = Math.min(selected.page, pages);
    const start = (page - 1) * perPage;
    const slice = items.slice(start, start + perPage);
    const pager = pages > 1 ? `<nav class="pager" aria-label="Result pages">
      ${page > 1 ? `<a class="light" href="${esc(url(selected.view,{page:page-1}))}">Previous</a>` : ''}
      <span>Page ${page} of ${pages}</span>
      ${page < pages ? `<a class="light" href="${esc(url(selected.view,{page:page+1}))}">Next</a>` : ''}</nav>` : '';
    return `<div class="list-heading"><h2>${esc(title)}</h2><span class="count">${plural(items.length,label)}</span></div>
      ${intro ? `<p class="subtext">${esc(intro)}</p>` : ''}
      ${items.length ? `<div class="grid">${slice.map((item,index) => card(item,start+index)).join('')}</div>${pager}` :
        `<p class="empty">No matches for these filters. <a href="#${selected.view}">Show all ${esc(views[selected.view].toLowerCase())}</a>.</p>`}`;
  }
  function topicsPage() {
    const groups = new Map();
    for (const entry of questionList()) {
      const {question} = entry;
      const key = question.subject_id + '|' + question.topic;
      let group = groups.get(key);
      if (!group) groups.set(key,group = {subject:question.subject_id, topic:question.topic, sources:new Map(), count:0});
      group.count++;
      for (const ref of sourceLinks(entry)) if (!group.sources.has(ref.key)) group.sources.set(ref.key,ref);
    }
    const sorted = [...groups.values()].sort((a,b) => subjectLabel(a.subject).localeCompare(subjectLabel(b.subject)) || a.topic.localeCompare(b.topic));
    return listing('Topic index',sorted, group => {
      const link = url('quizzes',{subject:group.subject,topic:group.topic,q:'',page:1,paper:''});
      const sources = [...group.sources.values()].map(sourceAnchor).join(' ');
      return `<article class="card"><p class="meta">${esc(subjectLabel(group.subject))}</p><h3><a href="${esc(link)}">${esc(group.topic)}</a></h3>
        <div class="actions"><a href="${esc(link)}">Practise ${plural(group.count,'question')}</a>${sources}</div></article>`;
    },'topic');
  }
  function notesPage() {
    const needle = searchText(selected.q);
    const matches = [];
    for (const {lesson,exams} of allLessons) {
      if (selected.exam && !exams.includes(selected.exam)) continue;
      if (selected.subject && !lesson.subject_ids.includes(selected.subject)) continue;
      const titleMatches = !needle || searchText([lesson.title,...lesson.subject_ids.map(subjectLabel)].join(' ')).includes(needle);
      const blocks = lesson.sections.filter(s => titleMatches || searchText([s.title,...s.paragraphs].join(' ')).includes(needle));
      if (blocks.length) matches.push({lesson,blocks});
    }
    return listing('Lesson notes',matches,({lesson,blocks}) => {
      const heading = lesson.title.replace(/^Day\s+\d+\s*[—–:-]\s*/i,'');
      return `<article class="card"><span class="meta">Day ${lesson.day_number} · ${esc(lesson.duration_minutes)} min</span>
        <h3><a href="${esc(lessonLink(lesson))}">${esc(heading)}</a></h3><details><summary>Reading blocks (${blocks.length})</summary>
        <ul class="block-links">${blocks.map(block=>`<li><a href="${esc(lessonLink(lesson))}/section/${encodeURIComponent(block.id)}">${esc(block.title)}</a></li>`).join('')}</ul></details></article>`;
    },'lesson');
  }
  function quizField(q, index, checked, revealed) {
    const prefix = 'q-' + q.id;
    const chosen = Number.isInteger(checked);
    return `<article class="question" id="question-${esc(q.id)}" data-question="${esc(q.id)}" tabindex="-1"><fieldset><legend>${index}. ${esc(q.prompt)}</legend>
      ${q.options.map((option,i) => `<label class="choice"><input type="radio" name="${esc(prefix)}" value="${i}" ${chosen && checked === i ? 'checked' : ''}>${esc(option)}</label>`).join('')}
      </fieldset>${revealed ? answerFeedback(q,checked) : ''}</article>`;
  }
  function answerFeedback(q, value) {
    const status = !Number.isInteger(value) ? 'Unanswered' : value === q.answer_index ? 'Correct' : 'Incorrect';
    return `<div class="feedback"><strong>${status}. Answer: ${esc(q.options[q.answer_index])}</strong><p>${esc(q.explanation)}</p>${external('Read source',q.source_url)}</div>`;
  }
  function quizPage() {
    const list = questionList();
    return listing(selected.topic || 'Question bank',list, (entry,index) => {
      const q = entry.question;
      const answer = topicAnswers.get(q.id) || {};
      return `<div><div class="meta">${esc(subjectLabel(q.subject_id))} · ${esc(q.topic)}</div>
        ${quizField(q,index+1,answer.value,answer.shown)}
        <div class="actions"><button class="light" data-check="${esc(q.id)}">Check answer</button>${sourceLinks(entry).map(sourceAnchor).join(' ')}</div></div>`;
    },'question');
  }
  function pastCard(p) {
    const available = [external('Open official paper',p.paper_url), p.key_url && p.key_url !== p.paper_url ? external('Open answer key',p.key_url) : ''].filter(Boolean);
    return `<article class="card"><div class="meta">${tags([p.exam_year,p.stage,...postLabels(p.post_ids)])}</div><h3>${esc(p.title)}</h3>
      <span class="subtext">${esc(asText(p.notes))}</span><div class="actions">${available.join(' ')}</div></article>`;
  }
  function sampleCard(p) {
    const entries = p.sections.flatMap(s => s.questions);
    const href = url(selected.view,{paper:p.id,page:1});
    return `<article class="card"><div class="meta">${tags([p.stage,...postLabels(p.post_ids)])}</div><h3><a href="${esc(href)}">${esc(p.title)}</a></h3>
      <p>${p.format === 'descriptive' ? 'Descriptive writing' : 'Objective practice'} · ${plural(entries.length,'question')} · ${esc(p.minutes)} min</p>
      <div class="actions"><a href="${esc(href)}">Open sample paper</a></div></article>`;
  }
  function samplesPage(writing) {
    const sample = paperList(papers.sample_papers).filter(p => !writing || p.format === 'descriptive');
    let html = listing(writing ? 'Writing practice' : 'Original sample papers',sample,sampleCard,'paper',
      writing ? 'Write your response, then compare it with the model answer and marking points.' : 'Each practice paper includes a suggested time and worked answers.');
    if (writing) {
      const past = paperList(papers.paper_sets).filter(p => p.format === 'descriptive');
      if (past.length) html += `<div class="list-heading"><h2>Previous descriptive papers</h2></div><div class="grid">${past.map(pastCard).join('')}</div>`;
    }
    return html;
  }
  function attemptFor(p) {
    if (!attempts.has(p.id)) {
      let saved = {};
      try {saved = JSON.parse(sessionStorage.getItem('study.paper.v1.' + p.id)) || {};} catch {}
      attempts.set(p.id,{answers:new Map(Array.isArray(saved.answers) ? saved.answers : []),submitted:saved.submitted === true,
        remaining:Number.isFinite(saved.remaining) ? saved.remaining : p.minutes*60,end:Number.isFinite(saved.end) ? saved.end : 0});
    }
    return attempts.get(p.id);
  }
  function saveAttempt() {
    const a = attempts.get(currentPaper?.id);
    if (a) {
      try {sessionStorage.setItem('study.paper.v1.' + currentPaper.id,JSON.stringify({...a,answers:[...a.answers]}));} catch {}
    }
  }
  function timerSeconds(a) { return a.end ? Math.max(0,Math.ceil((a.end - Date.now())/1000)) : a.remaining; }
  function updateClock() {
    if (!timer) return;
    const seconds = timerSeconds(timer);
    const display = document.getElementById('time-left');
    if (display) display.textContent = Math.floor(seconds/60) + ':' + String(seconds%60).padStart(2,'0');
    if (!seconds && timer.end) {
      timer.end = 0;
      timer.remaining = 0;
      saveAttempt();
      clearInterval(timerTick);
      const message = document.getElementById('timer-status');
      if (message) message.textContent = 'Time is up. Your answers are ready to review.';
      const toggle = document.getElementById('toggle-timer');
      if (toggle) toggle.disabled = true;
    }
  }
  function paperPage(p) {
    currentPaper = p;
    const attempt = attemptFor(p);
    timer = attempt;
    const questions = p.sections.flatMap(s => s.questions);
    let n = 0;
    const longPaper = questions.length > 30;
    const sectionNav = longPaper ? `<nav id="paper-sections" tabindex="-1" class="actions paper-sections" aria-label="Jump to paper section">
      ${p.sections.map((s,i)=>`<button class="light" data-jump="paper-section-${i}">${esc(s.title)}</button>`).join('')}
      <button class="light" data-jump="score-paper">Go to scoring</button></nav>` : '';
    const sections = p.sections.map((s,i) => `<section><h3 id="paper-section-${i}" tabindex="-1">${esc(s.title)}</h3>${s.questions.map(q => {
      n++;
      if (Array.isArray(q.options)) return quizField(q,n,attempt.answers.get(q.id),attempt.submitted);
      return `<article class="question"><label for="write-${esc(q.id)}"><strong>${n}. ${esc(q.prompt)}</strong></label>
        <textarea id="write-${esc(q.id)}" data-write="${esc(q.id)}" rows="5" placeholder="Draft your answer here">${esc(attempt.answers.get(q.id) || '')}</textarea>
        <details><summary>Model answer and marking points</summary><p>${esc(asText(q.model_answer))}</p><ul>${(q.marking_points || []).map(m=>`<li>${esc(m)}</li>`).join('')}</ul></details></article>`;
    }).join('')}${longPaper ? '<button class="light" data-jump="paper-sections">Back to sections</button>' : ''}</section>`).join('');
    const objective = questions.filter(q => Array.isArray(q.options));
    const scores = objective.filter(q => attempt.answers.get(q.id) === q.answer_index).length;
    const blank = objective.filter(q => !attempt.answers.has(q.id)).length;
    const incorrect = objective.length - scores - blank;
    const rule = p.scoring;
    const net = rule && [rule.correct,rule.incorrect,rule.blank].every(Number.isFinite)
      ? Number((scores*rule.correct + incorrect*rule.incorrect + blank*rule.blank).toFixed(2)) : null;
    const result = attempt.submitted ? `${net === null ? '' : `Score: ${net} / ${objective.length*rule.correct} · `}${scores} correct · ${incorrect} incorrect · ${blank} unanswered` : '';
    return `<div class="reader"><a class="back" href="${esc(viewUrl(selected.view))}">← Back to ${esc(views[selected.view].toLowerCase())}</a>
      <p class="meta">${tags(['Original sample',p.stage,...postLabels(p.post_ids)])}</p><h2>${esc(p.title)}</h2><p>${esc(asText(p.instructions))}</p>
      <div class="actions">${external('Official syllabus / scheme',p.syllabus_url)}<span class="count">Answers are saved in this browser tab.</span></div>
      <div class="timer"><span>Practice timer</span><span class="clock" id="time-left" role="timer"></span><button id="toggle-timer" class="light" ${!timerSeconds(timer) ? 'disabled' : ''}>${timer.end ? 'Pause' : timer.remaining < p.minutes*60 ? 'Resume' : 'Start'}</button>
        <button id="reset-timer" class="light">Reset timer</button><span id="timer-status" role="status"></span></div>
      ${sectionNav}${sections}${objective.length ? `<div class="actions"><button class="solid" id="score-paper">Check paper</button></div><p id="paper-score" role="status">${result}</p>` : ''}</div>`;
  }
  function render() {
    if (!feed) return;
    clearInterval(timerTick);
    timer = currentPaper = null;
    selected = route();
    showFilters();
    if (selected.view === 'topics') results.innerHTML = topicsPage();
    else if (selected.view === 'notes') results.innerHTML = notesPage();
    else if (selected.view === 'quizzes') results.innerHTML = quizPage();
    else if (paperError) results.innerHTML = '<p class="empty">The paper catalog could not be loaded. <button class="light" id="retry">Try again</button></p>';
    else if (selected.paper && ['samples','writing'].includes(selected.view)) {
      const p = papers.sample_papers.find(item => item.id === selected.paper);
      results.innerHTML = p ? paperPage(p) : `<p class="empty">This sample could not be found. <a href="#samples">Browse sample papers</a>.</p>`;
    } else if (selected.view === 'previous') results.innerHTML = listing('Official previous papers',paperList(papers.paper_sets),pastCard,'paper');
    else results.innerHTML = samplesPage(selected.view === 'writing');
    if (timer) {
      updateClock();
      if (timer.end) timerTick = setInterval(updateClock,500);
    }
    if (currentPaper && selected.item && focusedEntryKey !== location.hash) {
      requestAnimationFrame(()=>{
        const target = document.getElementById('question-'+selected.item);
        if (target) {target.focus();target.scrollIntoView({block:'start'});}
      });
    }
    focusedEntryKey = location.hash;
  }
  function submitFilters() {
    const hash = url(selected.view,{exam:form.elements.exam.value, subject:form.elements.subject.value, q:form.elements.q.value.trim(), topic:'',paper:'',page:1});
    if (hash === location.hash) render(); else location.hash = hash;
  }
  form.addEventListener('submit',e => {e.preventDefault();submitFilters();});
  form.addEventListener('change',e => {if (e.target.tagName === 'SELECT') submitFilters();});
  window.addEventListener('hashchange',e => {
    render();
    if (new URL(e.oldURL).hash.split('?')[0] !== location.hash.split('?')[0]) window.scrollTo(0,0);
    else if (window.scrollY > results.offsetTop) results.scrollIntoView();
  });
  document.querySelector('.skip').addEventListener('click',e=>{e.preventDefault();results.focus();results.scrollIntoView();});
  results.addEventListener('change',e => {
    const block = e.target.closest('[data-question]');
    if (!block || e.target.type !== 'radio') return;
    const id = block.dataset.question;
    const value = Number(e.target.value);
    if (currentPaper) {
      const attempt = attemptFor(currentPaper);
      attempt.answers.set(id,value);
      if (attempt.submitted) {
        attempt.submitted = false;
        results.querySelectorAll('.feedback').forEach(node=>node.remove());
        document.getElementById('paper-score').textContent = 'Answers changed. Check the paper again for your score.';
      }
      saveAttempt();
    } else {
      topicAnswers.set(id,{value,shown:false});
      block.querySelector('.feedback')?.remove();
    }
  });
  results.addEventListener('input',e => {
    if (currentPaper && e.target.dataset.write) {
      attemptFor(currentPaper).answers.set(e.target.dataset.write,e.target.value);
      saveAttempt();
    }
  });
  results.addEventListener('click',e => {
    const button = e.target.closest('button');
    if (!button) return;
    if (button.dataset.jump) {
      const destination = document.getElementById(button.dataset.jump);
      destination?.focus();
      destination?.scrollIntoView({block:'start'});
      return;
    }
    if (button.id === 'retry') {load();return;}
    if (button.dataset.check) {
      const id = button.dataset.check;
      const q = allQuestions.find(item=>item.question.id === id)?.question;
      const block = button.parentElement.previousElementSibling;
      if (!q || !block) return;
      block.querySelector('.feedback')?.remove();
      const answer = topicAnswers.get(id);
      if (!answer) {
        block.insertAdjacentHTML('beforeend','<div class="feedback" role="status">Choose an answer first.</div>');
        block.querySelector('input')?.focus();
      } else {
        answer.shown = true;
        block.insertAdjacentHTML('beforeend',answerFeedback(q,answer.value));
        block.querySelector('.feedback').setAttribute('role','status');
      }
    } else if (currentPaper) {
      const attempt = attemptFor(currentPaper);
      if (button.id === 'score-paper') {
        attempt.submitted = true;
        saveAttempt();
        render();
        const score = document.getElementById('paper-score');
        score.tabIndex = -1;
        score.focus();
      } else if (button.id === 'toggle-timer' || button.id === 'reset-timer') {
        clearInterval(timerTick);
        if (button.id === 'reset-timer') {
          attempt.end = 0;
          attempt.remaining = currentPaper.minutes*60;
        } else if (attempt.end) {
          attempt.remaining = timerSeconds(attempt);
          attempt.end = 0;
        } else if (attempt.remaining > 0) attempt.end = Date.now()+attempt.remaining*1000;
        saveAttempt();
        const toggle = document.getElementById('toggle-timer');
        toggle.disabled = !timerSeconds(attempt);
        toggle.textContent = attempt.end ? 'Pause' : attempt.remaining < currentPaper.minutes*60 ? 'Resume' : 'Start';
        document.getElementById('timer-status').textContent = '';
        updateClock();
        if (attempt.end) timerTick = setInterval(updateClock,500);
      }
    }
  });
  async function readJson(file) {
    const response = await fetch(file, {cache: 'no-cache'});
    if (!response.ok) throw new Error('Could not load ' + file);
    return response.json();
  }
  async function load() {
    const [base,catalog] = await Promise.allSettled([readJson('content.json'),readJson('papers.json?v=20261210')]);
    if (base.status !== 'fulfilled') {
      results.innerHTML = '<p class="empty">The study content could not be loaded. <button class="light" id="retry">Try again</button></p>';return;
    }
    feed = base.value;
    papers = catalog.status === 'fulfilled' ? catalog.value : {};
    paperError = !Array.isArray(papers.paper_sets) || !Array.isArray(papers.sample_papers);
    posts = new Map(feed.posts.map(p=>[p.id,p]));
    subjects = new Map(feed.subjects.map(s=>[s.id,s]));
    buildQuestionIndex();
    render();
  }
  load();
})();
