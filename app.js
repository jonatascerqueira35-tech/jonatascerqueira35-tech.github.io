'use strict';
/* JC Currículos — SPA vanilla JS, zero dependências. */

var state = {
  config: { brand: 'JC Currículos', priceCents: 1499, prices: { basico: 999, executivo: 1499 }, paymentConfigured: false, emailConfigured: false, aiExternalConfigured: false },
  token: localStorage.getItem('jc_token') || '',
  guestToken: localStorage.getItem('jc_guest_token') || '',
  user: null,
  checkoutTimer: null
};
try { state.user = JSON.parse(localStorage.getItem('jc_user') || 'null'); } catch (e) { state.user = null; }
if (!state.token) state.user = null;

var appEl = document.getElementById('app');

/* Vitrine fora do Render: quando a página não está no domínio do Render
   (ex.: GitHub Pages), a API continua no Render e é acordada em segundo
   plano, sem o cliente ver a tela de "acordando" do plano gratuito. */
var API_BASE = (typeof window !== 'undefined' && window.JC_API_BASE)
  ? String(window.JC_API_BASE).replace(/\/$/, '')
  : ((location.hostname === 'jc-curriculos.onrender.com' ||
      location.hostname === 'localhost' || location.hostname === '127.0.0.1')
      ? '' : 'https://jc-curriculos.onrender.com');
var backendAcordandoAvisado = false;
function acordarBackend() {
  if (!API_BASE) return;
  try { fetch(API_BASE + '/api/health').catch(function () { /* silencioso */ }); } catch (e) { /* silencioso */ }
}
function avisarSeDemorar() {
  if (!API_BASE || backendAcordandoAvisado) return null;
  return setTimeout(function () {
    backendAcordandoAvisado = true;
    toast('Preparando seu ambiente… só um instante.');
  }, 4000);
}

