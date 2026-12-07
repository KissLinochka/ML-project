import { predict } from './api.js';
import { validate } from './validation.js';
const config = window.KOTOPOLIS_CONFIG;
const isDemo = config.mode === 'demo';
const app = document.querySelector('#app'), modal = document.querySelector('#modal'), loading = document.querySelector('#loading');
const $ = (s, root = document) => root.querySelector(s);
const esc = (x) => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let schema, demo, values = {}, result = null, resultInput = null, busy = false, scenario = 'auto', serverError = null, fieldErrors = {};
let exampleIndex = -1, exampleActive = false;
const testExamples = () => [demo, {Age:28,Previously_Insured:1,Vehicle_Damage:'No'}, {Age:35,Previously_Insured:0,Vehicle_Damage:'No'}, {Age:56,Previously_Insured:0,Vehicle_Damage:'Yes'}, {Age:63,Previously_Insured:1,Vehicle_Damage:'Yes'}];
const labels = { Age: 'Возраст клиента', Previously_Insured: 'Предыдущая автостраховка', Vehicle_Damage: 'Повреждения автомобиля' };
const tips = { Age: 'Укажите возраст клиента в полных годах от 18 до 100 включительно.', Vehicle_Damage: 'Были ли у автомобиля повреждения? Выберите ответ по известным сведениям о клиенте.' };
const titles = { Age: 'О клиенте', Vehicle_Damage: 'Автомобиль', Previously_Insured: 'Страховая история' };
// Use correct Russian age units in the summary.
const ageText = n => `${n} ${n%100>=11&&n%100<=14?'лет':n%10===1?'год':n%10>=2&&n%10<=4?'года':'лет'}`;
const format = (key, val) => val === undefined || val === null || val === '' ? '-' : key === 'Age' ? (Number.isFinite(val)?ageText(val):'-') : (val === 1 || val === 'Yes' ? 'Да' : 'Нет');
const btn = (text, action, primary = false) => `<button type="button" class="btn ${primary ? 'primary' : ''}" data-action="${action}">${text}</button>`;
const asset = name => window.KOTOPOLIS_OFFLINE?.assets?.[name] || `assets/${name}`;
const photo = (name, alt, cls = 'cat-photo') => `<img class="${cls}" src="${asset(name + '.webp')}" alt="${alt}">`;
const route = () => location.hash.slice(1) || 'home';
function navigate(to) { if (busy)
    return; if (location.hash === `#${to}`)
    render();
else
    location.hash = to; }
function clear() { exampleIndex = -1; exampleActive = false; values = {}; result = null; resultInput = null; serverError = null; fieldErrors = {}; }
function showModal(title, body) { if (modal.open)
    modal.close(); $('#modal-title').textContent = title; $('#modal-body').innerHTML = body; modal.showModal(); }
function showHelp() { const topics = [['Оценка заинтересованности', 'Оценка заинтересованности в предложении по версии модели. Это не вероятность покупки полиса. Значение находится в диапазоне от 0 до 1.'], ['Шкала результата', 'Машинка на шкале показывает числовую оценку заинтересованности клиента в предложении автострахования.'], ['Исходные данные', 'Введите три поля: возраст клиента от 18 до 100 лет, наличие предыдущей автостраховки и повреждения автомобиля. Не используйте другие персональные данные клиента.'], ['Ошибки и их решения', '422 - исправьте поля; 503 - модель недоступна; 500 - ошибка сервера; сетевой сбой - проверьте соединение и повторите запрос. Данные в форме сохраняются.']]; showModal('Справка', `<div class="help-grid"><nav class="help-nav" aria-label="Разделы справки">${topics.map(([t], i) => `<button type="button" data-topic="${i}" aria-pressed="${i === 0}">${t}</button>`).join('')}</nav><div class="help-content"><h3>${topics[0][0]}</h3><p>${topics[0][1]}</p></div></div>`); $('#modal-body').onclick = e => { const b = e.target.closest('[data-topic]'); if (!b)
    return; const [t, p] = topics[Number(b.dataset.topic)]; $('.help-content').innerHTML = `<h3>${t}</h3><p>${p}</p>`; for (const x of modal.querySelectorAll('[data-topic]'))
    x.setAttribute('aria-pressed', String(x === b)); }; }
