import { request, sessionKey } from './api.js';

const $ = (selector) => document.querySelector(selector);
const credentials = $('#credentials');
const settings = $('#settings');
const dialog = $('dialog');
const target = $('#target');
const date = $('#date');
let registering = false;
let monitors = [];
let editing;
const jobs = new Map();

function message(element, text, error = false) {
  element.classList.toggle('error', error);
  element.textContent = text;
}

// Only the latest request for each panel may update it.
async function run(panel, buttons, fetchData, render) {
  jobs.get(panel)?.abort();
  const controller = new AbortController();
  jobs.set(panel, controller);
  buttons.forEach((button) => (button.disabled = true));
  message(panel, 'Loading…');
  try {
    const data = await fetchData(controller.signal);
    if (controller.signal.aborted) return;
    message(panel, '');
    render(data);
  } catch (error) {
    if (!controller.signal.aborted) message(panel, error.message, true);
  } finally {
    if (!controller.signal.aborted)
      buttons.forEach((button) => (button.disabled = false));
  }
}

function setMode(create) {
  registering = create;
  credentials.reset();
  $('#heading').textContent = create ? 'Create account' : 'Welcome back';
  $('#intro').textContent = create
    ? 'Username: 3–32 characters (A–Z, a–z, 0–9 or _). Password: 8–64 characters.'
    : 'Sign in to your monitoring dashboard.';
  $('#submitAuth').textContent = create ? 'Create account' : 'Sign in';
  $('#question').textContent = create
    ? 'Already registered?'
    : 'New to Ridgeline?';
  $('#switch').textContent = create ? 'Sign in' : 'Create account';
  credentials.elements.password.autocomplete = create
    ? 'new-password'
    : 'current-password';
  message($('#feedback'), '');
}

$('#switch').onclick = () => setMode(!registering);
credentials.onsubmit = (event) => {
  event.preventDefault();
  const body = Object.fromEntries(new FormData(credentials));
  const length = Array.from(body.password).length;
  if (length < 8 || length > 64) {
    message($('#feedback'), 'Your password needs 8–64 characters.', true);
    return;
  }
  run(
    $('#feedback'),
    [$('#switch'), $('#submitAuth')],
    (signal) =>
      request(registering ? '/users' : '/login', 'POST', body, signal),
    (data) => {
      if (registering) {
        setMode(false);
        credentials.elements.username.value = body.username;
        message(
          $('#feedback'),
          'Account created for ' + data.username + '. Sign in to continue.',
        );
      } else {
        if (!data.access_token) throw new Error('Missing access token.');
        sessionStorage.setItem(sessionKey, data.access_token);
        credentials.reset();
        showDashboard();
      }
    },
  );
};

$('#logout').onclick = () => {
  sessionStorage.removeItem(sessionKey);
  location.reload();
};

function showDashboard() {
  $('#auth').hidden = true;
  $('#dashboard').hidden = $('#logout').hidden = false;
  date.value = new Date().toISOString().slice(0, 10);
  refresh();
}

function timestamp(value) {
  return new Date(value).toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
}

function renderList(selected) {
  $('#list').replaceChildren();
  target.replaceChildren();
  $('#details').hidden = !monitors.length;
  if (!monitors.length)
    $('#list').textContent = 'No monitors yet. Add one to get started.';
  for (const item of monitors) {
    target.add(new Option('#' + item.id + ' · ' + item.url, item.id));
    const card = document.createElement('article');
    card.innerHTML =
      '<div class="row"><b></b><span></span><button>Edit</button></div><dl></dl>';
    card.querySelector('b').textContent = '#' + item.id + ' · ' + item.url;
    const badge = card.querySelector('span');
    badge.className = badge.textContent = item.status;
    card.querySelector('button').onclick = () => openSettings(item);
    const fields = {
      Interval: item.interval_seconds + ' s',
      'Failure threshold': item.failure_threshold,
      'Last check': item.last_checked_at
        ? timestamp(item.last_checked_at)
        : 'Not checked yet',
      'HTTP status':
        item.last_status_code ?? (item.last_checked_at ? 'No response' : '—'),
      'Consecutive failures': item.consecutive_failures,
    };
    for (const [label, value] of Object.entries(fields)) {
      const field = document.createElement('div');
      field.innerHTML = '<dt></dt><dd></dd>';
      field.firstChild.textContent = label;
      field.lastChild.textContent = value;
      card.querySelector('dl').append(field);
    }
    $('#list').append(card);
  }
  if (monitors.some((item) => item.id === Number(selected)))
    target.value = selected;
  if (monitors.length) loadDetails();
}