/* ---------------- Utilidades ---------------- */
function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function priceBRL(cents) {
  var n = Number(cents);
  if (!isFinite(n)) n = 0;
  return (n / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}
function fmtDate(value) {
  if (!value) return '—';
  var d = new Date(value);
  if (isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}
function fmtDateTime(value) {
  if (!value) return '—';
  var d = new Date(value);
  if (isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }) +
    ' às ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}
function fmtMonth(value) {
  if (!value) return '';
  var m = String(value).match(/^(\d{4})-(\d{2})/);
  if (m) return m[2] + '/' + m[1];
  return String(value);
}
function asList(data, keys) {
  if (Array.isArray(data)) return data;
  if (data && typeof data === 'object') {
    for (var i = 0; i < keys.length; i++) {
      if (Array.isArray(data[keys[i]])) return data[keys[i]];
    }
  }
  return [];
}
function toast(message, type) {
  var root = document.getElementById('toast-root');
  var el = document.createElement('div');
  el.className = 'toast' + (type ? ' toast-' + type : '');
  el.textContent = message;
  root.appendChild(el);
  setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 4600);
}
function setLoading(btn, loading, loadingText) {
  if (!btn) return;
  if (loading) {
    btn.dataset.originalText = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner spinner-sm" aria-hidden="true"></span> ' + esc(loadingText || 'Aguarde…');
  } else {
    btn.disabled = false;
    if (btn.dataset.originalText) btn.innerHTML = btn.dataset.originalText;
  }
}
function stopCheckoutPolling() {
  if (state.checkoutTimer) { clearInterval(state.checkoutTimer); state.checkoutTimer = null; }
}

/* ---------------- API ---------------- */
function apiError(status, data) {
  var msg = '';
  if (data && typeof data === 'object') msg = data.error || data.message || data.detail || '';
  if (!msg) {
    if (status === 401) msg = 'Sua sessão expirou. Entre novamente.';
    else if (status === 402) msg = 'Este currículo ainda não foi liberado. Conclua o pagamento via Pix para baixar o PDF.';
    else if (status === 403) msg = 'Você não tem permissão para acessar esta área.';
    else if (status === 404) msg = 'Não encontramos o que você procura.';
    else if (status === 409) msg = 'Este currículo já está liberado.';
    else if (status === 503) msg = 'Pagamento ainda não configurado. Tente novamente em breve.';
    else msg = 'Algo deu errado. Verifique sua conexão e tente novamente.';
  }
  var err = new Error(msg);
  err.status = status;
  err.data = data;
  return err;
}
function api(path, options) {
  options = options || {};
  var headers = { 'Content-Type': 'application/json' };
  if (state.token) headers['Authorization'] = 'Bearer ' + state.token;
  if (state.guestToken) headers['X-Guest-Token'] = state.guestToken;
  var init = { method: options.method || 'GET', headers: headers };
  if (options.body !== undefined) init.body = JSON.stringify(options.body);
  var avisoTimer = avisarSeDemorar();
  return fetch(API_BASE + path, init).then(function (res) {
    if (avisoTimer) clearTimeout(avisoTimer);
    return res.text().then(function (text) {
      var data = null;
      if (text) { try { data = JSON.parse(text); } catch (e) { data = { message: text }; } }
      if (!res.ok) {
        if (res.status === 401 && state.token && path.indexOf('/api/auth/login') !== 0) {
          clearSession();
          updateHeader();
        }
        throw apiError(res.status, data);
      }
      return data;
    });
  }, function () {
    if (avisoTimer) clearTimeout(avisoTimer);
    throw apiError(0, { error: 'Sem conexão com o servidor. Verifique sua internet e tente novamente.' });
  });
}
function saveSession(token, user) {
  state.token = token || '';
  state.user = user || null;
  if (state.token) localStorage.setItem('jc_token', state.token); else localStorage.removeItem('jc_token');
  if (state.user) localStorage.setItem('jc_user', JSON.stringify(state.user)); else localStorage.removeItem('jc_user');
  updateHeader();
}
function clearSession() { saveSession('', null); }
function isAdmin() { return !!(state.user && (state.user.role === 'admin' || state.user.isAdmin)); }
/* Preço por modelo: Clássico R$ 9,99 · Executivo R$ 14,99 (servidor confirma). */
function priceCentsFor(template) {
  var prices = state.config.prices || {};
  var v = prices[normalizeTemplate(template || 'basico')];
  return (typeof v === 'number' && v > 0) ? v : (normalizeTemplate(template) === 'executivo' ? 1499 : 999);
}
function currentPrice(template) { return priceBRL(priceCentsFor(template)); }
/* Sessão de visitante sem cadastro: token anônimo no navegador. */
function ensureGuest() {
  if (state.token || state.guestToken) return Promise.resolve();
  return api('/api/guest/session', { method: 'POST', body: {} }).then(function (data) {
    if (data && data.guestToken) {
      state.guestToken = data.guestToken;
      localStorage.setItem('jc_guest_token', state.guestToken);
    }
  });
}

/* ---------------- Modal ---------------- */
function openModal(html, label) {
  closeModal();
  var root = document.getElementById('modal-root');
  root.innerHTML =
    '<div class="modal-backdrop" data-modal-backdrop>' +
      '<div class="modal" role="dialog" aria-modal="true" aria-label="' + esc(label || 'Janela') + '">' + html + '</div>' +
    '</div>';
  var backdrop = root.querySelector('[data-modal-backdrop]');
  backdrop.addEventListener('click', function (ev) { if (ev.target === backdrop) closeModal(); });
  var closeBtn = root.querySelector('[data-close-modal]');
  if (closeBtn) closeBtn.addEventListener('click', closeModal);
  var focusable = root.querySelector('.modal input, .modal textarea, .modal button:not([data-close-modal])');
  if (focusable) focusable.focus();
  return root.querySelector('.modal');
}
function closeModal() {
  stopCheckoutPolling();
  document.getElementById('modal-root').innerHTML = '';
}
document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') closeModal(); });
function modalHead(title) {
  return '<div class="modal-head"><h2>' + esc(title) + '</h2>' +
    '<button type="button" class="modal-close" data-close-modal aria-label="Fechar">×</button></div>';
}
function confirmModal(title, message, confirmLabel, danger) {
  return new Promise(function (resolve) {
    var modal = openModal(
      modalHead(title) + '<p>' + esc(message) + '</p>' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn btn-outline" data-confirm-no>Cancelar</button>' +
        '<button type="button" class="btn ' + (danger ? 'btn-danger' : 'btn-primary') + '" data-confirm-yes>' + esc(confirmLabel || 'Confirmar') + '</button>' +
      '</div>', title);
    modal.querySelector('[data-confirm-yes]').addEventListener('click', function () { closeModal(); resolve(true); });
    modal.querySelector('[data-confirm-no]').addEventListener('click', function () { closeModal(); resolve(false); });
  });
}
/* Sugestão do assistente: antes/depois, só aplica com aprovação. */
function suggestionModal(title, before, after, changes) {
  return new Promise(function (resolve) {
    var changesHtml = '';
    if (Array.isArray(changes) && changes.length) {
      changesHtml = '<div class="notice"><strong>O que mudou:</strong><ul style="margin:8px 0 0;padding-left:20px">' +
        changes.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul></div>';
    }
    var modal = openModal(
      modalHead(title) +
      '<p class="muted small">Compare os textos. Nada é aplicado sem a sua aprovação, e você pode editar a sugestão depois de aceitar. O assistente não inventa informações sobre você.</p>' +
      '<div class="suggestion-label">Texto atual</div>' +
      '<div class="suggestion-box suggestion-before">' + esc(before || '(vazio)') + '</div>' +
      '<div class="suggestion-label">Sugestão do assistente</div>' +
      '<div class="suggestion-box suggestion-after">' + esc(after || '') + '</div>' +
      changesHtml +
      '<div class="modal-actions">' +
        '<button type="button" class="btn btn-outline" data-sug-no>Recusar</button>' +
        '<button type="button" class="btn btn-primary" data-sug-yes>Aceitar sugestão</button>' +
      '</div>', title);
    modal.querySelector('[data-sug-yes]').addEventListener('click', function () { closeModal(); resolve(true); });
    modal.querySelector('[data-sug-no]').addEventListener('click', function () { closeModal(); resolve(false); });
  });
}

/* ---------------- Header ---------------- */
var WHATSAPP_URL = 'https://wa.me/5571920062681?text=Ol%C3%A1!%20Vim%20pelo%20site%20JC%20Curr%C3%ADculos%20e%20preciso%20de%20ajuda%20com%20meu%20curr%C3%ADculo.';
function updateHeader() {
  var nav = document.getElementById('main-nav');
  var route = (location.hash || '#/').split('/')[1] || '';
  function link(href, label, key) {
    return '<a href="' + href + '"' + (route === key ? ' class="active" aria-current="page"' : '') + '>' + label + '</a>';
  }
  var links =
    link('#/', 'Início', '') +
    '<a href="#modelos">Modelos</a>' +
    '<a href="' + WHATSAPP_URL + '" target="_blank" rel="noopener noreferrer">Suporte</a>' +
    '<a href="#sobre">Sobre</a>';
  if (state.token && state.user) {
    nav.innerHTML = links +
      link('#/painel', 'Meus currículos', 'painel') +
      link('#/pedidos', 'Pedidos', 'pedidos') +
      link('#/conta', 'Conta', 'conta') +
      (isAdmin() ? link('#/admin', 'Admin', 'admin') : '') +
      '<button type="button" class="nav-link" id="nav-logout">Sair</button>';
    var logout = document.getElementById('nav-logout');
    if (logout) logout.addEventListener('click', function () {
      clearSession();
      toast('Você saiu da sua conta.');
      location.hash = '#/';
    });
  } else {
    nav.innerHTML = links + link('#/entrar', 'Área do dono', 'entrar');
  }
  nav.classList.remove('open');
  var toggle = document.getElementById('nav-toggle');
  if (toggle) toggle.setAttribute('aria-expanded', 'false');
}
document.getElementById('nav-toggle').addEventListener('click', function () {
  var nav = document.getElementById('main-nav');
  var open = nav.classList.toggle('open');
  this.setAttribute('aria-expanded', open ? 'true' : 'false');
  this.setAttribute('aria-label', open ? 'Fechar menu' : 'Abrir menu');
});
document.getElementById('footer-year').textContent = new Date().getFullYear();

function emptyResumeData() {
  return {
    personal: { name: '', email: (state.user && state.user.email) || '', phone: '', city: '', state: '', linkedin: '', portfolio: '' },
    objective: '', profile: '',
    experiences: [], education: [], courses: [], skills: [], languages: [],
    firstJob: { enabled: false, courses: '', projects: '', volunteering: '', activities: '', skills: '' }
  };
}
function startCreate(btn, template) {
  setLoading(btn, true, 'Criando…');
  ensureGuest().then(function () {
    return api('/api/resumes', { method: 'POST', body: { title: 'Meu currículo', template: normalizeTemplate(template || 'basico'), data: emptyResumeData() } });
  })
    .then(function (data) {
      var resume = (data && data.resume) || data || {};
      if (resume.id) location.hash = '#/editor/' + encodeURIComponent(resume.id);
      else location.hash = state.token ? '#/painel' : '#/';
    })
    .catch(function (err) { toast(err.message, 'error'); })
    .then(function () { setLoading(btn, false); });
}
function requireLogin() {
  if (state.token) return true;
  location.hash = '#/entrar';
  return false;
}
/* Editor e painel funcionam para visitante (sessão anônima) ou logado. */
function requireActorPage() {
  if (state.token || state.guestToken) return Promise.resolve(true);
  return ensureGuest().then(function () { return true; }, function () {
    toast('Não foi possível iniciar sua sessão de visitante. Verifique a conexão.', 'error');
    return false;
  });
}
function pageLoading(text) {
  appEl.innerHTML = '<div class="container page-loading"><div class="spinner" aria-hidden="true"></div><p>' + esc(text || 'Carregando…') + '</p></div>';
}
function pageError(message, backHref, backLabel) {
  appEl.innerHTML = '<div class="container page"><div class="card empty-state">' +
    '<h3>Ops, algo deu errado</h3><p>' + esc(message) + '</p>' +
    '<a class="btn btn-primary" href="' + esc(backHref || '#/') + '">' + esc(backLabel || 'Voltar ao início') + '</a></div></div>';
}

/* ---------------- Documento do currículo (prévia) ---------------- */
var TEMPLATES = [
  { id: 'basico', name: 'Clássico', use: 'Simples e profissional, ideal para o dia a dia. Modelo tradicional, visual limpo e organizado, fácil de preencher.' },
  { id: 'executivo', name: 'Executivo', use: 'Um modelo mais completo para se destacar, com cabeçalho em destaque. Ótimo para cargos administrativos, comerciais e de liderança.' }
];
function normalizeTemplate(t) {
  t = String(t || 'basico').toLowerCase();
  if (t.indexOf('exec') === 0) return 'executivo';
  return 'basico'; // clássico/básico e legados
}
function templateName(t) {
  t = normalizeTemplate(t);
  for (var i = 0; i < TEMPLATES.length; i++) if (TEMPLATES[i].id === t) return TEMPLATES[i].name;
  return 'Executivo';
}
function normalizeData(raw) {
  var base = emptyResumeData();
  if (!raw || typeof raw !== 'object') return base;
  var p = raw.personal || {};
  ['name', 'email', 'phone', 'city', 'state', 'linkedin', 'portfolio'].forEach(function (k) {
    base.personal[k] = p[k] != null ? String(p[k]) : '';
  });
  base.objective = raw.objective != null ? String(raw.objective) : '';
  base.profile = raw.profile != null ? String(raw.profile) : '';
  ['experiences', 'education', 'courses', 'languages'].forEach(function (k) {
    base[k] = Array.isArray(raw[k]) ? raw[k].map(function (item) {
      var out = {};
      if (item && typeof item === 'object') {
        Object.keys(item).forEach(function (key) { out[key] = item[key]; });
      }
      return out;
    }) : [];
  });
  base.skills = Array.isArray(raw.skills) ? raw.skills.map(String).filter(Boolean) : [];
  var fj = raw.firstJob || {};
  base.firstJob = {
    enabled: !!fj.enabled,
    courses: fj.courses || '', projects: fj.projects || '', volunteering: fj.volunteering || '',
    activities: fj.activities || '', skills: fj.skills || ''
  };
  return base;
}
function bulletsFrom(text) {
  return String(text || '').split(/\n+/).map(function (s) { return s.replace(/^[-•*]\s*/, '').trim(); }).filter(Boolean);
}
function dateRange(start, end, current) {
  var s = fmtMonth(start);
  var e = current ? 'Atual' : fmtMonth(end);
  if (s && e) return s + ' – ' + e;
  return s || e || '';
}
function resumeSection(title, inner) {
  if (!inner) return '';
  return '<section class="r-section"><h2>' + esc(title) + '</h2>' + inner + '</section>';
}
function basicoSection(title, inner) {
  if (!inner) return '';
  return '<section class="b-section"><h2 class="b-title">' + esc(title) + '</h2>' + inner + '</section>';
}
/* Modelo Clássico (layout aprovado 2026-12-28): nome grande azul-marinho,
   cargo em preto negrito, contato em cinza separado por •, régua grossa sob
   o cabeçalho e seções com título em caixa alta azul-marinho + filete claro.
   Ordem: Perfil, Competências, Experiência, Escolaridade, Certificações. */
function buildBasicoHTML(data) {
  var p = data.personal;
  var objectiveShort = data.objective && data.objective.length <= 90 ? data.objective : '';
  var cityState = [p.city, p.state].filter(Boolean).join(' - ');
  var contact = [cityState, p.phone, p.email, p.linkedin, p.portfolio].filter(Boolean).join('  •  ');
  var html = '<article class="resume-doc tpl-basico" aria-label="Pré-visualização do currículo">' +
    '<div class="b-header">' +
      '<h1 class="b-name">' + (p.name ? esc(p.name) : '<span class="r-placeholder">Seu nome completo</span>') + '</h1>' +
      (objectiveShort ? '<p class="b-role">' + esc(objectiveShort) + '</p>' : '') +
      '<p class="b-contact">' + (contact ? esc(contact) : '<span class="r-placeholder">cidade - UF • telefone • e-mail</span>') + '</p>' +
    '</div>';

  var profile = data.profile || (objectiveShort ? '' : data.objective);
  if (profile) html += basicoSection('Perfil Profissional', '<p>' + esc(profile) + '</p>');

  var skills = data.skills.slice();
  if (data.firstJob.enabled && data.firstJob.skills) {
    String(data.firstJob.skills).split(/[,;]/).forEach(function (x) { if (x.trim()) skills.push(x.trim()); });
  }
  data.languages.filter(function (l) { return l.language; }).forEach(function (l) {
    skills.push([l.language, l.level].filter(Boolean).join(' — '));
  });
  if (skills.length) {
    html += basicoSection('Competências e Ferramentas',
      '<p class="b-skills-line">' + skills.map(esc).join(' &nbsp;•&nbsp; ') + '</p>');
  }

  var exps = data.experiences.filter(function (e) {
    return e.company || e.role || e.activities || e.responsibilities || e.results;
  });
  var expHtml = exps.map(function (e) {
    var head = [String(e.company || '').toUpperCase(), e.role].filter(Boolean).join(' | ');
    var meta = [dateRange(e.start, e.end, e.current), e.city,
      e.informal ? 'Trabalho informal/autônomo' : ''].filter(Boolean).join('  •  ');
    var desc = [];
    [e.activities, e.responsibilities, e.results].forEach(function (t) {
      String(t || '').split(/\n|;/).forEach(function (x) {
        var item = x.trim().replace(/^[-•*]\s*/, '');
        if (item) desc.push(item);
      });
    });
    return '<div class="b-item">' +
      (head ? '<p class="b-item-head">' + esc(head) + '</p>' : '') +
      (meta ? '<p class="b-item-meta">' + esc(meta) + '</p>' : '') +
      (desc.length ? '<ul class="b-bullets">' + desc.map(function (d) { return '<li>' + esc(d) + '</li>'; }).join('') + '</ul>' : '') +
      '</div>';
  }).join('');
  if (!exps.length && data.firstJob.enabled) {
    expHtml = [['Cursos', data.firstJob.courses], ['Projetos', data.firstJob.projects],
      ['Voluntariado', data.firstJob.volunteering], ['Atividades', data.firstJob.activities]]
      .filter(function (pair) { return String(pair[1] || '').trim(); })
      .map(function (pair) {
        var items = String(pair[1]).split(/\n|;/).map(function (x) { return x.trim(); }).filter(Boolean);
        return '<div class="b-item"><p class="b-item-head">' + esc(String(pair[0]).toUpperCase()) + '</p>' +
          '<ul class="b-bullets">' + items.map(function (d) { return '<li>' + esc(d) + '</li>'; }).join('') + '</ul></div>';
      }).join('');
  }
  html += basicoSection('Experiência Profissional', expHtml);

  var eduHtml = data.education.filter(function (e) { return e.level || e.institution || e.course; }).map(function (e) {
    var head = [e.level, e.course].filter(Boolean).join(' em ') || e.institution || '';
    var tail = [e.institution && e.institution !== head ? e.institution : '',
      dateRange(e.start, e.end, false), e.status].filter(Boolean).join('  •  ');
    return '<div class="b-item"><p class="b-edu-head">' + esc(head) + '</p>' +
      (tail ? '<p class="b-item-meta">' + esc(tail) + '</p>' : '') + '</div>';
  }).join('');
  html += basicoSection('Escolaridade', eduHtml);

  var courseHtml = data.courses.filter(function (c) { return c.name; }).map(function (c) {
    var hours = String(c.hours || '').trim();
    var tail = [c.institution,
      hours ? 'Carga horária: ' + (/^\d+$/.test(hours) ? hours + ' horas' : hours) : '',
      c.year, c.certification].filter(Boolean).join('  •  ');
    return '<p>' + esc(tail ? c.name + ' — ' + tail : c.name) + '</p>';
  }).join('');
  html += basicoSection('Certificações e Cursos', courseHtml);

  if (!profile && !skills.length && !expHtml && !eduHtml && !courseHtml) {
    html += '<section class="b-section"><p class="r-placeholder">Comece a preencher o formulário e veja seu currículo tomar forma aqui, em tempo real.</p></section>';
  }
  return html + '</article>';
}
function buildResumeHTML(rawData, template) {
  var data = normalizeData(rawData);
  var tpl = normalizeTemplate(template);
  if (tpl === 'basico') return buildBasicoHTML(data);
  var p = data.personal;
  var contactParts = [];
  if (p.email) contactParts.push(p.email);
  if (p.phone) contactParts.push(p.phone);
  var cityState = [p.city, p.state].filter(Boolean).join(' - ');
  if (cityState) contactParts.push(cityState);
  if (p.linkedin) contactParts.push(p.linkedin);
  if (p.portfolio) contactParts.push(p.portfolio);

  var header =
    '<div class="r-header">' +
      '<h1 class="r-name">' + (p.name ? esc(p.name) : '<span class="r-placeholder">Seu nome completo</span>') + '</h1>' +
      (data.objective ? '<p class="r-objective">' + esc(data.objective) + '</p>' : '') +
      '<p class="r-contact">' + (contactParts.length ? contactParts.map(esc).join(' &nbsp;|&nbsp; ') : '<span class="r-placeholder">e-mail | telefone | cidade - UF</span>') + '</p>' +
    '</div>';

  var body = '';
  if (data.profile) body += resumeSection('Perfil Profissional', '<p>' + esc(data.profile) + '</p>');

  var expHtml = data.experiences.filter(function (e) {
    return e.company || e.role || e.activities || e.responsibilities || e.results;
  }).map(function (e) {
    var lines = [];
    [e.activities, e.responsibilities, e.results].forEach(function (t) {
      bulletsFrom(t).forEach(function (b) { lines.push(b); });
    });
    var sub = [e.company, e.city].filter(Boolean).join(' — ');
    if (e.informal) sub += (sub ? ' ' : '') + '(trabalho informal/autônomo)';
    return '<div class="r-item">' +
      '<div class="r-item-head"><span class="r-item-title">' + esc(e.role || e.company || '') + '</span>' +
      '<span class="r-dates">' + esc(dateRange(e.start, e.end, e.current)) + '</span></div>' +
      (e.role && sub ? '<div class="r-item-sub">' + esc(sub) + '</div>' : (sub && !e.role ? '' : '')) +
      (lines.length ? '<ul>' + lines.map(function (b) { return '<li>' + esc(b) + '</li>'; }).join('') + '</ul>' : '') +
      '</div>';
  }).join('');
  body += resumeSection('Experiência Profissional', expHtml);

  if (data.firstJob.enabled) {
    var fjItems = [
      ['Cursos', data.firstJob.courses], ['Projetos acadêmicos', data.firstJob.projects],
      ['Trabalho voluntário', data.firstJob.volunteering], ['Atividades escolares', data.firstJob.activities],
      ['Habilidades práticas', data.firstJob.skills]
    ].filter(function (pair) { return String(pair[1] || '').trim(); });
    if (fjItems.length) {
      body += resumeSection('Projetos e Atividades', fjItems.map(function (pair) {
        return '<div class="r-item"><span class="r-item-title">' + esc(pair[0]) + '</span><p>' + esc(pair[1]) + '</p></div>';
      }).join(''));
    }
  }

  var eduHtml = data.education.filter(function (e) { return e.level || e.institution || e.course; }).map(function (e) {
    var title = [e.course, e.level].filter(Boolean).join(' — ') || e.institution || '';
    var sub = [e.institution, e.status].filter(Boolean).join(' · ');
    return '<div class="r-item"><div class="r-item-head"><span class="r-item-title">' + esc(title) + '</span>' +
      '<span class="r-dates">' + esc(dateRange(e.start, e.end, e.status === 'Em andamento')) + '</span></div>' +
      (sub ? '<div class="r-item-sub">' + esc(sub) + '</div>' : '') + '</div>';
  }).join('');
  body += resumeSection('Formação Acadêmica', eduHtml);

  var courseHtml = data.courses.filter(function (c) { return c.name || c.institution; }).map(function (c) {
    var details = [c.institution, c.hours ? c.hours + 'h' : '', c.year, c.certification].filter(Boolean).join(' · ');
    return '<div class="r-item"><span class="r-item-title">' + esc(c.name || c.institution) + '</span>' +
      (details ? '<div class="r-item-sub">' + esc(details) + '</div>' : '') + '</div>';
  }).join('');
  body += resumeSection('Cursos e Certificações', courseHtml);

  if (data.skills.length) {
    var skillsInner = tpl === 'ats'
      ? '<p>' + data.skills.map(esc).join(', ') + '</p>'
      : '<div class="r-skills">' + data.skills.map(function (s) { return '<span class="r-skill">' + esc(s) + '</span>'; }).join('') + '</div>';
    body += resumeSection('Competências', skillsInner);
  }

  var langHtml = data.languages.filter(function (l) { return l.language; }).map(function (l) {
    return '<div class="r-item"><span class="r-item-title">' + esc(l.language) + '</span>' +
      (l.level ? ' <span class="r-item-sub">— ' + esc(l.level) + '</span>' : '') + '</div>';
  }).join('');
  body += resumeSection('Idiomas', langHtml);

  if (!body) {
    body = '<section class="r-section"><p class="r-placeholder">Comece a preencher o formulário e veja seu currículo tomar forma aqui, em tempo real.</p></section>';
  }
  if (tpl === 'executivo') {
    return '<article class="resume-doc tpl-executivo" aria-label="Pré-visualização do currículo">' + header + '<div class="r-body">' + body + '</div></article>';
  }
  return '<article class="resume-doc tpl-' + tpl + '" aria-label="Pré-visualização do currículo">' + header + body + '</article>';
}
var EXAMPLE_DATA = {
  personal: { name: 'Maria Clara Souza', email: 'mariaclara.exemplo@email.com', phone: '(11) 90000-0000', city: 'São Paulo', state: 'SP', linkedin: '', portfolio: '' },
  objective: 'Assistente Administrativa',
  profile: 'Profissional organizada, com experiência em atendimento ao público, controle de documentos e apoio às rotinas administrativas. Facilidade com Pacote Office e trabalho em equipe.',
  experiences: [{
    company: 'Clínica Vida Plena', role: 'Recepcionista', city: 'São Paulo', start: '2022-03', end: '', current: true, informal: false,
    activities: 'Atendimento presencial e telefônico aos pacientes\nOrganização e arquivamento de prontuários e documentos',
    responsibilities: 'Agendamento de consultas e confirmação de horários', results: 'Redução das faltas com confirmação ativa dos agendamentos'
  }],
  education: [{ level: 'Ensino médio', institution: 'Escola Estadual Central', course: '', start: '2018-02', end: '2020-12', status: 'Concluído' }],
  courses: [{ name: 'Informática Básica e Pacote Office', institution: 'Curso Livre Digital', hours: '40', year: '2023', certification: 'Certificado' }],
  skills: ['Atendimento ao público', 'Organização documental', 'Pacote Office', 'Comunicação'],
  languages: [{ language: 'Inglês', level: 'Básico' }],
  firstJob: { enabled: false, courses: '', projects: '', volunteering: '', activities: '', skills: '' }
};

/* ---------------- Folha A4 na tela (210 x 297 mm) ----------------
   O documento é desenhado numa largura fixa de 794px (A4 a 96dpi) e
   escalado proporcionalmente para a largura disponível. Cada folha tem
   aspect-ratio 210/297; conteúdo que passa de uma página continua numa
   segunda folha A4, igual ao PDF. */
var A4_W = 794;
var A4_H = 1123; // 794 * 297/210
function a4PagesHTML(docHtml) {
  return '<div class="a4-pages"><div class="a4-page"><div class="a4-scale">' + docHtml + '</div></div></div>';
}
function layoutA4(container) {
  if (!container) return;
  var pagesEl = container.querySelector('.a4-pages');
  if (!pagesEl) return;
  var width = pagesEl.clientWidth || container.clientWidth;
  if (!width) return; // oculto (aba formulário no celular): layout ao exibir
  var scale = width / A4_W;
  var firstDoc = pagesEl.querySelector('.resume-doc');
  if (!firstDoc) return;
  var docHeight = Math.max(firstDoc.offsetHeight, A4_H);
  var pageCount = Math.max(1, Math.ceil((docHeight - 2) / A4_H));
  if (pagesEl.children.length !== pageCount) {
    var docHtml = firstDoc.outerHTML;
    var html = '';
    for (var i = 0; i < pageCount; i++) {
      html += '<div class="a4-page"><div class="a4-scale">' + docHtml + '</div></div>';
    }
    pagesEl.innerHTML = html;
  }
  var scales = pagesEl.querySelectorAll('.a4-scale');
  scales.forEach(function (el, i) {
    el.style.transform = 'translateY(' + (-i * A4_H * scale) + 'px) scale(' + scale + ')';
  });
}
function renderA4(container, docHtml) {
  if (!container) return;
  container.innerHTML = a4PagesHTML(docHtml);
  layoutA4(container);
}
var a4ResizeTimer = null;
window.addEventListener('resize', function () {
  clearTimeout(a4ResizeTimer);
  a4ResizeTimer = setTimeout(function () {
    document.querySelectorAll('[data-a4]').forEach(function (el) { layoutA4(el); });
  }, 120);
});

/* ---------------- Landing ---------------- */
function waIcon() {
  return '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38a9.9 9.9 0 0 0 4.79 1.22c5.46 0 9.9-4.45 9.9-9.91C21.94 6.45 17.5 2 12.04 2zm0 18.13a8.2 8.2 0 0 1-4.19-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.2 8.2 0 0 1-1.26-4.38c0-4.54 3.7-8.24 8.24-8.24 4.54 0 8.24 3.7 8.24 8.24 0 4.55-3.7 8.24-8.24 8.24zm4.52-6.16c-.25-.12-1.47-.72-1.69-.81-.23-.08-.39-.12-.56.13-.16.24-.64.8-.78.97-.14.16-.29.18-.54.06-.25-.13-1.05-.39-2-1.23-.74-.66-1.23-1.47-1.38-1.72-.14-.25-.01-.38.11-.51.11-.11.25-.29.37-.43.12-.15.16-.25.25-.41.08-.17.04-.31-.02-.43-.06-.13-.56-1.35-.77-1.85-.2-.48-.41-.42-.56-.43h-.48c-.16 0-.43.06-.66.31-.22.25-.86.85-.86 2.07 0 1.22.89 2.4 1.01 2.56.13.17 1.75 2.67 4.23 3.74.59.26 1.05.41 1.41.52.6.19 1.13.16 1.56.1.48-.07 1.47-.6 1.67-1.18.21-.58.21-1.07.15-1.18-.06-.1-.23-.16-.48-.28z"/></svg>';
}
function heroResumeMock() {
  function lines(n) {
    var out = '';
    for (var i = 0; i < n; i++) out += '<span class="mock-line' + (i === n - 1 ? ' short' : '') + '"></span>';
    return out;
  }
  return '<div class="hero-mock" aria-hidden="true">' +
    '<div class="mock-sheet mock-sheet-back">' +
      '<div class="mock-bar"></div>' + lines(6) +
    '</div>' +
    '<div class="mock-sheet mock-sheet-front">' +
      '<div class="mock-head"><span class="mock-avatar"></span>' +
        '<span class="mock-head-text"><strong>Seu Nome Aqui</strong><small>Cargo Pretendido</small></span></div>' +
      '<div class="mock-cols"><div class="mock-col">' +
        '<h4>Contato</h4>' + lines(3) +
        '<h4>Experiência Profissional</h4>' + lines(4) +
        '<h4>Formação</h4>' + lines(2) +
      '</div><div class="mock-col">' +
        '<h4>Objetivo</h4>' + lines(4) +
      '</div></div>' +
    '</div>' +
  '</div>';
}
function modelCard(tplId, title, subtitle, checks) {
  return '<div class="card model-card">' +
    '<div class="mini-preview" data-a4 aria-hidden="true">' + a4PagesHTML(buildResumeHTML(EXAMPLE_DATA, tplId)) + '</div>' +
    '<div class="model-card-body">' +
      '<h3>' + esc(title) + '</h3>' +
      '<p class="model-sub">' + esc(subtitle) + '</p>' +
      '<div class="model-price">' + esc(currentPrice(tplId)) + ' <small>pagamento único via Pix</small></div>' +
      '<ul class="check-list">' + checks.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul>' +
      '<div class="model-actions">' +
        '<button type="button" class="btn btn-model" data-view-model data-template="' + tplId + '">VER MODELO</button>' +
        '<button type="button" class="btn btn-outline" data-create data-template="' + tplId + '">Começar a preencher</button>' +
      '</div>' +
    '</div></div>';
}
function openModelPreview(tplId) {
  var modal = openModal(
    modalHead('Currículo ' + templateName(tplId) + ' — ' + currentPrice(tplId)) +
    '<p class="muted">Prévia do modelo em folha A4, com dados fictícios. Preencher é grátis e sem cadastro; você só paga para liberar o PDF.</p>' +
    '<div class="model-modal-preview" data-a4>' + a4PagesHTML(buildResumeHTML(EXAMPLE_DATA, tplId)) + '</div>' +
    '<div class="modal-actions">' +
      '<button type="button" class="btn btn-outline" data-close-modal>Voltar</button>' +
      '<button type="button" class="btn btn-primary" data-create data-template="' + tplId + '">Começar a preencher — grátis</button>' +
    '</div>', 'Modelo ' + templateName(tplId));
  modal.querySelector('[data-close-modal]').addEventListener('click', closeModal);
  var createBtn = modal.querySelector('[data-create]');
  createBtn.addEventListener('click', function () { startCreate(createBtn, tplId); });
  layoutA4(modal.querySelector('[data-a4]'));
}
function renderLanding() {
  var priceClassico = currentPrice('basico');
  var priceExecutivo = currentPrice('executivo');
  var steps = [
    ['Escolha o modelo', 'Clássico ou Executivo. Sem cadastro: você entra e já começa a preencher.'],
    ['Preencha as 8 etapas', 'Dados, objetivo, perfil, experiências, formação, cursos, competências e idiomas — com salvamento automático.'],
    ['Revise com o assistente', 'Peça sugestões de texto e um diagnóstico de qualidade para não esquecer nada importante.'],
    ['Libere o PDF com Pix', 'Pague uma única vez pelo modelo escolhido, baixe o PDF na hora e receba também por e-mail.']
  ];
  var why = [
    ['<path d="M13 2 4.5 13.5H11L9.5 22 19 10h-6.5z"/>', 'Criação Rápida', 'Em poucos minutos'],
    ['<path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', 'Prévia em Tempo Real', 'Veja como fica'],
    ['<path d="M12 3v12m0 0 4.5-4.5M12 15 7.5 10.5M4 19h16"/>', 'PDF Pronto', 'Para enviar'],
    ['<path d="M4 13a8 8 0 0 1 16 0"/><rect x="2.5" y="13" width="4" height="6" rx="1.6"/><rect x="17.5" y="13" width="4" height="6" rx="1.6"/><path d="M19.5 19a3 3 0 0 1-3 3h-3"/>', 'Suporte pelo WhatsApp', 'Tire suas dúvidas']
  ];
  var faqs = [
    ['Quanto custa?', 'Preencher seu currículo é grátis! Você só paga para liberar o PDF: modelo Clássico por ' + priceClassico + ' ou Executivo por ' + priceExecutivo + ', em pagamento único via Pix. Sem mensalidade e sem planos.'],
    ['Como funciona o pagamento via Pix?', 'Ao finalizar, você recebe um QR Code e um código Pix copia e cola. Assim que o pagamento é confirmado pelo sistema, o PDF é liberado automaticamente para download e enviado para o seu e-mail.'],
    ['Preciso me cadastrar ou pagar para testar?', 'Não. Sem cadastro e sem senha: você escolhe o modelo, preenche todas as etapas, usa o assistente de redação, vê o currículo sendo construído em tempo real e roda o diagnóstico de qualidade sem pagar nada. O pagamento só é necessário no final, para liberar o download do PDF.'],
    ['Estou buscando meu primeiro emprego. Serve para mim?', 'Sim. Há uma seção própria para cursos, projetos acadêmicos, voluntariado, atividades escolares, habilidades práticas e experiências informais — sem inventar experiência que você não tem.'],
    ['O currículo garante que vou passar nas triagens?', 'Não fazemos essa promessa — ninguém pode garantir. Os modelos Clássico e Executivo organizam suas informações de forma clara e profissional, mas não garantem entrevista, aprovação ou contratação.'],
    ['Quais dados vocês coletam? E a LGPD?', 'Coletamos apenas o necessário: o conteúdo que você escreve no currículo e, no pagamento, seu nome e e-mail para gerar o Pix e enviar o PDF. Não pedimos CPF, RG, endereço, data de nascimento, estado civil nem foto. Veja a Política de Privacidade para detalhes.'],
    ['Recebo o currículo por e-mail?', 'Sim. Após a confirmação do pagamento, além de baixar o PDF direto na plataforma, você recebe o arquivo no e-mail informado.'],
    ['Posso editar depois de pagar?', 'Sim. Seu currículo fica salvo neste navegador e você pode editar o conteúdo e baixar o PDF novamente. Se criar um currículo novo, ele é um documento separado.']
  ];

  appEl.innerHTML =
  '<section class="hero"><div class="container hero-grid">' +
    '<div>' +
      '<span class="eyebrow hero-eyebrow">Crie seu currículo em minutos</span>' +
      '<h1>Seu próximo emprego começa com um <span class="hero-accent">bom currículo.</span></h1>' +
      '<p class="hero-sub">Crie seu currículo profissional de maneira simples, rápida e prática. Escolha seu modelo e acompanhe a construção do documento em tempo real.</p>' +
      '<p class="hero-free"><strong>Preencher seu currículo é grátis!</strong> Modelos a partir de ' + esc(priceClassico) + '.</p>' +
      '<div class="hero-cta-row">' +
        '<button type="button" class="btn btn-hero" data-create data-template="basico">CRIAR MEU CURRÍCULO</button>' +
        '<a class="btn btn-hero-ghost" href="#modelos">Ver os modelos</a>' +
      '</div>' +
      '<div class="hero-points"><span>Sem cadastro</span><span>Grátis para preencher</span><span>Sem mensalidade</span><span>Modelos a partir de ' + esc(priceClassico) + '</span></div>' +
    '</div>' +
    heroResumeMock() +
  '</div></section>' +

  '<section class="section models-section" id="modelos"><div class="container">' +
    '<div class="grid cols-2 model-grid">' +
      modelCard('basico', 'Currículo Clássico', 'Simples e profissional, ideal para o dia a dia.',
        ['Modelo tradicional', 'Visual limpo e organizado', 'Fácil de preencher']) +
      modelCard('executivo', 'Currículo Executivo', 'Um modelo mais completo para se destacar.',
        ['Design moderno', 'Informações bem organizadas', 'Visual profissional']) +
    '</div>' +
    '<p class="models-note">São somente dois modelos: Clássico e Executivo — você pode trocar a qualquer momento no editor. Prévias em folha A4, com dados fictícios.</p>' +
  '</div></section>' +

  '<section class="section why-section" id="sobre"><div class="container">' +
    '<h2 class="why-title">Por que escolher o JC Currículos?</h2>' +
    '<div class="why-grid">' + why.map(function (w) {
      return '<div class="why-item">' +
        '<svg class="why-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + w[0] + '</svg>' +
        '<h3>' + esc(w[1]) + '</h3><p>' + esc(w[2]) + '</p></div>';
    }).join('') + '</div>' +
  '</div></section>' +

  '<section class="section section-alt"><div class="container">' +
    '<div class="section-head"><span class="eyebrow">Como funciona</span><h2>Em 4 passos simples</h2></div>' +
    '<div class="grid cols-4">' + steps.map(function (s, i) {
      return '<div class="card step-card"><div class="step-num" aria-hidden="true">' + (i + 1) + '</div><h3>' + esc(s[0]) + '</h3><p>' + esc(s[1]) + '</p></div>';
    }).join('') + '</div>' +
  '</div></section>' +

  '<section class="section"><div class="container">' +
    '<div class="section-head"><span class="eyebrow">Assistente de redação</span><h2>Veja o assistente em ação</h2>' +
    '<p>Ele reescreve o que você já fez com linguagem profissional — sem inventar cargos, empresas ou resultados. Toda sugestão é editável e só entra no currículo se você aceitar.</p></div>' +
    '<div class="card demo-box">' +
      '<div class="demo-col"><h3>Como você escreve</h3>' +
        '<div class="field"><label for="demo-input">Descreva uma atividade sua</label>' +
        '<textarea id="demo-input" maxlength="600">Trabalhava na recepção, atendia pessoas e organizava documentos.</textarea></div>' +
        '<button type="button" class="btn btn-primary btn-block" id="demo-btn">Melhorar com o assistente</button>' +
        '<p class="hint small muted" style="margin-top:10px">A demonstração usa o assistente de verdade, sem cadastro.</p>' +
      '</div>' +
      '<div class="demo-col"><h3>Como fica no currículo</h3>' +
        '<div class="demo-after" id="demo-output"><span class="demo-empty">Clique em “Melhorar com o assistente” para ver a sugestão aqui.</span></div>' +
        '<p class="hint small muted" style="margin-top:10px" id="demo-note"></p>' +
      '</div>' +
    '</div>' +
  '</div></section>' +

  '<section class="section section-alt"><div class="container">' +
    '<div class="section-head"><span class="eyebrow">Preço transparente</span><h2>Preencher é grátis. Sem planos, sem pegadinha.</h2></div>' +
    '<div class="card price-card">' +
      '<span class="badge">Pagamento único via Pix</span>' +
      '<h3 style="margin-top:14px;letter-spacing:1px">CURRÍCULO PROFISSIONAL</h3>' +
      '<div class="price-tag"><small>a partir de</small> ' + esc(priceClassico) + '</div>' +
      '<p class="muted">Clássico ' + esc(priceClassico) + ' · Executivo ' + esc(priceExecutivo) + ' · sem mensalidade</p>' +
      '<ul class="price-list">' +
        '<li>Preencher, editar e ver o documento em tempo real: <strong>grátis, sem cadastro</strong></li>' +
        '<li>Assistente de redação e diagnóstico: <strong>grátis</strong></li>' +
        '<li>Somente 2 modelos: Clássico e Executivo</li>' +
        '<li>PDF A4 liberado após confirmação do Pix</li>' +
        '<li>Envio do PDF também por e-mail</li>' +
        '<li>Edite depois e baixe novamente</li>' +
      '</ul>' +
      '<button type="button" class="btn btn-primary btn-block" data-create data-template="basico">CRIAR MEU CURRÍCULO</button>' +
      '<p class="small muted" style="margin:14px 0 0">Você só paga quando estiver tudo pronto, para liberar o PDF.</p>' +
    '</div>' +
  '</div></section>' +

  '<section class="section"><div class="container">' +
    '<div class="section-head"><span class="eyebrow">Perguntas frequentes</span><h2>Dúvidas comuns</h2></div>' +
    '<div class="faq-list">' + faqs.map(function (f, i) {
      return '<div class="faq-item"><button type="button" class="faq-q" aria-expanded="false" aria-controls="faq-a-' + i + '">' +
        '<span>' + esc(f[0]) + '</span><span class="faq-arrow" aria-hidden="true">▾</span></button>' +
        '<div class="faq-a" id="faq-a-' + i + '"><p>' + esc(f[1]) + '</p></div></div>';
    }).join('') + '</div>' +
  '</div></section>' +

  '<section class="section wa-section"><div class="container">' +
    '<div class="wa-banner">' +
      '<span class="wa-banner-icon">' + waIcon() + '</span>' +
      '<div class="wa-banner-text"><h2>Precisa de ajuda?</h2><p>Fale com nosso suporte pelo WhatsApp.</p></div>' +
      '<a class="btn btn-wa" href="' + WHATSAPP_URL + '" target="_blank" rel="noopener noreferrer">Abrir WhatsApp <span aria-hidden="true">&gt;</span></a>' +
    '</div>' +
  '</div></section>';

  appEl.querySelectorAll('[data-create]').forEach(function (btn) {
    btn.addEventListener('click', function () { startCreate(btn, btn.getAttribute('data-template')); });
  });
  appEl.querySelectorAll('[data-view-model]').forEach(function (btn) {
    btn.addEventListener('click', function () { openModelPreview(btn.getAttribute('data-template')); });
  });
  appEl.querySelectorAll('[data-a4]').forEach(function (el) { layoutA4(el); });
  appEl.querySelectorAll('.faq-q').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var item = btn.parentElement;
      var open = item.classList.toggle('open');
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  });
  var demoBtn = document.getElementById('demo-btn');
  demoBtn.addEventListener('click', function () {
    var text = document.getElementById('demo-input').value.trim();
    var out = document.getElementById('demo-output');
    var note = document.getElementById('demo-note');
    if (!text) { toast('Escreva um texto para testar o assistente.', 'error'); return; }
    setLoading(demoBtn, true, 'Melhorando…');
    ensureGuest().then(function () {
      return api('/api/ai/improve', { method: 'POST', body: { text: text, context: 'experiencia' } });
    })
        .then(function (data) {
          out.textContent = (data && data.suggestion) || text;
          note.textContent = 'Sugestão gerada pelo assistente. No editor, você compara antes/depois e aceita, recusa ou edita — nada é inventado.';
        })
        .catch(function (err) { toast(err.message, 'error'); })
        .then(function () { setLoading(demoBtn, false); });
  });
}