function renderHome() { app.innerHTML = `<section class="hero"><div><h1>Забота - когда к месту</h1><p>Оцените заинтересованность клиента в автостраховании перед обращением к нему</p><div class="buttons">${btn('Начать работу', 'new', true)}${btn('Как работает сервис?', 'how')}</div></div>${photo('cat-home', 'Рыжий кот на уютной улице рядом с зелёной машиной', 'hero-photo')}</section><section id="how" class="panel"><h2>Как работает сервис?</h2><div class="steps"><div class="step"><span class="step-icon" aria-hidden="true">✎</span><div><b>Введите данные</b><p>Ответьте на три коротких вопроса о клиенте.</p></div></div><div class="step"><span class="step-icon" aria-hidden="true">▥</span><div><b>Получите прогноз</b><p>Модель оценит интерес к автострахованию.</p></div></div><div class="step"><span class="step-icon" aria-hidden="true">✓</span><div><b>Примите решение</b><p>Используйте оценку как помощь при обращении к клиенту.</p></div></div></div></section>`; }
function field(key) { const v = values[key], rule = schema.properties[key]; let control; if (key === 'Age')
    control = `<input class="number" id="Age" name="Age" type="number" inputmode="numeric" min="${rule.minimum}" max="${rule.maximum}" step="1" value="${esc(v)}" placeholder="Например, 42" aria-describedby="error-Age" required>`;
else
    control = `<div class="radio-row" role="group" aria-labelledby="label-${key}">${[true, false].map(yes => { const val = key === 'Previously_Insured' ? (yes ? 1 : 0) : (yes ? 'Yes' : 'No'); return `<label class="choice"><input type="radio" name="${key}" value="${val}" ${v === val ? 'checked' : ''} aria-describedby="error-${key}" required><span>${yes ? 'Да' : 'Нет'}</span></label>`; }).join('')}</div>`; return `<section class="panel field-card" data-field="${key}"><h2>${titles[key]}</h2><div class="field-label"><${key === 'Age' ? 'label for="Age"' : 'span'} id="label-${key}">${key === 'Previously_Insured' ? 'Была ли у клиента ранее автостраховка?' : labels[key]}</${key === 'Age' ? 'label' : 'span'}>${key === 'Previously_Insured' ? '' : `<button type="button" class="tip" data-tip="${key}" aria-expanded="false" aria-controls="tip-${key}" aria-label="Подсказка: ${labels[key]}">i</button>`}</div>${key === 'Previously_Insured' ? '' : `<p class="tiptext" id="tip-${key}" hidden>${tips[key]}</p>`}${control}<p id="error-${key}" class="field-error" role="alert" hidden></p></section>`; }