function refresh() {
  const selected = target.value;
  jobs.get($('#stats'))?.abort();
  jobs.get($('#alerts'))?.abort();
  $('#list').replaceChildren();
  $('#details').hidden = true;
  run(
    $('#notice'),
    [$('#refresh'), $('#add')],
    (signal) => request('/urls', 'GET', undefined, signal),
    (data) => {
      monitors = data;
      renderList(selected);
    },
  );
}
$('#refresh').onclick = refresh;
$('#add').onclick = () => openSettings();

function openSettings(item) {
  if (!item && monitors.length >= 20) {
    message(
      $('#notice'),
      'Limit reached. Each account can have 20 monitors.',
      true,
    );
    return;
  }
  editing = item;
  settings.reset();
  settings.elements.url.readOnly = Boolean(item);
  if (item) {
    for (const key of ['url', 'interval_seconds', 'failure_threshold'])
      settings.elements[key].value = item[key];
  }
  $('#mode').textContent = item ? 'Edit monitor' : 'Add monitor';
  message($('#result'), '');
  dialog.showModal();
}

$('#cancel').onclick = () => dialog.close();
dialog.oncancel = (event) => {
  if ($('#cancel').disabled) event.preventDefault();
};
settings.onsubmit = (event) => {
  event.preventDefault();
  const fields = settings.elements;
  const body = {
    interval_seconds: fields.interval_seconds.valueAsNumber,
    failure_threshold: fields.failure_threshold.valueAsNumber,
  };
  if (!editing) {
    body.url = fields.url.value;
    if (
      !URL.canParse(body.url) ||
      !/^https?:\/\/[^/?#\\]/.test(body.url) ||
      /[\s\\]/.test(body.url)
    ) {
      message($('#result'), 'Enter a valid HTTP or HTTPS URL.', true);
      return;
    }
  }
  run(
    $('#result'),
    settings.querySelectorAll('button'),
    (signal) =>
      request(
        editing ? '/urls/' + editing.id : '/urls',
        editing ? 'PATCH' : 'POST',
        body,
        signal,
      ),
    (saved) => {
      monitors = monitors.filter((item) => item.id !== saved.id);
      monitors.unshift(saved);
      renderList(saved.id);
      dialog.close();
      message(
        $('#notice'),
        'Saved ' +
          saved.url +
          ' · every ' +
          saved.interval_seconds +
          ' s · threshold ' +
          saved.failure_threshold,
      );
    },
  );
};

function loadStats() {
  const panel = $('#stats');
  if (!date.validity.valid) {
    jobs.get(panel)?.abort();
    message(panel, 'Choose a valid date.', true);
    return;
  }
  const requestedDate = date.value;
  const path = '/urls/' + target.value + '/statistics?date=' + requestedDate;
  run(
    panel,
    [],
    (signal) => request(path, 'GET', undefined, signal),
    (data) => {
      const {
        total_checks: total,
        successful_checks: ok,
        failed_checks: failed,
      } = data;
      panel.textContent = data.date + ' UTC · ' + total + ' checks';
      if (data.date !== requestedDate) {
        const note = document.createElement('p');
        note.textContent =
          'The server returned a different date. These counts are for ' +
          data.date +
          '.';
        panel.append(note);
      }
      const summary = document.createElement('p');
      const success = document.createElement('span');
      const failure = document.createElement('span');
      success.className = 'success';
      failure.className = 'failure';
      success.textContent = ok + ' successful';
      failure.textContent = failed + ' failed';
      summary.append(success, ' · ', failure);
      panel.append(summary);
      if (!total) {
        panel.append('No checks recorded for this day.');
        return;
      }
      const bar = document.createElement('div');
      bar.className = 'bar';
      for (const count of [ok, failed]) {
        const segment = document.createElement('i');
        segment.style.width = (count / total) * 100 + '%';
        bar.append(segment);
      }
      panel.append(bar);
    },
  );
}

function loadDetails() {
  loadStats();
  const panel = $('#alerts');
  run(
    panel,
    [],
    (signal) =>
      request('/urls/' + target.value + '/alerts', 'GET', undefined, signal),
    (alerts) => {
      if (!alerts.length) message(panel, 'No alerts for this monitor.');
      for (const alert of alerts) {
        const entry = document.createElement('p');
        entry.append(
          timestamp(alert.created_at),
          document.createElement('br'),
          alert.failure_count +
            ' failures · threshold ' +
            alert.failure_threshold,
        );
        panel.append(entry);
      }
    },
  );
}
target.onchange = loadDetails;
date.onchange = loadStats;
if (sessionStorage.getItem(sessionKey)) showDashboard();
if (sessionStorage.getItem('expired')) {
  sessionStorage.removeItem('expired');
  message($('#feedback'), 'Session expired. Please sign in again.', true);
}