/* ---------------- Autenticação ---------------- */
function authShell(title, subtitle, formHtml, altHtml) {
  appEl.innerHTML = '<div class="container page"><div class="page-narrow"><div class="card auth-card">' +
    '<h1>' + esc(title) + '</h1><p class="muted">' + esc(subtitle) + '</p>' +
    '<div id="auth-feedback" aria-live="polite"></div>' + formHtml +
    (altHtml ? '<p class="auth-alt">' + altHtml + '</p>' : '') +
    '</div></div></div>';
}
function authFeedback(message, success) {
  var el = document.getElementById('auth-feedback');
  if (el) el.innerHTML = '<div class="' + (success ? 'form-success' : 'form-error') + '" role="alert">' + esc(message) + '</div>';
}
function renderLogin() {
  if (state.token) { location.hash = '#/painel'; return; }
  authShell('Área do dono', 'Acesso restrito ao dono da JC Currículos. Cliente não precisa de conta: é só escolher o modelo e preencher.',
    '<form id="login-form" novalidate>' +
      '<div class="field"><label for="login-email">E-mail</label><input type="email" id="login-email" autocomplete="email" required placeholder="voce@email.com"></div>' +
      '<div class="field"><label for="login-password">Senha</label><input type="password" id="login-password" autocomplete="current-password" required placeholder="Sua senha"></div>' +
      '<button type="submit" class="btn btn-primary btn-block" id="login-btn">Entrar</button>' +
    '</form>',
    '<a href="#/recuperar">Esqueci minha senha</a>');
  document.getElementById('login-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var email = document.getElementById('login-email').value.trim();
    var password = document.getElementById('login-password').value;
    if (!email || !password) { authFeedback('Preencha e-mail e senha.'); return; }
    var btn = document.getElementById('login-btn');
    setLoading(btn, true, 'Entrando…');
    api('/api/auth/login', { method: 'POST', body: { email: email, password: password } })
      .then(function (data) {
        saveSession(data.token, data.user);
        toast('Bem-vindo(a) de volta!', 'success');
        location.hash = (data.user && (data.user.role === 'admin' || data.user.isAdmin)) ? '#/admin' : '#/painel';
      })
      .catch(function (err) { authFeedback(err.message); setLoading(btn, false); });
  });
}
function renderRegister() {
  if (state.token) { location.hash = '#/painel'; return; }
  authShell('Criar conta grátis', 'Preencha e pré-visualize seu currículo sem pagar nada. Só pedimos nome, e-mail e senha.',
    '<form id="register-form" novalidate>' +
      '<div class="field"><label for="reg-name">Nome completo</label><input type="text" id="reg-name" autocomplete="name" required placeholder="Seu nome"></div>' +
      '<div class="field"><label for="reg-email">E-mail</label><input type="email" id="reg-email" autocomplete="email" required placeholder="voce@email.com"></div>' +
      '<div class="field"><label for="reg-password">Senha</label><input type="password" id="reg-password" autocomplete="new-password" required minlength="6" placeholder="Mínimo de 6 caracteres"><p class="hint">Use uma senha que você não usa em outros sites importantes.</p></div>' +
      '<button type="submit" class="btn btn-primary btn-block" id="reg-btn">Criar minha conta</button>' +
      '<p class="small muted center" style="margin-top:14px">Ao criar a conta, você concorda com os <a href="#/termos">Termos de uso</a> e a <a href="#/privacidade">Política de privacidade</a>.</p>' +
    '</form>',
    'Já tem conta? <a href="#/entrar">Entrar</a>');
  document.getElementById('register-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var name = document.getElementById('reg-name').value.trim();
    var email = document.getElementById('reg-email').value.trim();
    var password = document.getElementById('reg-password').value;
    if (!name || !email || !password) { authFeedback('Preencha nome, e-mail e senha.'); return; }
    if (password.length < 6) { authFeedback('A senha precisa ter pelo menos 6 caracteres.'); return; }
    var btn = document.getElementById('reg-btn');
    setLoading(btn, true, 'Criando conta…');
    api('/api/auth/register', { method: 'POST', body: { name: name, email: email, password: password } })
      .then(function (data) {
        if (data && data.token) {
          saveSession(data.token, data.user);
          toast('Conta criada! Vamos montar seu currículo.', 'success');
          location.hash = '#/painel';
        } else {
          authFeedback('Conta criada! Agora entre com seu e-mail e senha.', true);
          setTimeout(function () { location.hash = '#/entrar'; }, 900);
        }
      })
      .catch(function (err) { authFeedback(err.message); setLoading(btn, false); });
  });
}
function renderForgot() {
  authShell('Recuperar senha', 'Informe seu e-mail e enviaremos um link para você criar uma nova senha.',
    '<form id="forgot-form" novalidate>' +
      '<div class="field"><label for="forgot-email">E-mail cadastrado</label><input type="email" id="forgot-email" autocomplete="email" required placeholder="voce@email.com"></div>' +
      '<button type="submit" class="btn btn-primary btn-block" id="forgot-btn">Enviar link de recuperação</button>' +
    '</form>',
    'Lembrou a senha? <a href="#/entrar">Entrar</a>');
  document.getElementById('forgot-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var email = document.getElementById('forgot-email').value.trim();
    if (!email) { authFeedback('Informe seu e-mail.'); return; }
    var btn = document.getElementById('forgot-btn');
    setLoading(btn, true, 'Enviando…');
    api('/api/auth/forgot', { method: 'POST', body: { email: email } })
      .then(function () {
        authFeedback('Se este e-mail estiver cadastrado, você receberá um link de recuperação em instantes. Verifique também a caixa de spam.', true);
        setLoading(btn, false);
      })
      .catch(function (err) { authFeedback(err.message); setLoading(btn, false); });
  });
}
function renderReset(token) {
  authShell('Criar nova senha', 'Defina uma nova senha para a sua conta.',
    '<form id="reset-form" novalidate>' +
      '<div class="field"><label for="reset-password">Nova senha</label><input type="password" id="reset-password" autocomplete="new-password" required minlength="6" placeholder="Mínimo de 6 caracteres"></div>' +
      '<div class="field"><label for="reset-password2">Repita a nova senha</label><input type="password" id="reset-password2" autocomplete="new-password" required placeholder="Digite a senha novamente"></div>' +
      '<button type="submit" class="btn btn-primary btn-block" id="reset-btn">Salvar nova senha</button>' +
    '</form>',
    '<a href="#/entrar">Voltar para entrar</a>');
  if (!token) { authFeedback('Link de recuperação inválido. Solicite um novo link.'); return; }
  document.getElementById('reset-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var p1 = document.getElementById('reset-password').value;
    var p2 = document.getElementById('reset-password2').value;
    if (p1.length < 6) { authFeedback('A senha precisa ter pelo menos 6 caracteres.'); return; }
    if (p1 !== p2) { authFeedback('As senhas não conferem. Digite a mesma senha nos dois campos.'); return; }
    var btn = document.getElementById('reset-btn');
    setLoading(btn, true, 'Salvando…');
    api('/api/auth/reset', { method: 'POST', body: { token: token, password: p1 } })
      .then(function () {
        authFeedback('Senha alterada com sucesso! Redirecionando para entrar…', true);
        setTimeout(function () { location.hash = '#/entrar'; }, 1000);
      })
      .catch(function (err) { authFeedback(err.message); setLoading(btn, false); });
  });
}