function summary(data) { return Object.keys(labels).map(k => `<dt>${labels[k]}</dt><dd>${esc(format(k, data[k]))}</dd>`).join(''); }
function updateForm() { const count = schema.required.filter(k => values[k] !== undefined && values[k] !== '' && values[k] !== null).length; $('#progress-label').textContent = `Заполнено ${count} из ${schema.required.length} полей`; $('#progress-fill').style.width = `${count / schema.required.length * 100}%`; $('#progress-track').setAttribute('aria-valuenow', count); $('#summary-data').innerHTML = summary(values); for (const key of schema.required) {
    const box = $(`[data-field="${key}"]`), err = $(`#error-${key}`);
    box.classList.toggle('invalid', !!fieldErrors[key]);
    err.textContent = fieldErrors[key] || '';
    err.hidden = !fieldErrors[key];
    for (const input of box.querySelectorAll('input'))
        input.setAttribute('aria-invalid', String(!!fieldErrors[key]));
} const banner = $('#server-alert'); banner.hidden = !serverError; if (serverError) {
    $('#error-title').textContent = serverError.title;
    $('#error-message').textContent = serverError.message;
} $('#submit').textContent = serverError && serverError.status !== 422 ? 'Повторить запрос' : 'Получить прогноз'; }
function renderForm() { app.innerHTML = `<a class="back" href="#home">← На главную</a><div class="heading"><h1>Новая оценка клиента</h1><p>Заполните сведения, необходимые для прогнозирования</p></div><div id="server-alert" class="alert" role="alert" hidden><span aria-hidden="true">⚠</span><div><b id="error-title"></b><p id="error-message"></p></div><button type="button" class="close" data-action="dismiss" aria-label="Закрыть сообщение">×</button></div><div class="progress-wrap"><span id="progress-label"></span><div id="progress-track" class="progress-track" role="progressbar" aria-label="Заполнение формы" aria-valuemin="0" aria-valuemax="${schema.required.length}"><div class="progress-fill" id="progress-fill"></div></div></div><div class="form-grid"><form id="client-form" novalidate><div class="fields">${['Age', 'Vehicle_Damage', 'Previously_Insured'].map(field).join('')}</div><div class="buttons form-actions">${btn('Заполнить для теста', 'fill')}${btn('Очистить', 'clear')}<button id="submit" type="submit" class="btn primary">Получить прогноз</button></div><p id="example-status" class="fine example-status" role="status" ${!exampleActive ? 'hidden' : ''}>${!exampleActive ? '' : `Тестовый пример ${exampleIndex + 1} из 5`}</p>${isDemo ? `<div class="demo-controls"><b>Только для демонстрации интерфейса</b><p>Обычный прогноз использует заранее рассчитанные ответы модели; остальные сценарии имитируются.</p><label for="scenario">Сценарий ответа</label><br><select id="scenario">${[['auto', 'Обычный прогноз'], ['positive', 'Положительный прогноз'], ['negative', 'Отрицательный прогноз'], ['422', 'Ошибка 422'], ['503', 'Ошибка 503'], ['500', 'Ошибка 500'], ['network', 'Сетевой сбой']].map(([v, l]) => `<option value="${v}" ${scenario === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>` : ''}</form><aside class="side">${photo('cat-form', 'Кот-помощник с планшетом', 'cat-photo form-photo')}<div class="panel summary"><h3>Ваши исходные данные</h3><dl id="summary-data"></dl><p class="fine" style="margin-top:10px">Данные не сохраняются в истории.</p></div></aside></div>`; updateForm(); const form = $('#client-form'); form.oninput = e => { const k = e.target.name; if (!schema.required.includes(k))
    return; exampleActive = false; $('#example-status').hidden = true; values[k] = k === 'Age' ? (e.target.value === '' ? '' : e.target.valueAsNumber) : k === 'Previously_Insured' ? Number(e.target.value) : e.target.value; result = null; resultInput = null; delete fieldErrors[k]; serverError = null; updateForm(); }; form.onsubmit = submit; if (isDemo)
    $('#scenario').onchange = e => { scenario = e.target.value; }; }
function renderResult() { const positive = result.prediction === 1; const phrase = positive ? 'Модель прогнозирует заинтересованность' : 'Модель прогнозирует незаинтересованность'; const score = result.score.toFixed(2); app.innerHTML = `<a class="back" href="#home">← На главную</a><div class="${positive ? 'positive' : 'negative'}"><div class="heading"><h1>Результат прогнозирования</h1><p>Оценка заинтересованности клиента в автостраховании.</p></div><div class="result-grid"><div class="result-metrics"><section class="panel score-card"><h2>Оценка заинтересованности</h2><div class="score">${score} / 1</div><p class="fine">Оценка заинтересованности в предложении по версии модели. Это не вероятность покупки полиса.</p></section><section class="panel"><h3>Прогноз модели</h3><div class="class-box"><span class="class-status">${positive ? 'Заинтересован' : 'Не заинтересован'}</span></div></section><section class="panel"><h3>Версия модели</h3><p class="version">${esc(result.model_version)}</p></section></div>${photo(positive ? 'cat-positive' : 'cat-negative', positive ? 'Кот смотрит вверх' : 'Кот отдыхает рядом с автомобилем')}</div><div class="result-lower"><section class="panel"><h2>Шкала результата</h2><div class="road-area"><div class="road" aria-label="Оценка ${score} из 1"><img class="road-car" src="${asset('car.svg')}" style="left:${result.score * 100}%" alt=""><span class="road-label" style="left:${result.score * 100}%">${score}</span></div><div class="road-endpoints"><span>0.00<br>Низкая оценка</span><span style="text-align:right">1.00<br>Высокая оценка</span></div></div></section><section class="panel"><h3 class="recommend">${positive ? '✓' : 'ⓘ'} ${phrase}</h3><p>${positive ? 'Рассмотрите клиента при планировании приоритетных обращений.' : 'Учтите результат при определении приоритета обращения.'} Окончательное решение остаётся за сотрудником.</p></section></div><details class="panel result-inputs"><summary>Исходные данные этого прогноза</summary><dl class="summary" style="display:grid;grid-template-columns:1fr auto;gap:8px">${summary(resultInput)}</dl></details><div class="buttons">${btn('Оценить нового клиента', 'new', true)}${btn('Изменить исходные данные', 'edit')}${btn('На главную', 'home')}</div></div>`; }
async function submit(e) { e.preventDefault(); if (busy)
    return; serverError = null; fieldErrors = validate(values, schema); updateForm(); if (Object.keys(fieldErrors).length) {
    $(`[data-field="${Object.keys(fieldErrors)[0]}"] input`).focus();
    return;
} const payload = Object.fromEntries(schema.required.map(k => [k, values[k]])); result = null; resultInput = null; busy = true; for (const control of app.querySelectorAll('input,button,select'))
    control.disabled = true; loading.showModal(); try {
    result = await predict(payload, config, scenario);
    resultInput = { ...payload };
}
catch (error) {
    const status = error.status ?? 0;
    const messages = { 422: 'Не удалось обработать запрос (код 422)', 503: 'Сервис временно недоступен (ошибка 503)', 500: 'Произошла внутренняя ошибка сервиса (ошибка 500)', 0: 'Не удалось подключиться к сервису' };
    serverError = { status, title: messages[status] || `Не удалось получить прогноз (код ${status})`, message: error.message || 'Попробуйте ещё раз.' };
    if (status === 422) {
        const extra = [];
        for (const f of error.fields || []) {
            if (typeof f?.message !== 'string')
                continue;
            if (schema.required.includes(f.field))
                fieldErrors[f.field] = f.message;
            else
                extra.push(f.message);
        }
        if (extra.length)
            serverError.message += ' ' + extra.join(' ');
    }
}
finally {
    busy = false;
    loading.close();
    if (result)
        navigate('result');
    else {
        if (route() !== 'form')
            navigate('form');
        else
            render();
        $('#server-alert')?.scrollIntoView({ block: 'nearest' });
    }
} }
function render() { if (!schema)
    return; if (busy) {
    if (route() !== 'form')
        location.replace('#form');
    return;
} let page = route(); if (page === 'result' && !result) {
    location.replace('#form');
    return;
} $('#mode').hidden = !isDemo; $('#mode').title = 'Автономная демонстрация. Обычный прогноз рассчитан заранее; принудительные сценарии имитируются.'; $('#modal-body').onclick = null; if (page === 'form')
    renderForm();
else if (page === 'result')
    renderResult();
else
    renderHome(); app.focus({ preventScroll: true }); }
app.addEventListener('click', e => { const tip = e.target.closest('[data-tip]'); if (tip) {
    const p = $(`#tip-${tip.dataset.tip}`);
    p.hidden = !p.hidden;
    tip.setAttribute('aria-expanded', String(!p.hidden));
    return;
} const b = e.target.closest('[data-action]'); if (!b || busy)
    return; switch (b.dataset.action) {
    case 'new':
        clear();
        navigate('form');
        break;
    case 'home':
        clear();
        navigate('home');
        break;
    case 'edit':
        result = null;
        resultInput = null;
        navigate('form');
        break;
    case 'how':
        $('#how')?.scrollIntoView({ behavior: 'smooth' });
        showHelp();
        break;
    case 'fill':
        exampleIndex = (exampleIndex + 1) % 5;
        exampleActive = true;
        values = { ...testExamples()[exampleIndex] };
        result = null;
        resultInput = null;
        serverError = null;
        fieldErrors = {};
        renderForm();
        break;
    case 'clear':
        clear();
        renderForm();
        break;
    case 'dismiss':
        serverError = null;
        updateForm();
        break;
} });
$('#help').onclick = showHelp;
$('.close', modal).onclick = () => modal.close();
modal.addEventListener('click', e => { if (e.target === modal) {
    const r = modal.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
        modal.close();
} });
loading.addEventListener('cancel', e => e.preventDefault());
window.addEventListener('hashchange', () => { if (!busy) {
    modal.close();
    render();
    window.scrollTo(0, 0);
}
else if (route() !== 'form')
    location.replace('#form'); });
async function init() { try {
    if (window.KOTOPOLIS_OFFLINE) {
        ({schema, demo} = window.KOTOPOLIS_OFFLINE);
        render();
        return;
    }
    const responses = await Promise.all(['shared/client-input.schema.json', 'shared/demo-client.json'].map(url => fetch(url)));
    if (responses.some(r => !r.ok))
        throw Error('missing schema');
    [schema, demo] = await Promise.all(responses.map(r => r.json()));
    render();
}
catch {
    app.innerHTML = '<section class="panel"><h1>Не удалось загрузить конфигурацию</h1><p>Запустите приложение через npm run dev и проверьте папку shared.</p></section>';
} }
init();