/* ---------------- Download do PDF / Checkout Pix ---------------- */
function downloadPDF(resumeId, btn, template) {
  setLoading(btn, true, 'Preparando PDF…');
  var headers = {};
  if (state.token) headers['Authorization'] = 'Bearer ' + state.token;
  if (state.guestToken) headers['X-Guest-Token'] = state.guestToken;
  fetch(API_BASE + '/api/resumes/' + encodeURIComponent(resumeId) + '/pdf', { headers: headers })
    .then(function (res) {
      if (!res.ok) {
        return res.text().then(function (text) {
          var data = null;
          try { data = JSON.parse(text); } catch (e) { /* sem corpo JSON */ }
          throw apiError(res.status, data);
        });
      }
      return res.blob();
    })
    .then(function (blob) {
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'curriculo-jc.pdf';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      toast('PDF baixado com sucesso!', 'success');
    })
    .catch(function (err) {
      if (err.status === 402) {
        var modal = openModal(
          modalHead('Currículo ainda não liberado') +
          '<p>Preencher é grátis. Para baixar o PDF, libere seu currículo com um pagamento único de <strong>' + esc(currentPrice(template)) + '</strong> via Pix — sem mensalidade e sem cadastro.</p>' +
          '<div class="modal-actions">' +
            '<button type="button" class="btn btn-outline" data-close-modal>Agora não</button>' +
            '<button type="button" class="btn btn-primary" data-go-checkout>LIBERAR POR ' + esc(currentPrice(template)) + '</button>' +
          '</div>', 'Currículo ainda não liberado');
        modal.querySelector('[data-go-checkout]').addEventListener('click', function () { openCheckout(resumeId, { template: template }); });
      } else {
        toast(err.message, 'error');
      }
    })
    .then(function () { setLoading(btn, false); });
}
function orderStatusLabel(status) {
  var map = {
    approved: 'Aprovado', paid: 'Aprovado', confirmed: 'Aprovado',
    pending: 'Aguardando pagamento', created: 'Aguardando pagamento', in_process: 'Em análise',
    rejected: 'Recusado', cancelled: 'Cancelado', canceled: 'Cancelado', expired: 'Expirado', refunded: 'Reembolsado'
  };
  return map[String(status || '').toLowerCase()] || (status ? String(status) : '—');
}
function isApproved(status) {
  return ['approved', 'paid', 'confirmed'].indexOf(String(status || '').toLowerCase()) !== -1;
}
function openCheckout(resumeId, opts) {
  opts = opts || {};
  var template = opts.template || (typeof editor !== 'undefined' && editor && editor.id === resumeId ? editor.template : 'basico');
  var payerName = opts.name || (typeof editor !== 'undefined' && editor && editor.id === resumeId ? editor.data.personal.name : '') || (state.user && state.user.name) || '';
  var payerEmail = opts.email || (typeof editor !== 'undefined' && editor && editor.id === resumeId ? editor.data.personal.email : '') || (state.user && state.user.email) || '';
  if (!opts.confirmed) {
    var formModal = openModal(
      modalHead('Liberar meu currículo — ' + currentPrice(template)) +
      '<p class="muted">Sem cadastro: confira seu nome e o e-mail que vai receber o PDF. Pode ser diferente do e-mail que aparece no currículo.</p>' +
      '<div class="field"><label for="payer-name">Seu nome</label>' +
      '<input class="input" id="payer-name" type="text" autocomplete="name" value="' + esc(payerName) + '"></div>' +
      '<div class="field"><label for="payer-email">E-mail para receber o PDF</label>' +
      '<input class="input" id="payer-email" type="email" autocomplete="email" placeholder="voce@email.com" value="' + esc(payerEmail) + '"></div>' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn btn-outline" data-close-modal>Agora não</button>' +
        '<button type="button" class="btn btn-primary" data-payer-go>Gerar Pix de ' + esc(currentPrice(template)) + '</button>' +
      '</div>', 'Liberar meu currículo');
    formModal.querySelector('[data-close-modal]').addEventListener('click', closeModal);
    formModal.querySelector('[data-payer-go]').addEventListener('click', function () {
      var name = formModal.querySelector('#payer-name').value.trim();
      var email = formModal.querySelector('#payer-email').value.trim();
      if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        toast('Informe seu nome e um e-mail válido.', 'error');
        return;
      }
      openCheckout(resumeId, { template: template, name: name, email: email, confirmed: true });
    });
    return;
  }
  var modal = openModal(
    modalHead('Liberar meu currículo') +
    '<div class="page-loading" style="padding:26px 0"><div class="spinner" aria-hidden="true"></div><p>Gerando seu pagamento Pix de ' + esc(currentPrice(template)) + '…</p></div>',
    'Liberar meu currículo');
  ensureGuest().then(function () {
    return api('/api/orders', { method: 'POST', body: { resumeId: resumeId, payer: { name: payerName, email: payerEmail } } });
  })
    .then(function (data) {
      var order = (data && data.order) || data || {};
      renderCheckoutOrder(modal, resumeId, order);
    })
    .catch(function (err) {
      if (err.status === 409) {
        renderCheckoutSuccess(modal, resumeId, true);
      } else if (err.status === 503) {
        modal.innerHTML = modalHead('Pagamento ainda não configurado') +
          '<div class="notice notice-warn">O pagamento via Pix ainda não está configurado nesta plataforma. Seu currículo está salvo e você pode continuar editando e pré-visualizando grátis. Tente liberar novamente em breve.</div>' +
          '<div class="modal-actions"><button type="button" class="btn btn-primary" data-close-modal>Entendi</button></div>';
        modal.querySelector('[data-close-modal]').addEventListener('click', closeModal);
      } else {
        modal.innerHTML = modalHead('Não foi possível gerar o pagamento') +
          '<div class="form-error">' + esc(err.message) + '</div>' +
          '<div class="modal-actions"><button type="button" class="btn btn-outline" data-close-modal>Fechar</button>' +
          '<button type="button" class="btn btn-primary" data-retry>Tentar novamente</button></div>';
        modal.querySelector('[data-close-modal]').addEventListener('click', closeModal);
        modal.querySelector('[data-retry]').addEventListener('click', function () { openCheckout(resumeId, opts); });
      }
    });
}
function renderCheckoutSuccess(modal, resumeId, already) {
  stopCheckoutPolling();
  modal.innerHTML = modalHead('Currículo liberado!') +
    '<div class="success-box"><div class="success-icon" aria-hidden="true">✓</div>' +
    '<h3>' + (already ? 'Este currículo já estava liberado.' : 'Pagamento confirmado!') + '</h3>' +
    '<p class="muted">Seu PDF está liberado para download' +
    (state.user && state.user.email ? ' e também foi enviado para <strong>' + esc(state.user.email) + '</strong>' : ' e também foi enviado para o e-mail informado') +
    '. Você pode editar o currículo depois e baixar novamente.</p></div>' +
    '<div class="modal-actions">' +
      '<button type="button" class="btn btn-outline" data-close-modal>Fechar</button>' +
      '<button type="button" class="btn btn-success" data-download>Baixar PDF</button>' +
    '</div>';
  modal.querySelector('[data-close-modal]').addEventListener('click', function () { closeModal(); route(); });
  modal.querySelector('[data-download]').addEventListener('click', function () { downloadPDF(resumeId, this); });
}
function renderCheckoutOrder(modal, resumeId, order) {
  if (isApproved(order.status)) { renderCheckoutSuccess(modal, resumeId, false); return; }
  var qrSrc = '';
  if (order.qrCodeBase64) {
    qrSrc = String(order.qrCodeBase64);
    if (qrSrc.indexOf('data:') !== 0) qrSrc = 'data:image/png;base64,' + qrSrc;
  }
  modal.innerHTML = modalHead('Pague com Pix — ' + priceBRL(order.amountCents != null ? order.amountCents : priceCentsFor(order.template))) +
    '<p class="muted">Escaneie o QR Code com o aplicativo do seu banco ou use o código copia e cola. A liberação acontece automaticamente após a confirmação do pagamento.</p>' +
    (qrSrc ? '<div class="checkout-qr"><img src="' + esc(qrSrc) + '" alt="QR Code Pix para pagamento"></div>' : '') +
    (order.qrCode ?
      '<div class="field"><label for="pix-code">Código Pix copia e cola</label>' +
      '<div class="pix-code-row"><input class="input" id="pix-code" type="text" readonly value="' + esc(order.qrCode) + '">' +
      '<button type="button" class="btn btn-primary" data-copy-pix>Copiar código</button></div></div>' : '') +
    (order.ticketUrl ? '<p class="center"><a href="' + esc(order.ticketUrl) + '" target="_blank" rel="noopener noreferrer">Abrir página de pagamento</a></p>' : '') +
    '<div class="waiting-box"><span class="spinner spinner-sm" aria-hidden="true"></span><span data-order-status>Aguardando pagamento… assim que o Pix for confirmado, esta tela atualiza sozinha.</span></div>' +
    '<div class="modal-actions"><button type="button" class="btn btn-outline" data-close-modal>Fechar e pagar depois</button></div>';
  modal.querySelector('[data-close-modal]').addEventListener('click', closeModal);
  var copyBtn = modal.querySelector('[data-copy-pix]');
  if (copyBtn) copyBtn.addEventListener('click', function () {
    var input = modal.querySelector('#pix-code');
    function done() { toast('Código Pix copiado!', 'success'); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(input.value).then(done, function () { input.select(); document.execCommand('copy'); done(); });
    } else { input.select(); document.execCommand('copy'); done(); }
  });
  if (!order.id) return;
  stopCheckoutPolling();
  state.checkoutTimer = setInterval(function () {
    api('/api/orders/' + encodeURIComponent(order.id))
      .then(function (data) {
        var current = (data && data.order) || data || {};
        if (isApproved(current.status)) {
          renderCheckoutSuccess(modal, resumeId, false);
        } else if (['rejected', 'cancelled', 'canceled', 'expired'].indexOf(String(current.status || '').toLowerCase()) !== -1) {
          stopCheckoutPolling();
          var box = modal.querySelector('[data-order-status]');
          if (box) box.textContent = 'Este pagamento foi ' + orderStatusLabel(current.status).toLowerCase() + '. Feche e tente liberar novamente para gerar um novo Pix.';
        }
      })
      .catch(function () { /* mantém aguardando; próxima verificação em 4s */ });
  }, 4000);
}

/* ---------------- Painel / Pedidos / Conta ---------------- */
function resumeUnlocked(r) {
  if (!r) return false;
  if (r.unlocked || r.released || r.paid || r.isUnlocked) return true;
  return ['unlocked', 'released', 'approved', 'paid', 'liberado'].indexOf(String(r.status || '').toLowerCase()) !== -1;
}
function renderPanel() {
  pageLoading('Carregando seus currículos…');
  requireActorPage().then(function (ok) {
    if (!ok) { pageError('Não foi possível carregar.', '#/', 'Voltar ao início'); return; }
    return api('/api/resumes').then(function (data) {
    var resumes = asList(data, ['resumes', 'items', 'data']);
    var firstName = state.user && state.user.name ? String(state.user.name).split(' ')[0] : '';
    var cards = resumes.map(function (r) {
      var unlocked = resumeUnlocked(r);
      return '<article class="card resume-card">' +
        '<h3>' + esc(r.title || 'Meu currículo') + '</h3>' +
        '<div class="resume-meta"><span class="badge">Modelo ' + esc(templateName(r.template)) + '</span>' +
        (unlocked ? '<span class="badge badge-green">Liberado</span>' : '<span class="badge badge-amber">Pendente</span>') +
        '<span>Atualizado em ' + esc(fmtDateTime(r.updatedAt || r.updated_at || r.createdAt)) + '</span></div>' +
        '<div class="card-actions">' +
          '<a class="btn btn-primary btn-sm" href="#/editor/' + encodeURIComponent(r.id) + '">Editar</a>' +
          '<button type="button" class="btn btn-outline btn-sm" data-download="' + esc(r.id) + '">Baixar PDF</button>' +
          '<button type="button" class="btn btn-outline btn-sm" data-duplicate="' + esc(r.id) + '">Duplicar</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-delete="' + esc(r.id) + '" data-title="' + esc(r.title || 'Meu currículo') + '">Excluir</button>' +
        '</div></article>';
    }).join('');
    appEl.innerHTML = '<div class="container page">' +
      '<div class="page-head"><div><h1>Meus currículos</h1>' +
      (firstName ? '<p class="muted" style="margin:0">Olá, ' + esc(firstName) + '! Preencher e pré-visualizar é grátis.</p>' : '') +
      '</div><div class="spacer"></div>' +
      '<button type="button" class="btn btn-primary" data-create>+ Criar novo currículo</button></div>' +
      (resumes.length
        ? '<div class="grid cols-2">' + cards + '</div>'
        : '<div class="card empty-state"><h3>Você ainda não tem currículos</h3>' +
          '<p>Crie o primeiro agora: são 8 etapas guiadas, com assistente de redação e pré-visualização em tempo real — tudo grátis até liberar o PDF.</p>' +
          '<button type="button" class="btn btn-primary" data-create>CRIAR MEU CURRÍCULO</button></div>') +
      '</div>';
    appEl.querySelectorAll('[data-create]').forEach(function (btn) {
      btn.addEventListener('click', function () { startCreate(btn); });
    });
    appEl.querySelectorAll('[data-download]').forEach(function (btn) {
      btn.addEventListener('click', function () { downloadPDF(btn.getAttribute('data-download'), btn); });
    });
    appEl.querySelectorAll('[data-duplicate]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setLoading(btn, true, 'Duplicando…');
        api('/api/resumes/' + encodeURIComponent(btn.getAttribute('data-duplicate')) + '/duplicate', { method: 'POST', body: {} })
          .then(function () { toast('Currículo duplicado.', 'success'); renderPanel(); })
          .catch(function (err) { toast(err.message, 'error'); setLoading(btn, false); });
      });
    });
    appEl.querySelectorAll('[data-delete]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        confirmModal('Excluir currículo',
          'Tem certeza que deseja excluir "' + btn.getAttribute('data-title') + '"? Esta ação não pode ser desfeita.',
          'Excluir', true).then(function (yes) {
          if (!yes) return;
          api('/api/resumes/' + encodeURIComponent(btn.getAttribute('data-delete')), { method: 'DELETE' })
            .then(function () { toast('Currículo excluído.', 'success'); renderPanel(); })
            .catch(function (err) { toast(err.message, 'error'); });
        });
      });
    });
  }).catch(function (err) { pageError(err.message, '#/painel', 'Tentar novamente'); });
  });
}
function renderOrders() {
  pageLoading('Carregando seus pedidos…');
  requireActorPage().then(function (ok) {
    if (!ok) { pageError('Não foi possível carregar.', '#/', 'Voltar ao início'); return; }
    return api('/api/orders').then(function (data) {
    var orders = asList(data, ['orders', 'items', 'data']);
    var rows = orders.map(function (o) {
      var approved = isApproved(o.status);
      return '<tr><td>' + esc(fmtDateTime(o.createdAt || o.created_at)) + '</td>' +
        '<td>' + esc(o.resumeTitle || o.title || (o.resumeId ? 'Currículo' : '—')) + '</td>' +
        '<td>' + esc(priceBRL(o.amountCents != null ? o.amountCents : o.amount)) + '</td>' +
        '<td><span class="badge ' + (approved ? 'badge-green' : 'badge-amber') + '">' + esc(orderStatusLabel(o.status)) + '</span></td>' +
        '<td>' + (approved && o.resumeId ? '<button type="button" class="btn btn-outline btn-sm" data-download="' + esc(o.resumeId) + '">Baixar PDF</button>' : '—') + '</td></tr>';
    }).join('');
    appEl.innerHTML = '<div class="container page">' +
      '<div class="page-head"><h1>Meus pedidos</h1></div>' +
      (orders.length
        ? '<div class="table-wrap"><table class="data-table"><thead><tr><th>Data</th><th>Currículo</th><th>Valor</th><th>Status</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : '<div class="card empty-state"><h3>Nenhum pedido ainda</h3><p>Quando você liberar um currículo via Pix, o histórico aparece aqui.</p><a class="btn btn-primary" href="#/painel">Ir para meus currículos</a></div>') +
      '</div>';
    appEl.querySelectorAll('[data-download]').forEach(function (btn) {
      btn.addEventListener('click', function () { downloadPDF(btn.getAttribute('data-download'), btn); });
    });
  }).catch(function (err) { pageError(err.message, '#/pedidos', 'Tentar novamente'); });
  });
}
function renderAccount() {
  if (!requireLogin()) return;
  pageLoading('Carregando sua conta…');
  api('/api/auth/me').then(function (data) {
    var user = (data && data.user) || data || state.user || {};
    if (user && user.email) { state.user = Object.assign({}, state.user, user); localStorage.setItem('jc_user', JSON.stringify(state.user)); }
    appEl.innerHTML = '<div class="container page"><div class="page-narrow" style="max-width:640px">' +
      '<div class="page-head"><h1>Minha conta</h1></div>' +
      '<div class="card" style="margin-bottom:18px"><h3>Dados da conta</h3>' +
        '<p><strong>Nome:</strong> ' + esc(user.name || '—') + '</p>' +
        '<p><strong>E-mail:</strong> ' + esc(user.email || '—') + '</p>' +
        (user.createdAt ? '<p><strong>Conta criada em:</strong> ' + esc(fmtDate(user.createdAt)) + '</p>' : '') +
        '<p class="muted small">Coletamos apenas o necessário para o serviço funcionar. Não pedimos CPF, RG, endereço, data de nascimento, estado civil nem foto. Saiba mais na <a href="#/privacidade">Política de privacidade</a>.</p>' +
        '<div class="card-actions"><a class="btn btn-outline" href="#/painel">Meus currículos</a>' +
        '<button type="button" class="btn btn-ghost" id="account-logout">Sair da conta</button></div>' +
      '</div>' +
      '<div class="card danger-zone"><h3>Excluir minha conta</h3>' +
        '<p class="muted">Conforme a LGPD, você pode excluir sua conta e seus dados pessoais. A exclusão é permanente: seus currículos e o acesso aos PDFs liberados serão removidos e não poderão ser recuperados.</p>' +
        '<div id="delete-feedback" aria-live="polite"></div>' +
        '<form id="delete-form" novalidate>' +
          '<div class="field"><label for="delete-password">Confirme sua senha</label><input type="password" id="delete-password" autocomplete="current-password" required placeholder="Sua senha atual"></div>' +
          '<label class="check-row"><input type="checkbox" id="delete-confirm"> <span>Entendo que a exclusão é permanente e quero apagar minha conta e meus dados.</span></label>' +
          '<button type="submit" class="btn btn-danger btn-block" id="delete-btn">Excluir minha conta definitivamente</button>' +
        '</form></div>' +
      '</div></div>';
    document.getElementById('account-logout').addEventListener('click', function () {
      clearSession(); toast('Você saiu da sua conta.'); location.hash = '#/';
    });
    document.getElementById('delete-form').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var password = document.getElementById('delete-password').value;
      var confirmed = document.getElementById('delete-confirm').checked;
      var feedback = document.getElementById('delete-feedback');
      if (!password) { feedback.innerHTML = '<div class="form-error">Informe sua senha para confirmar.</div>'; return; }
      if (!confirmed) { feedback.innerHTML = '<div class="form-error">Marque a confirmação para continuar.</div>'; return; }
      confirmModal('Excluir conta definitivamente',
        'Esta ação apaga sua conta, seus currículos e seus dados pessoais, sem possibilidade de recuperação. Deseja continuar?',
        'Sim, excluir tudo', true).then(function (yes) {
        if (!yes) return;
        var btn = document.getElementById('delete-btn');
        setLoading(btn, true, 'Excluindo…');
        api('/api/account', { method: 'DELETE', body: { password: password } })
          .then(function () {
            clearSession();
            toast('Sua conta e seus dados foram excluídos.', 'success');
            location.hash = '#/';
          })
          .catch(function (err) {
            feedback.innerHTML = '<div class="form-error">' + esc(err.message) + '</div>';
            setLoading(btn, false);
          });
      });
    });
  }).catch(function (err) { pageError(err.message, '#/conta', 'Tentar novamente'); });
}

/* ---------------- Editor / Construtor ---------------- */
var editor = null;
var UFS = ['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];
var OBJECTIVE_SUGGESTIONS = ['Assistente administrativo','Auxiliar administrativo','Recepcionista','Atendente','Operador de caixa','Auxiliar de logística','Vendedor','Técnico','Analista','Primeiro emprego'];
var SKILL_SUGGESTIONS = ['Pacote Office','Excel','Atendimento ao público','Organização documental','Gestão administrativa','Comunicação','Trabalho em equipe','Sistemas de gestão'];
var STEPS = [
  { n: 1, label: 'Dados pessoais' }, { n: 2, label: 'Objetivo' }, { n: 3, label: 'Perfil' },
  { n: 4, label: 'Experiência' }, { n: 5, label: 'Formação' }, { n: 6, label: 'Cursos' },
  { n: 7, label: 'Competências' }, { n: 8, label: 'Idiomas' }
];
function setPath(obj, path, value) {
  var parts = path.split('.');
  var cur = obj;
  for (var i = 0; i < parts.length - 1; i++) cur = cur[parts[i]];
  cur[parts[parts.length - 1]] = value;
}
function getPath(obj, path) {
  return path.split('.').reduce(function (cur, part) { return cur == null ? cur : cur[part]; }, obj);
}
function fieldHtml(label, bind, value, opts) {
  opts = opts || {};
  var id = 'f-' + bind.replace(/[^a-z0-9]+/gi, '-');
  var attrs = ' id="' + id + '" data-bind="' + esc(bind) + '"' +
    (opts.placeholder ? ' placeholder="' + esc(opts.placeholder) + '"' : '') +
    (opts.autocomplete ? ' autocomplete="' + esc(opts.autocomplete) + '"' : '') +
    (opts.maxlength ? ' maxlength="' + opts.maxlength + '"' : '');
  var control;
  if (opts.textarea) {
    control = '<textarea' + attrs + ' rows="' + (opts.rows || 4) + '">' + esc(value || '') + '</textarea>';
  } else if (opts.options) {
    control = '<select' + attrs + '><option value="">Selecione…</option>' + opts.options.map(function (o) {
      return '<option value="' + esc(o) + '"' + (String(value || '') === o ? ' selected' : '') + '>' + esc(o) + '</option>';
    }).join('') + '</select>';
  } else {
    var v = opts.type === 'month' ? String(value || '').slice(0, 7) : (value || '');
    control = '<input type="' + (opts.type || 'text') + '"' + attrs + ' value="' + esc(v) + '">';
  }
  return '<div class="field"><label for="' + id + '">' + esc(label) + '</label>' + control +
    (opts.hint ? '<p class="hint">' + esc(opts.hint) + '</p>' : '') + '</div>';
}
function listFieldHtml(label, list, index, field, value, opts) {
  opts = opts || {};
  var id = 'f-' + list + '-' + index + '-' + field;
  var attrs = ' id="' + id + '" data-list="' + esc(list) + '" data-index="' + index + '" data-field="' + esc(field) + '"' +
    (opts.placeholder ? ' placeholder="' + esc(opts.placeholder) + '"' : '');
  var control;
  if (opts.textarea) {
    control = '<textarea' + attrs + ' rows="' + (opts.rows || 3) + '">' + esc(value || '') + '</textarea>';
  } else if (opts.options) {
    control = '<select' + attrs + '><option value="">Selecione…</option>' + opts.options.map(function (o) {
      return '<option value="' + esc(o) + '"' + (String(value || '') === o ? ' selected' : '') + '>' + esc(o) + '</option>';
    }).join('') + '</select>';
  } else {
    var v = opts.type === 'month' ? String(value || '').slice(0, 7) : (value || '');
    control = '<input type="' + (opts.type || 'text') + '"' + attrs + ' value="' + esc(v) + '"' + (opts.disabled ? ' disabled' : '') + '>';
  }
  return '<div class="field"><label for="' + id + '">' + esc(label) + '</label>' + control +
    (opts.hint ? '<p class="hint">' + esc(opts.hint) + '</p>' : '') + '</div>';
}
function checkHtml(label, attrs, checked) {
  return '<label class="check-row"><input type="checkbox" ' + attrs + (checked ? ' checked' : '') + '> <span>' + esc(label) + '</span></label>';
}
function stepDone(n) {
  if (!editor) return false;
  var d = editor.data;
  switch (n) {
    case 1: return !!(d.personal.name && d.personal.email);
    case 2: return !!d.objective.trim();
    case 3: return !!d.profile.trim();
    case 4: return d.experiences.length > 0 || d.firstJob.enabled;
    case 5: return d.education.length > 0;
    case 6: return d.courses.length > 0;
    case 7: return d.skills.length > 0;
    case 8: return d.languages.length > 0;
    default: return false;
  }
}
function renderEditor(id) {
  pageLoading('Abrindo seu currículo…');
  requireActorPage().then(function (ok) {
    if (!ok) { pageError('Não foi possível abrir o editor.', '#/', 'Voltar ao início'); return null; }
    return api('/api/resumes/' + encodeURIComponent(id));
  }).then(function (data) {
    if (!data) return;
    var resume = (data && data.resume) || data || {};
    editor = {
      id: resume.id || id,
      title: resume.title || 'Meu currículo',
      template: normalizeTemplate(resume.template),
      data: normalizeData(resume.data || resume.content || {}),
      step: 1,
      saveTimer: null,
      unlocked: resumeUnlocked(resume)
    };
    if (!editor.data.personal.email && state.user && state.user.email) editor.data.personal.email = state.user.email;
    if (!editor.data.personal.name && state.user && state.user.name) editor.data.personal.name = state.user.name;

    appEl.innerHTML = '<div class="container editor-page">' +
      '<p style="margin-bottom:12px"><a href="#/painel">← Meus currículos</a></p>' +
      '<div class="editor-topbar">' +
        '<div class="editor-title-row">' +
          '<label class="sr-only" for="editor-title" style="position:absolute;left:-9999px">Título do currículo</label>' +
          '<input class="editor-title-input" id="editor-title" type="text" maxlength="80" value="' + esc(editor.title) + '" aria-label="Título do currículo">' +
          '<span class="save-indicator" id="save-indicator" aria-live="polite">Salvamento automático ativado</span>' +
          (editor.unlocked ? '<span class="badge badge-green">Liberado</span>' : '<span class="badge badge-amber">Pendente</span>') +
        '</div>' +
        '<div class="template-selector" role="group" aria-label="Modelo do currículo"><span class="ts-label">Modelo:</span>' +
          TEMPLATES.map(function (t) {
            return '<button type="button" class="template-opt' + (editor.template === t.id ? ' selected' : '') + '" data-template="' + t.id + '" aria-pressed="' + (editor.template === t.id) + '">' + esc(t.name) + '</button>';
          }).join('') +
        '</div>' +
        '<div class="editor-actions">' +
          '<button type="button" class="btn btn-outline" id="btn-diagnostic">Diagnóstico de qualidade</button>' +
          (editor.unlocked
            ? '<button type="button" class="btn btn-success" id="btn-download-top">Baixar PDF</button>'
            : '<button type="button" class="btn btn-primary" id="btn-finalize">LIBERAR MEU CURRÍCULO — ' + esc(currentPrice(editor.template)) + '</button>') +
        '</div>' +
      '</div>' +
      '<nav class="steps-nav" id="steps-nav" aria-label="Etapas do currículo"></nav>' +
      '<div class="editor-tabs" role="tablist" aria-label="Alternar entre formulário e prévia">' +
        '<button type="button" role="tab" aria-selected="true" class="active" data-tab="form">Formulário</button>' +
        '<button type="button" role="tab" aria-selected="false" data-tab="preview">Ver documento A4</button>' +
      '</div>' +
      '<div class="editor-layout" id="editor-layout">' +
        '<section class="editor-form-panel" id="editor-form" aria-label="Formulário do currículo"></section>' +
        '<section class="editor-preview-panel" aria-label="Pré-visualização do currículo">' +
          '<div class="preview-label"><span>Seu currículo em tempo real</span><span class="badge" id="preview-template-name">Modelo ' + esc(templateName(editor.template)) + '</span></div>' +
          '<div id="editor-preview" data-a4></div>' +
          '<p class="small muted" style="margin-top:10px">Folha A4 (210 × 297 mm), igual ao PDF final. Atualiza a cada tecla, grátis e sem cadastro.</p>' +
        '</section>' +
      '</div></div>';

    document.getElementById('editor-title').addEventListener('input', function () {
      editor.title = this.value;
      scheduleSave();
    });
    appEl.querySelectorAll('[data-template]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        editor.template = btn.getAttribute('data-template');
        appEl.querySelectorAll('[data-template]').forEach(function (b) {
          var selected = b === btn;
          b.classList.toggle('selected', selected);
          b.setAttribute('aria-pressed', selected ? 'true' : 'false');
        });
        document.getElementById('preview-template-name').textContent = 'Modelo ' + templateName(editor.template);
        var finalize = document.getElementById('btn-finalize');
        if (finalize) finalize.textContent = 'LIBERAR MEU CURRÍCULO — ' + currentPrice(editor.template);
        updatePreview();
        renderStep();
        scheduleSave();
      });
    });
    document.getElementById('btn-diagnostic').addEventListener('click', function () { runDiagnostic(this); });
    var finalizeBtn = document.getElementById('btn-finalize');
    if (finalizeBtn) finalizeBtn.addEventListener('click', function () {
      saveNow().then(function () { openCheckout(editor.id, { template: editor.template }); }, function () { openCheckout(editor.id, { template: editor.template }); });
    });
    var downloadBtn = document.getElementById('btn-download-top');
    if (downloadBtn) downloadBtn.addEventListener('click', function () { downloadPDF(editor.id, this, editor.template); });
    appEl.querySelectorAll('[data-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var tab = btn.getAttribute('data-tab');
        appEl.querySelectorAll('[data-tab]').forEach(function (b) {
          b.classList.toggle('active', b === btn);
          b.setAttribute('aria-selected', b === btn ? 'true' : 'false');
        });
        document.getElementById('editor-layout').classList.toggle('show-preview', tab === 'preview');
        if (tab === 'preview') layoutA4(document.getElementById('editor-preview'));
      });
    });
    renderStepsNav();
    renderStep();
    updatePreview();
  }).catch(function (err) { pageError(err.message, '#/', 'Voltar ao início'); });
}
function renderStepsNav() {
  var nav = document.getElementById('steps-nav');
  if (!nav || !editor) return;
  nav.innerHTML = STEPS.map(function (s) {
    var done = stepDone(s.n);
    return '<button type="button" class="step-btn' + (editor.step === s.n ? ' active' : '') + (done ? ' done' : '') + '" data-step="' + s.n + '"' +
      (editor.step === s.n ? ' aria-current="step"' : '') + '>' +
      '<span class="step-dot" aria-hidden="true">' + (done && editor.step !== s.n ? '✓' : s.n) + '</span>' + esc(s.label) + '</button>';
  }).join('');
  nav.querySelectorAll('[data-step]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      editor.step = Number(btn.getAttribute('data-step'));
      renderStepsNav();
      renderStep();
      var form = document.getElementById('editor-form');
      if (form) form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
}
function updatePreview() {
  var el = document.getElementById('editor-preview');
  if (el && editor) renderA4(el, buildResumeHTML(editor.data, editor.template));
}
function setSaveIndicator(text, cls) {
  var el = document.getElementById('save-indicator');
  if (el) { el.textContent = text; el.className = 'save-indicator' + (cls ? ' ' + cls : ''); }
}
function scheduleSave() {
  if (!editor) return;
  setSaveIndicator('Alterações pendentes…', 'saving');
  clearTimeout(editor.saveTimer);
  editor.saveTimer = setTimeout(function () { saveNow(); }, 1200);
}
function saveNow() {
  if (!editor) return Promise.resolve();
  clearTimeout(editor.saveTimer);
  setSaveIndicator('Salvando…', 'saving');
  var payload = { title: editor.title, template: editor.template, data: editor.data };
  return api('/api/resumes/' + encodeURIComponent(editor.id), { method: 'PUT', body: payload })
    .then(function () {
      var now = new Date();
      var hh = String(now.getHours()).padStart(2, '0');
      var mm = String(now.getMinutes()).padStart(2, '0');
      setSaveIndicator('Salvo às ' + hh + ':' + mm, 'saved');
      renderStepsNav();
    })
    .catch(function (err) {
      setSaveIndicator('Erro ao salvar — verifique a conexão', 'error');
      throw err;
    });
}
function onEditorChange() {
  updatePreview();
  scheduleSave();
}

function stepFooter() {
  var prev = editor.step > 1 ? '<button type="button" class="btn btn-outline" data-step-nav="-1">← Etapa anterior</button>' : '';
  var next = editor.step < 8 ? '<button type="button" class="btn btn-primary" data-step-nav="1">Próxima etapa →</button>' : '';
  var finish = editor.step === 8
    ? (editor.unlocked
        ? '<button type="button" class="btn btn-success" data-finish-download>Baixar PDF</button>'
        : '<button type="button" class="btn btn-primary" data-finish-checkout>LIBERAR MEU CURRÍCULO — ' + esc(currentPrice(editor.template)) + '</button>')
    : '';
  return '<div class="step-footer">' + prev + next + finish + '</div>';
}
function renderStep() {
  var form = document.getElementById('editor-form');
  if (!form || !editor) return;
  var d = editor.data;
  var html = '';

  if (editor.step === 1) {
    html = '<h2>1. Dados pessoais</h2><p class="step-intro">Só o essencial para o recrutador falar com você. Não pedimos CPF, RG, endereço, data de nascimento, estado civil nem foto.</p>' +
      fieldHtml('Nome completo', 'personal.name', d.personal.name, { autocomplete: 'name', placeholder: 'Ex.: Maria Clara Souza' }) +
      '<div class="form-grid two">' +
        fieldHtml('E-mail', 'personal.email', d.personal.email, { type: 'email', autocomplete: 'email', placeholder: 'voce@email.com' }) +
        fieldHtml('Telefone / WhatsApp', 'personal.phone', d.personal.phone, { type: 'tel', autocomplete: 'tel', placeholder: '(11) 90000-0000' }) +
      '</div>' +
      '<div class="form-grid two">' +
        fieldHtml('Cidade', 'personal.city', d.personal.city, { placeholder: 'Ex.: São Paulo' }) +
        fieldHtml('Estado (UF)', 'personal.state', d.personal.state, { options: UFS }) +
      '</div>' +
      fieldHtml('LinkedIn (opcional)', 'personal.linkedin', d.personal.linkedin, { placeholder: 'linkedin.com/in/seu-nome' }) +
      fieldHtml('Portfólio (opcional)', 'personal.portfolio', d.personal.portfolio, { placeholder: 'Link do seu portfólio, se tiver' });
  }

  if (editor.step === 2) {
    html = '<h2>2. Objetivo profissional</h2><p class="step-intro">O cargo ou área que você procura. Toque em uma sugestão ou escreva o seu.</p>' +
      '<div class="chips" role="group" aria-label="Sugestões de objetivo">' +
        OBJECTIVE_SUGGESTIONS.map(function (o) {
          return '<button type="button" class="chip chip-suggest" data-objective-chip="' + esc(o) + '">' + esc(o) + '</button>';
        }).join('') + '</div>' +
      fieldHtml('Seu objetivo', 'objective', d.objective, { placeholder: 'Ex.: Assistente Administrativo', maxlength: 80 }) +
      '<div class="ai-row"><button type="button" class="btn btn-ai" data-ai="objective">✎ Sugerir com assistente</button></div>' +
      '<div id="ai-objective-result"></div>';
  }

  if (editor.step === 3) {
    html = '<h2>3. Perfil profissional</h2><p class="step-intro">Um resumo curto de quem você é profissionalmente: sua experiência, suas forças e o que você busca. Sem inventar — o assistente trabalha só com o que você já preencheu.</p>' +
      fieldHtml('Seu perfil', 'profile', d.profile, { textarea: true, rows: 6, placeholder: 'Ex.: Profissional organizada, com experiência em atendimento ao público e rotinas administrativas…' }) +
      '<div class="ai-row">' +
        '<button type="button" class="btn btn-ai" data-ai="profile">✎ Gerar sugestão do assistente</button>' +
        '<button type="button" class="btn btn-ai" data-ai="improve-profile">✎ Melhorar texto</button>' +
      '</div>';
  }

  if (editor.step === 4) {
    html = '<h2>4. Experiência profissional</h2>' +
      '<div class="support-note"><strong>Experiência informal também conta.</strong> Trabalhou por conta própria, ajudou em negócio da família, fez bicos ou prestou serviços sem registro? Inclua aqui e marque a opção correspondente — isso mostra sua trajetória de verdade.</div>' +
      d.experiences.map(function (e, i) {
        return '<div class="dynamic-item"><div class="dynamic-item-head"><h3>Experiência ' + (i + 1) + '</h3>' +
          '<button type="button" class="btn-remove" data-remove-list="experiences" data-index="' + i + '">Remover</button></div>' +
          '<div class="form-grid two">' +
            listFieldHtml('Empresa / local', 'experiences', i, 'company', e.company, { placeholder: 'Ex.: Clínica Vida Plena' }) +
            listFieldHtml('Cargo', 'experiences', i, 'role', e.role, { placeholder: 'Ex.: Recepcionista' }) +
          '</div>' +
          listFieldHtml('Cidade', 'experiences', i, 'city', e.city, { placeholder: 'Ex.: São Paulo' }) +
          '<div class="form-grid two">' +
            listFieldHtml('Início (mês/ano)', 'experiences', i, 'start', e.start, { type: 'month' }) +
            listFieldHtml('Término (mês/ano)', 'experiences', i, 'end', e.end, { type: 'month', disabled: !!e.current }) +
          '</div>' +
          checkHtml('Trabalho atualmente aqui', 'data-list="experiences" data-index="' + i + '" data-field="current"', e.current) +
          checkHtml('Trabalho informal / autônomo / sem registro', 'data-list="experiences" data-index="' + i + '" data-field="informal"', e.informal) +
          listFieldHtml('Atividades (uma por linha)', 'experiences', i, 'activities', e.activities, { textarea: true, rows: 3, placeholder: 'Ex.: Atendimento ao público\nOrganização de documentos' }) +
          '<div class="ai-row"><button type="button" class="btn btn-ai" data-ai="improve-activities" data-index="' + i + '">✎ Melhorar atividades com assistente</button></div>' +
          listFieldHtml('Responsabilidades (opcional, uma por linha)', 'experiences', i, 'responsibilities', e.responsibilities, { textarea: true, rows: 2 }) +
          listFieldHtml('Resultados (opcional, uma por linha)', 'experiences', i, 'results', e.results, { textarea: true, rows: 2, placeholder: 'Só resultados reais que você alcançou' }) +
          '</div>';
      }).join('') +
      '<button type="button" class="btn-add" data-add-list="experiences">+ Adicionar experiência</button>' +
      '<div class="first-job-box"><h3>Primeiro emprego?</h3>' +
        '<p class="muted">Sem experiência formal ainda? Ative esta seção e conte o que você já fez: cursos, projetos acadêmicos, voluntariado, atividades escolares, habilidades práticas e experiências informais. Nada de inventar experiência — sua trajetória real já tem valor.</p>' +
        checkHtml('Quero incluir a seção de projetos e atividades (primeiro emprego)', 'data-bind-check="firstJob.enabled"', d.firstJob.enabled) +
        (d.firstJob.enabled ?
          fieldHtml('Cursos que você fez', 'firstJob.courses', d.firstJob.courses, { textarea: true, rows: 2, placeholder: 'Ex.: Curso de informática básica (40h), curso de atendimento…' }) +
          fieldHtml('Projetos acadêmicos', 'firstJob.projects', d.firstJob.projects, { textarea: true, rows: 2, placeholder: 'Ex.: Projeto de feira de ciências, trabalho em grupo…' }) +
          fieldHtml('Trabalho voluntário', 'firstJob.volunteering', d.firstJob.volunteering, { textarea: true, rows: 2, placeholder: 'Ex.: Ajuda na organização de eventos da comunidade…' }) +
          fieldHtml('Atividades escolares', 'firstJob.activities', d.firstJob.activities, { textarea: true, rows: 2, placeholder: 'Ex.: Representante de turma, grêmio estudantil, esportes…' }) +
          fieldHtml('Habilidades práticas e experiências informais', 'firstJob.skills', d.firstJob.skills, { textarea: true, rows: 2, placeholder: 'Ex.: Ajudo no comércio da família atendendo clientes e controlando o caixa…' })
        : '') +
      '</div>';
  }

  if (editor.step === 5) {
    var levels = ['Ensino fundamental', 'Ensino médio', 'Ensino técnico', 'Ensino superior', 'Pós-graduação'];
    var statuses = ['Concluído', 'Em andamento', 'Interrompido'];
    html = '<h2>5. Formação acadêmica</h2><p class="step-intro">Sua escolaridade e cursos de formação. Se ainda está estudando, marque “Em andamento”.</p>' +
      d.education.map(function (e, i) {
        return '<div class="dynamic-item"><div class="dynamic-item-head"><h3>Formação ' + (i + 1) + '</h3>' +
          '<button type="button" class="btn-remove" data-remove-list="education" data-index="' + i + '">Remover</button></div>' +
          listFieldHtml('Nível', 'education', i, 'level', e.level, { options: levels }) +
          '<div class="form-grid two">' +
            listFieldHtml('Instituição', 'education', i, 'institution', e.institution, { placeholder: 'Ex.: Escola Estadual Central' }) +
            listFieldHtml('Curso (se houver)', 'education', i, 'course', e.course, { placeholder: 'Ex.: Administração' }) +
          '</div>' +
          '<div class="form-grid two">' +
            listFieldHtml('Início (mês/ano)', 'education', i, 'start', e.start, { type: 'month' }) +
            listFieldHtml('Término (mês/ano)', 'education', i, 'end', e.end, { type: 'month' }) +
          '</div>' +
          listFieldHtml('Status', 'education', i, 'status', e.status, { options: statuses }) +
          '</div>';
      }).join('') +
      '<button type="button" class="btn-add" data-add-list="education">+ Adicionar formação</button>';
  }

  if (editor.step === 6) {
    html = '<h2>6. Cursos e certificações</h2><p class="step-intro">Cursos livres, profissionalizantes e certificados que você realmente concluiu.</p>' +
      d.courses.map(function (c, i) {
        return '<div class="dynamic-item"><div class="dynamic-item-head"><h3>Curso ' + (i + 1) + '</h3>' +
          '<button type="button" class="btn-remove" data-remove-list="courses" data-index="' + i + '">Remover</button></div>' +
          listFieldHtml('Nome do curso', 'courses', i, 'name', c.name, { placeholder: 'Ex.: Excel Básico' }) +
          listFieldHtml('Instituição', 'courses', i, 'institution', c.institution, { placeholder: 'Ex.: SENAI, escola online…' }) +
          '<div class="form-grid three">' +
            listFieldHtml('Carga horária (h)', 'courses', i, 'hours', c.hours, { type: 'number', placeholder: '40' }) +
            listFieldHtml('Ano', 'courses', i, 'year', c.year, { placeholder: '2024' }) +
            listFieldHtml('Certificação', 'courses', i, 'certification', c.certification, { placeholder: 'Ex.: Certificado' }) +
          '</div></div>';
      }).join('') +
      '<button type="button" class="btn-add" data-add-list="courses">+ Adicionar curso</button>';
  }

  if (editor.step === 7) {
    var available = SKILL_SUGGESTIONS.filter(function (s) {
      return d.skills.map(function (x) { return x.toLowerCase(); }).indexOf(s.toLowerCase()) === -1;
    });
    html = '<h2>7. Competências</h2><p class="step-intro">Habilidades que você realmente possui. Toque nas sugestões rápidas ou adicione as suas.</p>' +
      '<h3 style="font-size:1rem">Suas competências</h3>' +
      (d.skills.length
        ? '<div class="chips">' + d.skills.map(function (s, i) {
            return '<span class="chip">' + esc(s) + '<button type="button" data-remove-skill="' + i + '" aria-label="Remover ' + esc(s) + '">×</button></span>';
          }).join('') + '</div>'
        : '<p class="muted small">Nenhuma competência adicionada ainda.</p>') +
      '<div class="field"><label for="skill-input">Adicionar competência personalizada</label>' +
      '<div class="inline-add"><input class="input" id="skill-input" type="text" maxlength="60" placeholder="Ex.: Controle de estoque">' +
      '<button type="button" class="btn btn-primary" id="skill-add-btn">Adicionar</button></div></div>' +
      (available.length ? '<h3 style="font-size:1rem">Sugestões rápidas</h3><div class="chips">' +
        available.map(function (s) { return '<button type="button" class="chip chip-suggest" data-add-skill="' + esc(s) + '">+ ' + esc(s) + '</button>'; }).join('') + '</div>' : '') +
      '<div class="ai-row" style="margin-top:18px"><button type="button" class="btn btn-ai" data-ai="skills">✎ Sugerir a partir das minhas experiências</button></div>' +
      '<div id="ai-skills-result"></div>';
  }

  if (editor.step === 8) {
    var langLevels = ['Básico', 'Intermediário', 'Avançado', 'Fluente', 'Nativo'];
    html = '<h2>8. Idiomas</h2><p class="step-intro">Idiomas que você fala e o seu nível real em cada um.</p>' +
      d.languages.map(function (l, i) {
        return '<div class="dynamic-item"><div class="dynamic-item-head"><h3>Idioma ' + (i + 1) + '</h3>' +
          '<button type="button" class="btn-remove" data-remove-list="languages" data-index="' + i + '">Remover</button></div>' +
          '<div class="form-grid two">' +
            listFieldHtml('Idioma', 'languages', i, 'language', l.language, { placeholder: 'Ex.: Inglês' }) +
            listFieldHtml('Nível', 'languages', i, 'level', l.level, { options: langLevels }) +
          '</div></div>';
      }).join('') +
      '<button type="button" class="btn-add" data-add-list="languages">+ Adicionar idioma</button>' +
      '<div class="notice" style="margin-top:22px"><strong>Quase lá!</strong> Rode o <strong>Diagnóstico de qualidade</strong> (no topo da página) para conferir se falta algo. Quando estiver tudo pronto, libere o PDF por ' + esc(currentPrice(editor.template)) + ' via Pix — pagamento único, sem mensalidade.</div>';
  }

  form.innerHTML = html + stepFooter();
  bindStepEvents(form);
}
function blankItem(list) {
  if (list === 'experiences') return { company: '', role: '', city: '', start: '', end: '', current: false, activities: '', responsibilities: '', results: '', informal: false };
  if (list === 'education') return { level: '', institution: '', course: '', start: '', end: '', status: '' };
  if (list === 'courses') return { name: '', institution: '', hours: '', year: '', certification: '' };
  if (list === 'languages') return { language: '', level: '' };
  return {};
}
function addSkill(skill) {
  skill = String(skill || '').trim();
  if (!skill) return;
  var exists = editor.data.skills.some(function (s) { return s.toLowerCase() === skill.toLowerCase(); });
  if (exists) { toast('Essa competência já está na lista.'); return; }
  editor.data.skills.push(skill);
  onEditorChange();
  renderStep();
}
function bindStepEvents(form) {
  form.querySelectorAll('[data-bind]').forEach(function (input) {
    input.addEventListener('input', function () {
      setPath(editor.data, input.getAttribute('data-bind'), input.value);
      onEditorChange();
    });
    input.addEventListener('change', function () {
      setPath(editor.data, input.getAttribute('data-bind'), input.value);
      onEditorChange();
    });
  });
  form.querySelectorAll('[data-bind-check]').forEach(function (input) {
    input.addEventListener('change', function () {
      setPath(editor.data, input.getAttribute('data-bind-check'), input.checked);
      onEditorChange();
      renderStep();
    });
  });
  form.querySelectorAll('[data-list][data-field]').forEach(function (input) {
    var handler = function () {
      var list = input.getAttribute('data-list');
      var index = Number(input.getAttribute('data-index'));
      var field = input.getAttribute('data-field');
      if (!editor.data[list][index]) return;
      editor.data[list][index][field] = input.type === 'checkbox' ? input.checked : input.value;
      onEditorChange();
      if (field === 'current') renderStep();
    };
    input.addEventListener('input', handler);
    input.addEventListener('change', handler);
  });
  form.querySelectorAll('[data-add-list]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var list = btn.getAttribute('data-add-list');
      editor.data[list].push(blankItem(list));
      onEditorChange();
      renderStep();
    });
  });
  form.querySelectorAll('[data-remove-list]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var list = btn.getAttribute('data-remove-list');
      var index = Number(btn.getAttribute('data-index'));
      confirmModal('Remover item', 'Tem certeza que deseja remover este item do currículo?', 'Remover', true).then(function (yes) {
        if (!yes) return;
        editor.data[list].splice(index, 1);
        onEditorChange();
        renderStep();
      });
    });
  });
  form.querySelectorAll('[data-objective-chip]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      editor.data.objective = btn.getAttribute('data-objective-chip');
      onEditorChange();
      renderStep();
    });
  });
  form.querySelectorAll('[data-add-skill]').forEach(function (btn) {
    btn.addEventListener('click', function () { addSkill(btn.getAttribute('data-add-skill')); });
  });
  form.querySelectorAll('[data-remove-skill]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      editor.data.skills.splice(Number(btn.getAttribute('data-remove-skill')), 1);
      onEditorChange();
      renderStep();
    });
  });
  var skillBtn = form.querySelector('#skill-add-btn');
  var skillInput = form.querySelector('#skill-input');
  if (skillBtn && skillInput) {
    skillBtn.addEventListener('click', function () { addSkill(skillInput.value); });
    skillInput.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); addSkill(skillInput.value); }
    });
  }
  form.querySelectorAll('[data-step-nav]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      editor.step = Math.min(8, Math.max(1, editor.step + Number(btn.getAttribute('data-step-nav'))));
      renderStepsNav();
      renderStep();
      var panel = document.getElementById('editor-form');
      if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
  var finishCheckout = form.querySelector('[data-finish-checkout]');
  if (finishCheckout) finishCheckout.addEventListener('click', function () {
    saveNow().then(function () { openCheckout(editor.id, { template: editor.template }); }, function () { openCheckout(editor.id, { template: editor.template }); });
  });
  var finishDownload = form.querySelector('[data-finish-download]');
  if (finishDownload) finishDownload.addEventListener('click', function () { downloadPDF(editor.id, this, editor.template); });
  form.querySelectorAll('[data-ai]').forEach(function (btn) {
    btn.addEventListener('click', function () { runAiAction(btn); });
  });
}

/* ---------------- Assistente de redação / Diagnóstico ---------------- */
function runAiAction(btn) {
  var action = btn.getAttribute('data-ai');
  if (action === 'objective') {
    setLoading(btn, true, 'Buscando sugestões…');
    api('/api/ai/objective', { method: 'POST', body: { area: editor.data.objective || '', data: editor.data } })
      .then(function (data) {
        var suggestions = asList(data, ['suggestions', 'items']);
        var box = document.getElementById('ai-objective-result');
        if (!suggestions.length) { toast('O assistente não encontrou sugestões agora. Escreva seu objetivo manualmente.'); return; }
        if (box) {
          box.innerHTML = '<div class="notice"><strong>Sugestões do assistente</strong> — toque em “Usar” apenas se fizer sentido para você:' +
            suggestions.map(function (s) {
              var text = typeof s === 'string' ? s : (s.text || s.suggestion || s.objective || '');
              return '<div class="skill-suggestion" style="background:#fff;margin-top:10px"><div class="grow"><strong>' + esc(text) + '</strong></div>' +
                '<button type="button" class="btn btn-primary btn-sm" data-use-objective="' + esc(text) + '">Usar</button></div>';
            }).join('') + '</div>';
          box.querySelectorAll('[data-use-objective]').forEach(function (b) {
            b.addEventListener('click', function () {
              editor.data.objective = b.getAttribute('data-use-objective');
              onEditorChange();
              renderStep();
              toast('Objetivo atualizado. Você pode editar quando quiser.', 'success');
            });
          });
        }
      })
      .catch(function (err) { toast(err.message, 'error'); })
      .then(function () { setLoading(btn, false); });
    return;
  }
  if (action === 'profile') {
    setLoading(btn, true, 'Gerando sugestão…');
    api('/api/ai/profile', { method: 'POST', body: { data: editor.data } })
      .then(function (data) {
        var suggestion = (data && (data.suggestion || data.text)) || '';
        if (!suggestion) { toast('Preencha um pouco mais do currículo para o assistente gerar uma sugestão.'); return; }
        return suggestionModal('Sugestão de perfil profissional', editor.data.profile, suggestion, data.changes).then(function (accepted) {
          if (accepted) {
            editor.data.profile = suggestion;
            onEditorChange();
            renderStep();
            toast('Perfil atualizado com a sugestão. Edite livremente.', 'success');
          }
        });
      })
      .catch(function (err) { toast(err.message, 'error'); })
      .then(function () { setLoading(btn, false); });
    return;
  }
  if (action === 'improve-profile' || action === 'improve-activities') {
    var index = Number(btn.getAttribute('data-index'));
    var isProfile = action === 'improve-profile';
    var text = isProfile ? editor.data.profile : ((editor.data.experiences[index] || {}).activities || '');
    if (!String(text).trim()) {
      toast(isProfile ? 'Escreva seu perfil primeiro e depois peça para melhorar.' : 'Escreva as atividades primeiro e depois peça para melhorar.', 'error');
      return;
    }
    setLoading(btn, true, 'Melhorando texto…');
    api('/api/ai/improve', { method: 'POST', body: { text: text, context: isProfile ? 'perfil' : 'experiencia' } })
      .then(function (data) {
        var suggestion = (data && data.suggestion) || '';
        if (!suggestion) { toast('O assistente não retornou sugestão agora.'); return; }
        return suggestionModal('Melhorar texto', (data && data.original) || text, suggestion, data.changes).then(function (accepted) {
          if (!accepted) return;
          if (isProfile) editor.data.profile = suggestion;
          else if (editor.data.experiences[index]) editor.data.experiences[index].activities = suggestion;
          onEditorChange();
          renderStep();
          toast('Texto atualizado. Você pode editar quando quiser.', 'success');
        });
      })
      .catch(function (err) { toast(err.message, 'error'); })
      .then(function () { setLoading(btn, false); });
    return;
  }
  if (action === 'skills') {
    setLoading(btn, true, 'Analisando suas experiências…');
    api('/api/ai/skills', { method: 'POST', body: { data: editor.data } })
      .then(function (data) {
        var suggestions = asList(data, ['suggestions', 'items']);
        var box = document.getElementById('ai-skills-result');
        if (!box) return;
        if (!suggestions.length) {
          box.innerHTML = '<div class="notice">O assistente não encontrou sugestões a partir do que você preencheu. Adicione mais detalhes às experiências ou inclua competências manualmente.</div>';
          return;
        }
        box.innerHTML = '<div class="notice notice-warn"><strong>Confirme apenas se você realmente possui</strong> cada competência sugerida. ' +
          esc((data && data.warning) || 'As sugestões vêm do que você escreveu nas experiências — nada é adicionado sem você tocar em Adicionar.') + '</div>' +
          suggestions.map(function (s, i) {
            var skill = typeof s === 'string' ? s : (s.skill || s.name || '');
            var reason = typeof s === 'string' ? '' : (s.reason || '');
            return '<div class="skill-suggestion" data-skill-row="' + i + '"><div class="grow"><strong>' + esc(skill) + '</strong>' +
              (reason ? '<p>' + esc(reason) + '</p>' : '') + '</div>' +
              '<button type="button" class="btn btn-primary btn-sm" data-add-suggested="' + esc(skill) + '">Adicionar</button></div>';
          }).join('');
        box.querySelectorAll('[data-add-suggested]').forEach(function (b) {
          b.addEventListener('click', function () {
            var skill = b.getAttribute('data-add-suggested');
            var exists = editor.data.skills.some(function (s) { return s.toLowerCase() === skill.toLowerCase(); });
            if (!exists) editor.data.skills.push(skill);
            onEditorChange();
            renderStep();
            toast('Competência adicionada: ' + skill, 'success');
          });
        });
      })
      .catch(function (err) { toast(err.message, 'error'); })
      .then(function () { setLoading(btn, false); });
  }
}
function runDiagnostic(btn) {
  if (!editor) return;
  setLoading(btn, true, 'Analisando…');
  api('/api/resumes/' + encodeURIComponent(editor.id) + '/diagnostic', { method: 'POST', body: { data: editor.data } })
    .then(function (data) {
      var items = asList(data, ['items', 'issues', 'results']);
      var summary = (data && data.summary) || '';
      if (summary && typeof summary === 'object') summary = summary.message || '';
      var icons = { ok: '✓', warning: '!', warn: '!', attention: '!', missing: '×', error: '×', faltando: '×', atencao: '!' };
      var labels = { ok: 'Ok', warning: 'Atenção', warn: 'Atenção', attention: 'Atenção', missing: 'Faltando', error: 'Faltando', faltando: 'Faltando', atencao: 'Atenção' };
      var classes = { ok: 'diag-ok', warning: 'diag-warn', warn: 'diag-warn', attention: 'diag-warn', missing: 'diag-missing', error: 'diag-missing', faltando: 'diag-missing', atencao: 'diag-warn' };
      var itemsHtml = items.map(function (item) {
        var status = String(item.status || 'warning').toLowerCase().replace('ç', 'c').replace('ã', 'a');
        return '<div class="diag-item"><span class="diag-icon ' + (classes[status] || 'diag-warn') + '" aria-hidden="true">' + (icons[status] || '!') + '</span>' +
          '<div><strong>' + esc(item.area || item.field || 'Item') + ' <span class="badge ' +
            (status === 'ok' ? 'badge-green' : (classes[status] === 'diag-missing' ? 'badge-red' : 'badge-amber')) + '">' +
            esc(labels[status] || item.status || '') + '</span></strong>' +
          '<p>' + esc(item.message || '') + '</p></div></div>';
      }).join('');
      openModal(
        modalHead('Diagnóstico de qualidade') +
        (summary ? '<div class="notice">' + esc(summary) + '</div>' : '') +
        (itemsHtml || '<p class="muted">Nenhum item retornado pelo diagnóstico.</p>') +
        '<p class="small muted" style="margin-top:16px">Este diagnóstico é uma conferência de completude e clareza do seu currículo. Ele não é uma nota de ATS e não garante entrevista, aprovação ou contratação.</p>' +
        '<div class="modal-actions"><button type="button" class="btn btn-primary" data-close-modal>Continuar editando</button></div>',
        'Diagnóstico de qualidade')
        .querySelector('[data-close-modal]').addEventListener('click', closeModal);
    })
    .catch(function (err) { toast(err.message, 'error'); })
    .then(function () { setLoading(btn, false); });
}

/* ---------------- Admin ---------------- */
function statValue(stats, keys, fallback) {
  for (var i = 0; i < keys.length; i++) {
    var parts = keys[i].split('.');
    var cur = stats;
    for (var j = 0; j < parts.length; j++) cur = cur == null ? cur : cur[parts[j]];
    if (cur !== undefined && cur !== null && cur !== '') return cur;
  }
  return fallback;
}
function renderAdmin() {
  if (!requireLogin()) return;
  if (!isAdmin()) {
    appEl.innerHTML = '<div class="container page"><div class="card empty-state">' +
      '<h3>Acesso negado</h3><p>Esta área é restrita à administração da JC Currículos.</p>' +
      '<a class="btn btn-primary" href="#/painel">Ir para meus currículos</a></div></div>';
    return;
  }
  pageLoading('Carregando painel administrativo…');
  Promise.all([
    api('/api/admin/stats').catch(function (e) { return { __error: e.message }; }),
    api('/api/admin/orders').catch(function () { return []; }),
    api('/api/admin/users').catch(function () { return []; }),
    api('/api/admin/errors').catch(function () { return []; })
  ]).then(function (results) {
    var stats = results[0] || {};
    if (stats.__error) { pageError(stats.__error, '#/painel', 'Voltar'); return; }
    var orders = asList(results[1], ['orders', 'items', 'data']);
    var users = asList(results[2], ['users', 'items', 'data']);
    var errors = asList(results[3], ['errors', 'items', 'data']);
    var integrations = stats.integrations || {};
    function integrationBadge(configured) {
      return configured ? '<span class="badge badge-green">Configurado</span>' : '<span class="badge badge-amber">Não configurado</span>';
    }
    var paymentOk = statValue(integrations, ['payment', 'paymentConfigured'], state.config.paymentConfigured);
    var emailOk = statValue(integrations, ['email', 'emailConfigured'], state.config.emailConfigured);
    var storageOk = statValue(integrations, ['storage', 'storageConfigured'], statValue(stats, ['storageConfigured'], false));
    var conversion = statValue(stats, ['conversion', 'conversionRate', 'taxaConversao'], null);
    var conversionText = conversion == null ? '—' : (Number(conversion) <= 1 ? (Number(conversion) * 100).toFixed(1).replace('.', ',') + '%' : String(conversion).replace('.', ',') + '%');

    var cards = [
      ['Usuários', statValue(stats, ['users', 'totalUsers', 'usersCount'], users.length), 'contas cadastradas'],
      ['Currículos', statValue(stats, ['resumes', 'totalResumes', 'resumesCount'], '—'), 'documentos criados'],
      ['Currículos liberados', statValue(stats, ['unlockedResumes', 'releasedResumes', 'unlocked', 'paidResumes'], '—'), 'com PDF liberado'],
      ['Pagamentos aprovados', statValue(stats, ['approvedPayments', 'paymentsApproved', 'ordersApproved'], '—'), 'pedidos confirmados'],
      ['Pagamentos pendentes', statValue(stats, ['pendingPayments', 'paymentsPending', 'ordersPending'], '—'), 'aguardando Pix'],
      ['Receita total', priceBRL(statValue(stats, ['revenue.totalCents', 'revenueCents', 'totalRevenueCents', 'revenueTotalCents'], 0)), 'desde o início'],
      ['Receita hoje', priceBRL(statValue(stats, ['revenue.todayCents', 'revenueTodayCents', 'todayRevenueCents'], 0)), ''],
      ['Receita 7 dias', priceBRL(statValue(stats, ['revenue.last7DaysCents', 'revenue7DaysCents', 'revenueLast7Cents'], 0)), ''],
      ['Receita 30 dias', priceBRL(statValue(stats, ['revenue.last30DaysCents', 'revenue30DaysCents', 'revenueLast30Cents'], 0)), ''],
      ['Conversão', conversionText, 'currículos criados → liberados'],
      ['Custo de IA', priceBRL(statValue(stats, ['aiCostCents', 'ai.costCents'], 0)), 'assistente embutido (custo zero)']
    ];

    var orderRows = orders.map(function (o) {
      return '<tr><td>' + esc(fmtDateTime(o.createdAt || o.created_at)) + '</td>' +
         '<td>' + esc(o.payerName || o.userName || 'Cliente') + (o.payerEmail ? '<br><span class="muted small">' + esc(o.payerEmail) + '</span>' : '') + '</td>' +
        '<td>' + esc(o.resumeTitle || o.title || 'Currículo') + '</td>' +
        '<td>' + esc(priceBRL(o.amountCents != null ? o.amountCents : o.amount)) + '</td>' +
        '<td><span class="badge ' + (isApproved(o.status) ? 'badge-green' : 'badge-amber') + '">' + esc(orderStatusLabel(o.status)) + '</span></td>' +
        '<td><button type="button" class="btn btn-outline btn-sm" data-resend="' + esc(o.id) + '">Reenviar e-mail</button> ' +
        '<button type="button" class="btn btn-outline btn-sm" data-delete-order="' + esc(o.id) + '" title="Apagar pedido" aria-label="Apagar pedido">🗑</button></td></tr>';
    }).join('');
    var userRows = users.filter(function (u) { return u.role !== 'admin'; }).map(function (u) {
      return '<tr><td>' + esc(u.name || '—') + '</td><td>' + esc(u.email || '—') + '</td>' +
        '<td>' + esc(u.role || 'user') + '</td><td>' + esc(fmtDate(u.createdAt || u.created_at)) + '</td>' +
        '<td>' + esc(u.resumesCount != null ? u.resumesCount : (u.resumes != null ? u.resumes : '—')) + '</td></tr>';
    }).join('');
    var errorRows = errors.slice(0, 30).map(function (e) {
      var message = typeof e === 'string' ? e : (e.message || e.error || JSON.stringify(e));
      var when = typeof e === 'object' ? (e.createdAt || e.at || e.timestamp) : null;
      return '<tr><td>' + esc(fmtDateTime(when)) + '</td><td>' + esc(message) + '</td></tr>';
    }).join('');

    appEl.innerHTML = '<div class="container page">' +
      '<div class="page-head"><h1>Painel administrativo</h1></div>' +
      '<section class="admin-section"><div class="grid cols-4">' +
        cards.map(function (c) {
          return '<div class="card stat-card"><div class="stat-label">' + esc(c[0]) + '</div>' +
            '<div class="stat-value">' + esc(c[1]) + '</div>' +
            (c[2] ? '<div class="stat-sub">' + esc(c[2]) + '</div>' : '') + '</div>';
        }).join('') +
      '</div></section>' +

      '<section class="admin-section"><h2>Preço e integrações</h2><div class="grid cols-2">' +
        '<div class="card"><h3>Preços dos modelos</h3>' +
          '<p class="muted">Clássico: <strong>' + esc(currentPrice('basico')) + '</strong> · Executivo: <strong>' + esc(currentPrice('executivo')) + '</strong> (pagamento único via Pix).</p>' +
          '<div class="price-edit-row">' +
          '<div class="field"><label for="admin-price-basico">Clássico (R$)</label>' +
          '<input class="input" id="admin-price-basico" type="number" min="1" step="0.01" value="' + (priceCentsFor('basico') / 100).toFixed(2) + '"></div>' +
          '<div class="field"><label for="admin-price-executivo">Executivo (R$)</label>' +
          '<input class="input" id="admin-price-executivo" type="number" min="1" step="0.01" value="' + (priceCentsFor('executivo') / 100).toFixed(2) + '"></div>' +
          '<button type="button" class="btn btn-primary" id="admin-price-btn">Salvar preços</button></div>' +
        '</div>' +
        '<div class="card"><h3>Status das integrações</h3>' +
          '<p>Pagamento (Pix): ' + integrationBadge(!!paymentOk) + '</p>' +
          '<p>E-mail: ' + integrationBadge(!!emailOk) + '</p>' +
          '<p>Storage: ' + integrationBadge(!!storageOk) + '</p>' +
          '<div class="field"><label for="admin-test-email">Testar envio de e-mail (grátis, sem cobrança)</label>' +
          '<input class="input" id="admin-test-email" type="email" placeholder="seu@email.com" value="' + esc(state.user && state.user.email || '') + '"></div>' +
          '<button type="button" class="btn btn-primary" id="admin-test-email-btn">Enviar e-mail de teste</button>' +
          '<p>Assistente de redação: <span class="badge badge-green">Embutido — custo R$ 0</span>' +
          (state.config.aiExternalConfigured ? ' <span class="badge">IA externa configurada</span>' : '') + '</p>' +
        '</div>' +
      '</div></section>' +

      '<section class="admin-section"><h2>Pedidos</h2>' +
        (orders.length
          ? '<div class="table-wrap"><table class="data-table"><thead><tr><th>Data</th><th>Cliente</th><th>Currículo</th><th>Valor</th><th>Status</th><th></th></tr></thead><tbody>' + orderRows + '</tbody></table></div>'
          : '<div class="card empty-state"><p>Nenhum pedido registrado ainda.</p></div>') +
      '</section>' +

      '<section class="admin-section"><h2>Usuários</h2>' +
        (users.length
          ? '<div class="table-wrap"><table class="data-table"><thead><tr><th>Nome</th><th>E-mail</th><th>Perfil</th><th>Cadastro</th><th>Currículos</th></tr></thead><tbody>' + userRows + '</tbody></table></div>'
          : '<div class="card empty-state"><p>Nenhum usuário listado.</p></div>') +
      '</section>' +

      '<section class="admin-section"><h2>Zerar testes</h2><div class="card">' +
        '<p class="muted">Apaga usuários de teste, currículos, pedidos e erros, deixando o painel zerado para começar a vender. Sua conta de dono e os preços ficam.</p>' +
        '<button type="button" class="btn btn-outline" id="admin-reset-btn">🗑 Zerar dados de teste</button></div></section>' +
      '<section class="admin-section"><h2>Erros recentes</h2>' +
        (errors.length
          ? '<div class="table-wrap"><table class="data-table"><thead><tr><th>Quando</th><th>Erro</th></tr></thead><tbody>' + errorRows + '</tbody></table></div>'
          : '<div class="card empty-state"><p>Nenhum erro recente registrado. 🎉</p></div>') +
      '</section></div>';

    document.getElementById('admin-price-btn').addEventListener('click', function () {
      var vBasico = parseFloat(String(document.getElementById('admin-price-basico').value).replace(',', '.'));
      var vExecutivo = parseFloat(String(document.getElementById('admin-price-executivo').value).replace(',', '.'));
      if (!isFinite(vBasico) || vBasico <= 0 || !isFinite(vExecutivo) || vExecutivo <= 0) {
        toast('Informe preços válidos em reais.', 'error'); return;
      }
      var btn = this;
      setLoading(btn, true, 'Salvando…');
      api('/api/admin/settings', { method: 'PUT', body: { prices: { basico: Math.round(vBasico * 100), executivo: Math.round(vExecutivo * 100) } } })
        .then(function (data) {
          if (data && data.prices) state.config.prices = data.prices;
          toast('Preços atualizados: Clássico ' + currentPrice('basico') + ' · Executivo ' + currentPrice('executivo') + '.', 'success');
          renderAdmin();
        })
        .catch(function (err) { toast(err.message, 'error'); setLoading(btn, false); });
    });
    var resetBtn = document.getElementById('admin-reset-btn');
    if (resetBtn) resetBtn.addEventListener('click', function () {
      if (!window.confirm('Zerar usuários, currículos e pedidos de teste? Sua conta de dono fica.')) return;
      setLoading(resetBtn, true, 'Zerando…');
      api('/api/admin/reset-tests', { method: 'POST', body: {} })
        .then(function () { toast('Painel zerado. Pronto para vender!', 'success'); renderAdmin(); })
        .catch(function (err) { toast(err.message, 'error'); setLoading(resetBtn, false); });
    });
    var testEmailBtn = document.getElementById('admin-test-email-btn');
    if (testEmailBtn) testEmailBtn.addEventListener('click', function () {
      var to = document.getElementById('admin-test-email').value.trim();
      if (!to) { toast('Informe o e-mail para o teste.', 'error'); return; }
      setLoading(testEmailBtn, true, 'Enviando…');
      api('/api/admin/test-email', { method: 'POST', body: { to: to } })
        .then(function () { toast('E-mail de teste enviado para ' + to + '. Confira sua caixa de entrada (e o spam).', 'success'); })
        .catch(function (err) { toast(err.message || 'Não foi possível enviar o e-mail de teste.', 'error'); })
        .then(function () { setLoading(testEmailBtn, false); });
    });
    appEl.querySelectorAll('[data-delete-order]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!window.confirm('Apagar este pedido da lista?')) return;
        setLoading(btn, true, '…');
        api('/api/admin/orders/' + encodeURIComponent(btn.getAttribute('data-delete-order')), { method: 'DELETE' })
          .then(function () { toast('Pedido apagado.', 'success'); renderAdmin(); })
          .catch(function (err) { toast(err.message, 'error'); setLoading(btn, false); });
      });
    });
    appEl.querySelectorAll('[data-resend]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setLoading(btn, true, 'Reenviando…');
        api('/api/admin/orders/' + encodeURIComponent(btn.getAttribute('data-resend')) + '/resend-email', { method: 'POST', body: {} })
          .then(function () { toast('E-mail reenviado.', 'success'); })
          .catch(function (err) { toast(err.message, 'error'); })
          .then(function () { setLoading(btn, false); });
      });
    });
  });
}

/* ---------------- Termos e Privacidade ---------------- */
function renderTerms() {
  appEl.innerHTML = '<div class="container page"><article class="card legal-page">' +
    '<h1>Termos de Uso</h1><p class="muted">JC Currículos — última atualização: ' + fmtDate(new Date().toISOString()) + '</p>' +

    '<h2>1. O que é a JC Currículos</h2>' +
    '<p>A JC Currículos é uma plataforma online para criação, edição e organização de currículos profissionais. Você preenche as informações, escolhe um modelo (Clássico ou Executivo), pré-visualiza o documento em tempo real e, mediante pagamento único, libera o download do arquivo em PDF.</p>' +

    '<h2>2. Uso sem cadastro</h2>' +
    '<p>Não é necessário criar conta para preencher seu currículo: o site guarda uma sessão anônima no seu navegador para salvar seu documento automaticamente. Na etapa de pagamento, pedimos apenas nome e e-mail para gerar o Pix e enviar o PDF. Contas criadas anteriormente continuam funcionando; quem tem conta é responsável por manter sua senha em sigilo.</p>' +

    '<h2>3. Uso gratuito e pagamento único</h2>' +
    '<p>Preencher, editar, usar o assistente de redação, trocar de modelo, ver o documento em tempo real e executar o diagnóstico de qualidade são gratuitos. A liberação do PDF custa <strong>' + esc(currentPrice('basico')) + '</strong> no modelo Clássico ou <strong>' + esc(currentPrice('executivo')) + '</strong> no modelo Executivo, em pagamento único via Pix. Não há mensalidade, assinatura ou renovação automática. O preço vigente é o exibido na plataforma no momento da compra.</p>' +

    '<h2>4. Liberação do PDF</h2>' +
    '<p>O PDF é liberado somente após a confirmação do pagamento pelo provedor de pagamentos, de forma automática. Após a confirmação, o arquivo fica disponível para download na plataforma e é enviado ao e-mail informado. Você pode editar o currículo liberado e baixar o PDF novamente.</p>' +

    '<h2>5. Sem garantia de emprego</h2>' +
    '<p>A JC Currículos ajuda você a organizar e apresentar sua trajetória profissional. <strong>Não garantimos emprego, entrevista, aprovação em triagens (incluindo sistemas ATS) ou contratação.</strong> O diagnóstico de qualidade é uma conferência de completude e clareza, não uma nota de ATS.</p>' +

    '<h2>6. Responsabilidade pelo conteúdo</h2>' +
    '<p>O conteúdo do currículo é de sua responsabilidade. Você deve informar apenas dados verdadeiros sobre sua experiência, formação e competências. O assistente de redação sugere reescritas a partir do que você escreveu, sem inventar informações, e nenhuma sugestão é aplicada sem a sua aprovação — revise sempre o texto final antes de enviar a empregadores.</p>' +

    '<h2>7. Uso adequado</h2>' +
    '<p>É proibido usar a plataforma para fins ilícitos, inserir dados de terceiros sem autorização, tentar acessar contas ou áreas restritas, ou prejudicar o funcionamento do serviço. Contas que violem estes termos podem ser suspensas ou encerradas.</p>' +

    '<h2>8. Propriedade intelectual</h2>' +
    '<p>Os modelos, a identidade visual e o software da plataforma pertencem à JC Currículos. O conteúdo que você escreve e o PDF gerado a partir dele são seus, para uso pessoal na busca de oportunidades profissionais.</p>' +

    '<h2>9. Disponibilidade e alterações</h2>' +
    '<p>Buscamos manter o serviço disponível e seguro, mas podem ocorrer interrupções para manutenção ou por fatores fora do nosso controle. Estes termos podem ser atualizados; alterações relevantes serão comunicadas na plataforma ou por e-mail.</p>' +

    '<h2>10. Exclusão de dados</h2>' +
    '<p>Quem tem conta pode excluí-la e apagar seus dados pessoais a qualquer momento na página Conta, conforme a Política de Privacidade e a LGPD. Visitantes podem excluir seus currículos no painel e solicitar a exclusão dos demais dados pelo contato abaixo.</p>' +

    '<h2>11. Contato</h2>' +
    '<p>Dúvidas sobre estes termos: <a href="mailto:contato@jccurriculos.com.br">contato@jccurriculos.com.br</a>.</p>' +
    '</article></div>';
}
function renderPrivacy() {
  appEl.innerHTML = '<div class="container page"><article class="card legal-page">' +
    '<h1>Política de Privacidade</h1><p class="muted">JC Currículos — última atualização: ' + fmtDate(new Date().toISOString()) + ' · em conformidade com a LGPD (Lei nº 13.709/2018)</p>' +

    '<h2>1. Coleta mínima de dados</h2>' +
    '<p>Coletamos apenas os dados necessários para o serviço funcionar:</p><ul>' +
    '<li><strong>Visitante sem cadastro:</strong> um identificador anônimo de sessão guardado no seu navegador, para salvar seu currículo automaticamente.</li>' +
    '<li><strong>Dados de pagamento:</strong> nome e e-mail informados na etapa final, para gerar o Pix e enviar o PDF.</li>' +
    '<li><strong>Dados de conta (opcional, contas antigas):</strong> nome, e-mail e senha (armazenada de forma protegida, com hash — nunca em texto puro).</li>' +
    '<li><strong>Conteúdo do currículo:</strong> as informações que você escreve no construtor (contato, objetivo, perfil, experiências, formação, cursos, competências e idiomas).</li>' +
    '<li><strong>Dados de pedido:</strong> valor, status e identificador do pagamento Pix, para liberar o PDF e manter seu histórico.</li></ul>' +
    '<p><strong>Não pedimos</strong> CPF, RG, endereço residencial, data de nascimento, estado civil nem foto — nem no currículo.</p>' +

    '<h2>2. Para que usamos seus dados</h2>' +
    '<ul><li>Salvar seus currículos com salvamento automático, com ou sem conta;</li>' +
    '<li>Gerar sugestões do assistente de redação a partir do texto que você escreveu, sem inventar informações;</li>' +
    '<li>Processar o pagamento único via Pix e liberar/enviar o PDF por e-mail;</li>' +
    '<li>Manter a segurança da plataforma e prevenir fraudes;</li>' +
    '<li>Cumprir obrigações legais e fiscais relacionadas às vendas.</li></ul>' +
    '<p>Não vendemos seus dados pessoais e não os usamos para publicidade de terceiros.</p>' +

    '<h2>3. Compartilhamento</h2>' +
    '<p>Compartilhamos dados apenas com os provedores indispensáveis à operação — por exemplo, o provedor de pagamentos Pix (para processar a cobrança), o serviço de envio de e-mail (para entregar o PDF e mensagens da conta) e a infraestrutura de hospedagem/armazenamento. Cada provedor recebe somente os dados necessários à sua função.</p>' +

    '<h2>4. Retenção</h2>' +
    '<p>Seus dados de conta e currículos são mantidos enquanto sua conta existir, para você editar e baixar novamente. Registros de pedidos podem ser retidos pelo prazo exigido pela legislação fiscal e de defesa do consumidor, mesmo após a exclusão da conta, de forma mínima e protegida. Registros técnicos de erro são mantidos por período curto, apenas para diagnóstico.</p>' +

    '<h2>5. Seus direitos (LGPD)</h2>' +
    '<p>Você pode, a qualquer momento: acessar e corrigir os dados do seu currículo diretamente no editor; excluir seus currículos no painel; solicitar informações sobre o tratamento dos seus dados; e, se tiver conta, <strong>excluí-la com seus dados pessoais</strong> na página <a href="#/conta">Conta</a>, confirmando sua senha.</p>' +

    '<h2>6. Segurança</h2>' +
    '<p>Adotamos medidas técnicas e organizacionais proporcionais: senhas com hash, comunicação criptografada (HTTPS), acesso restrito às áreas administrativas e liberação do PDF somente após confirmação do pagamento pelo provedor. Nenhum sistema é absolutamente invulnerável; em caso de incidente relevante, comunicaremos os usuários afetados conforme a LGPD.</p>' +

    '<h2>7. Cookies e armazenamento local</h2>' +
    '<p>Usamos o armazenamento local do seu navegador apenas para manter sua sessão (de visitante ou de conta) e seus currículos acessíveis neste aparelho. Não usamos cookies de publicidade ou rastreamento de terceiros.</p>' +

    '<h2>8. Crianças e adolescentes</h2>' +
    '<p>O serviço é destinado a pessoas em busca de oportunidades profissionais. Menores devem utilizá-lo com ciência e supervisão dos responsáveis.</p>' +

    '<h2>9. Alterações desta política</h2>' +
    '<p>Esta política pode ser atualizada para refletir melhorias do serviço ou exigências legais. Alterações relevantes serão comunicadas na plataforma ou por e-mail.</p>' +

    '<h2>10. Contato</h2>' +
    '<p>Para exercer seus direitos ou tirar dúvidas sobre privacidade: <a href="mailto:contato@jccurriculos.com.br">contato@jccurriculos.com.br</a>.</p>' +
    '</article></div>';
}

/* ---------------- Roteador / inicialização ---------------- */
function route() {
  stopCheckoutPolling();
  closeModal();
  var hash = location.hash || '#/';
  if (hash === '#modelos' || hash === '#sobre') {
    renderLanding();
    updateHeader();
    var target = document.getElementById(hash.slice(1));
    if (target) target.scrollIntoView({ behavior: 'smooth' });
    return;
  }
  var parts = hash.replace(/^#\//, '').split('/');
  var page = parts[0] || '';
  var param = parts[1] ? decodeURIComponent(parts.slice(1).join('/')) : '';
  updateHeader();
  window.scrollTo(0, 0);
  switch (page) {
    case '': renderLanding(); break;
    case 'entrar': renderLogin(); break;
    case 'cadastrar': location.hash = '#/'; break;
    case 'recuperar': renderForgot(); break;
    case 'redefinir': renderReset(param); break;
    case 'painel': renderPanel(); break;
    case 'editor': renderEditor(param); break;
    case 'pedidos': renderOrders(); break;
    case 'conta': renderAccount(); break;
    case 'admin': renderAdmin(); break;
    case 'termos': renderTerms(); break;
    case 'privacidade': renderPrivacy(); break;
    default:
      appEl.innerHTML = '<div class="container page"><div class="card empty-state">' +
        '<h3>Página não encontrada</h3><p>O endereço que você acessou não existe.</p>' +
        '<a class="btn btn-primary" href="#/">Voltar ao início</a></div></div>';
  }
  updateHeader();
}
window.addEventListener('hashchange', route);

function init() {
  updateHeader();
  route();
  acordarBackend();
  api('/api/config').then(function (config) {
    if (config && typeof config === 'object') {
      state.config = Object.assign({}, state.config, config);
      if (state.config.brand) document.title = state.config.brand + ' — Seu currículo profissional começa aqui';
    }
  }).catch(function () { /* mantém valores padrão */ })
  .then(function () {
    if (state.token) {
      return api('/api/auth/me').then(function (data) {
        var user = (data && data.user) || data;
        if (user && (user.email || user.name)) {
          state.user = Object.assign({}, state.user, user);
          localStorage.setItem('jc_user', JSON.stringify(state.user));
        }
      }).catch(function () { /* sessão inválida já tratada no api() */ });
    }
  })
  .then(function () { updateHeader(); });
}
init();
