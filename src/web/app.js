import { SpineRenderer, atlasPages, frameCount } from './renderer.js';

const byId = id => document.getElementById(id);
const ui = Object.fromEntries([...document.querySelectorAll('[id]')].map(element => [element.id, element]));
const presetGroups = [
  { input: ui.fps, buttons: ui['fps-presets'].querySelectorAll('button'), read: frameRate },
  { input: ui.scale, buttons: ui['scale-presets'].querySelectorAll('button'), read: scalePercent },
];
const versions = ['3.8', '4.0', '4.1', '4.2', '4.3'];
const token = document.querySelector('meta[name=spine-token]').content;
const atlasPattern = /\.atlas(?:\.txt)?$/i;
const skeletonPattern = /\.(?:json|bytes)$/i;
const stem = name => name.replace(/(?:\.(?:skel|json))?\.bytes$|\.json$/i, '');
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const defaultFps = 30;
const defaultScalePercent = 100;
let source, player, animation, properties, measured, measureAbort, exportAbort, outputProject;
let customDestination;
let projects = [], activeProject;
let checked = new Set();
let busy = false, playing = false, frame = 0, renderedFrame = -1, startAt = 0;

async function api(path, { method = 'POST', body, signal } = {}) {
  const response = await fetch('/api/' + path, {
    method, body, signal, headers: { 'X-Spine-Token': token }, cache: 'no-store',
  });
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}));
    throw new Error(problem.error || '本地程序返回错误 ' + response.status);
  }
  return response;
}

function query(path, params) {
  return path + '?' + new URLSearchParams(params);
}

function message(text = '', error = false) {
  ui.status.textContent = text;
  ui.status.hidden = !text;
  ui.status.classList.toggle('error', error);
  updateReturnButton();
}

function updateReturnButton() {
  ui['return-home'].hidden = !source && !busy && !ui.status.classList.contains('error');
  ui['return-home'].disabled = Boolean(exportAbort);
}

function automaticFps(asset = source, renderer = player) {
  const fps = asset?.json?.skeleton?.fps ?? renderer?.data.fps;
  return Number.isInteger(fps) && fps >= 1 && fps <= 120 ? fps : defaultFps;
}

function numberOrDefault(input, fallback) {
  if (input.validity.badInput) return NaN;
  return input.value === '' ? fallback : input.valueAsNumber;
}

function frameRate() {
  return numberOrDefault(ui.fps, automaticFps());
}

function scalePercent() {
  return numberOrDefault(ui.scale, defaultScalePercent);
}

function options() {
  const fps = frameRate();
  const percent = scalePercent();
  if (!Number.isInteger(fps) || fps < 1 || fps > 120) return null;
  if (!Number.isInteger(percent) || percent < 1 || percent > 400) return null;
  return { fps, scale: percent / 100, skin: ui.skin.value };
}

function selection() {
  return player?.animations.filter(item => checked.has(item.name)) ?? [];
}

function updateControls() {
  updateReturnButton();
  ui.fps.placeholder = String(automaticFps());
  ui.scale.placeholder = String(defaultScalePercent);
  const opts = options();
  const selected = selection();
  const frames = opts ? selected.reduce((total, item) => total + frameCount(item.duration, opts.fps), 0) : 0;
  const format = opts && opts.fps + ' FPS · ' + Math.round(opts.scale * 100) + '% · 透明 PNG';
  ui.summary.textContent = !opts ? '帧率须为 1–120，导出分辨率须为 1–400%' : frames > 100000 ?
    '单次最多可导出 100,000 帧' : frames ? selected.length + ' 个动画 · ' + frames.toLocaleString() + ' 帧 · ' + format : format;
  for (const id of ['pick', 'empty-pick', 'pick-folder', 'empty-folder', 'variant', 'version', 'alpha', 'pick-atlas', 'fps', 'scale', 'skin']) ui[id].disabled = busy;
  for (const { buttons, read } of presetGroups) {
    const value = read();
    for (const preset of buttons) {
      preset.disabled = busy;
      preset.setAttribute('aria-pressed', String(Number(preset.dataset.value) === value));
    }
  }
  for (const control of ui.animations.querySelectorAll('button, input')) control.disabled = busy;
  for (const control of ui.projects.querySelectorAll('button, input')) control.disabled = busy;
  const selectedProjects = projects.filter(project => project.selected);
  const needsFolder = ui['output-custom'].checked && !customDestination;
  ui['custom-location'].hidden = !ui['output-custom'].checked;
  ui['output-path'].textContent = customDestination?.path ?? '尚未选择文件夹';
  for (const id of ['output-default', 'output-custom', 'pick-output']) ui[id].disabled = busy;
  ui['export-batch'].hidden = projects.length < 2;
  ui['export-batch'].disabled = busy || needsFolder || !opts || !selectedProjects.length;
  ui['export-batch'].textContent = '批量导出（' + selectedProjects.length + '）';
  ui['open-project'].hidden = !outputProject || busy;
  ui['select-all'].disabled = busy || !player;
  ui['select-all'].textContent = player && checked.size === player.animations.length ? '取消全选' : '全选';
  ui.export.disabled = busy || needsFolder || !frames || frames > 100000;
  ui.play.disabled = busy || !measured;
  ui.timeline.disabled = busy || !measured;
}

function setPlaying(next) {
  playing = next;
  ui.play.textContent = next ? 'Ⅱ' : '▶';
  ui.play.setAttribute('aria-label', next ? '暂停' : '播放');
  if (next) startAt = performance.now() - frame * 1000 / properties.fps;
}

function assetReader(info) {
  return name => api(query('asset', { id: info.id, name }), { method: 'GET' }).then(response => response.blob());
}

function atlasFromNative(info, name) {
  return { label: name, read: assetReader(info) };
}

function matchAtlas(names, skeletonName, allowSingleFallback = true) {
  const matching = names.filter(name => same(name.replace(atlasPattern, ''), stem(skeletonName)));
  if (matching.length) return matching.find(name => /\.atlas$/i.test(name)) ?? matching[0];
  const sharedStem = stem(skeletonName).replace(/-(pro|ess|essential)$/i, '');
  if (!same(sharedStem, stem(skeletonName))) {
    const shared = names.filter(name => same(name.replace(atlasPattern, ''), sharedStem));
    if (shared.length) return shared.find(name => /\.atlas$/i.test(name)) ?? shared[0];
  }
  return allowSingleFallback && names.length === 1 ? names[0] : null;
}

async function chooseSkeleton() {
  const info = await (await api(query('pick', { kind: 'json' }))).json();
  if (!info) return;
  const blob = await assetReader(info)(info.name);
  const atlas = matchAtlas(info.atlases, info.name);
  projects = [];
  activeProject = null;
  ui['variant-row'].hidden = true;
  showProjects();
  await setSource(info.name, blob, atlas ? atlasFromNative(info, atlas) : null);
}

async function chooseAtlas() {
  const info = await (await api(query('pick', { kind: 'atlas' }))).json();
  if (!info || !source) return;
  source.atlas = atlasFromNative(info, info.name);
  if (activeProject) activeProject.manualAtlas = source.atlas;
  await reloadSource();
}

function binaryVersion(bytes) {
  // Binary strings start with a varint containing the UTF-8 byte count plus one.
  function stringAt(offset) {
    let length = 0;
    for (let shift = 0; shift < 35 && offset < bytes.length; shift += 7) {
      const byte = bytes[offset++];
      length += (byte & 127) * 2 ** shift;
      if (byte & 128) continue;
      const end = offset + Math.max(0, length - 1);
      return end <= bytes.length ? { start: offset, end } : null;
    }
    return null;
  }

  // 4.x starts with an eight-byte hash; 3.x starts with a length-prefixed hash.
  const legacyHash = stringAt(0);
  for (const [offset, pattern] of [[8, /^[4-9]\.\d+\.\d+(?:[-+][\w.-]+)?$/],
    [legacyHash?.end, /^[1-3]\.\d+\.\d+(?:[-+][\w.-]+)?$/]]) {
    const field = stringAt(offset);
    if (!field || field.end - field.start > 64) continue;
    const version = new TextDecoder().decode(bytes.subarray(field.start, field.end));
    if (pattern.test(version)) return version;
  }
  return '';
}

async function readSkeleton(name, blob) {
  if (/\.bytes$/i.test(name)) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const version = binaryVersion(bytes);
    if (version) return { bytes, version };
  }
  let json;
  try {
    json = JSON.parse(await blob.text());
  } catch {
    throw new Error('无法读取骨骼数据。请选择 Spine 导出的 .json 或 .bytes 文件。');
  }
  if (!Array.isArray(json?.bones)) return null;
  if (!json.bones.length || !json.animations) throw new Error('文件缺少 Spine 骨骼或动画数据。');
  return { json, version: typeof json.skeleton?.spine === 'string' ? json.skeleton.spine : '' };
}

async function setSource(name, blob, atlas, data) {
  source = { name, atlas };
  outputProject = null;
  resetPlayer();
  ui['source-name'].textContent = name;
  ui['atlas-row'].hidden = false;
  ui['atlas-name'].textContent = atlas?.label ?? '未匹配到 Atlas';
  const skeleton = data ?? await readSkeleton(name, blob);
  if (!skeleton) throw new Error('文件缺少 Spine 骨骼或动画数据。');
  Object.assign(source, skeleton);
  await reloadSource();
}

function resetPlayer() {
  measureAbort?.abort();
  setPlaying(false);
  measured = properties = animation = null;
  if (player) player.dispose();
  player = null;
  checked = new Set();
  ui['canvas-host'].replaceChildren();
  ui['canvas-host'].hidden = true;
  ui['empty-state'].hidden = false;
  ui['project-name'].textContent = '';
  ui['animation-count'].textContent = '';
  ui['skin-row'].hidden = true;
  const placeholder = document.createElement('p');
  placeholder.className = 'placeholder';
  placeholder.textContent = '导入后显示动画列表';
  ui.animations.replaceChildren(placeholder);
  ui.timeline.value = 0;
  ui.timeline.max = 0;
  ui.time.value = '0.00 / 0.00 s';
}

function resolveVersion(declared, manual) {
  const minor = declared.match(/^(\d+\.\d+)(?:\.|$)/)?.[1];
  if (minor && !versions.includes(minor)) {
    throw new Error('当前不支持 Spine ' + declared + '。可选版本为 ' + versions.join('、') + '。');
  }
  if (minor && manual !== 'auto' && minor !== manual) {
    throw new Error('素材使用 Spine ' + minor + '，当前选择 ' + manual + '。请在「高级选项」中选择匹配的版本或自动识别。');
  }
  if (manual === 'auto' && !minor) throw new Error('无法识别 Spine 版本。请在「高级选项」中手动选择素材的导出版本。');
  return manual === 'auto' ? minor : manual;
}

function rememberProject() {
  if (activeProject && player) {
    activeProject.preview = { animation: animation?.name, skin: ui.skin.value, checked: new Set(checked) };
  }
}

async function createPlayer(asset, version, alpha, canvas) {
  if (!asset.atlas) throw new Error('请点击「选择 Atlas」，为当前工程补充图集。');
  const atlas = await (await asset.atlas.read(asset.atlas.label)).text();
  return SpineRenderer.create(canvas, version, asset.bytes ?? asset.json, atlas, asset.atlas.read, alpha);
}

async function reloadSource() {
  const project = activeProject;
  if (project) {
    rememberProject();
    project.version = ui.version.value;
    project.alpha = ui.alpha.value;
  }
  try {
    await loadSource(project?.preview);
    if (project && player) project.issue = '';
  } catch (error) {
    if (project) project.issue = error.message;
    throw error;
  } finally {
    if (project) showProjects();
  }
}

async function loadSource(savedPreview) {
  if (!source?.json && !source?.bytes) return;
  const previous = savedPreview ?? (player ? { animation: animation?.name, skin: ui.skin.value, checked: new Set(checked) } : null);
  resetPlayer();
  ui['atlas-name'].textContent = source.atlas?.label ?? '未匹配到 Atlas';
  ui['version-note'].textContent = source.version ? '素材版本 ' + source.version : '素材没有声明 Spine 版本';
  const version = resolveVersion(source.version, ui.version.value);

  message('正在读取素材…');
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-label', 'Spine 动画画面');
  player = await createPlayer(source, version, ui.alpha.value, canvas);
  checked = new Set(player.animations.filter(item => !previous || previous.checked.has(item.name)).map(item => item.name));
  animation = player.animations.find(item => item.name === previous?.animation) ?? player.animations[0];
  ui['empty-state'].hidden = true;
  ui['canvas-host'].hidden = false;
  ui['canvas-host'].replaceChildren(canvas);
  ui['project-name'].textContent = stem(source.name);
  ui['version-note'].textContent += ' · 使用 ' + version + ' Runtime';
  ui.skin.replaceChildren(new Option('默认设置', ''));
  for (const skin of player.data.skins) ui.skin.add(new Option(skin.name, skin.name));
  ui.skin.value = previous?.skin ?? '';
  if (ui.skin.selectedIndex < 0) ui.skin.value = '';
  ui['skin-row'].hidden = !player.data.skins.length;
  showAnimations();
  await preparePreview(true);
  message();
}

function showAnimations() {
  ui['animation-count'].textContent = '(' + player.animations.length + ')';
  ui.animations.replaceChildren(...player.animations.map(item => {
    const row = document.createElement('div');
    row.className = 'animation' + (animation === item ? ' active' : '');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = checked.has(item.name);
    box.setAttribute('aria-label', '导出 ' + item.name);
    box.onchange = () => {
      if (box.checked) checked.add(item.name);
      else checked.delete(item.name);
      updateControls();
    };
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = item.name;
    button.title = item.name;
    button.setAttribute('aria-pressed', String(animation === item));
    button.onclick = () => {
      animation = item;
      for (const line of ui.animations.children) {
        const active = line === row;
        line.classList.toggle('active', active);
        line.querySelector('button').setAttribute('aria-pressed', String(active));
      }
      void refreshPreview(true);
    };
    const duration = document.createElement('small');
    duration.textContent = item.duration.toFixed(2) + ' s';
    row.append(box, button, duration);
    return row;
  }));
}

function dimensions(bounds, scale, padding) {
  return {
    width: Math.ceil(bounds.width * scale) + padding * 2,
    height: Math.ceil(bounds.height * scale) + padding * 2,
  };
}

async function preparePreview(resume) {
  measureAbort?.abort();
  setPlaying(false);
  measured = null;
  const opts = options();
  if (!player || !animation || !opts) { updateControls(); return; }
  const count = frameCount(animation.duration, opts.fps);
  if (count > 100000) { updateControls(); return; }
  const controller = new AbortController();
  measureAbort = controller;
  const active = player, item = animation;
  properties = { ...opts, count };
  const previewSampler = Object.create(active);
  const bounds = await previewSampler.measure(item, opts.skin, opts.fps, count, controller.signal);
  if (controller.signal.aborted) return;
  frame = 0;
  renderedFrame = -1;
  measured = bounds;
  ui.timeline.max = count - 1;
  drawPreview(0);
  if (resume && count > 1) setPlaying(true);
  updateControls();
}

function drawPreview(next) {
  if (next === renderedFrame) return;
  if (renderedFrame < 0 || next < renderedFrame) {
    player.start(animation, properties.skin);
    renderedFrame = -1;
  }
  while (renderedFrame < next) player.sample(++renderedFrame / properties.fps);

  const scale = Math.min(1024 / measured.width, 1024 / measured.height, Math.max(1, properties.scale));
  const size = dimensions(measured, scale, 16);
  player.draw(measured, scale, size.width, size.height);
  frame = next;
  ui.timeline.value = next;
  ui.time.value = (next / properties.fps).toFixed(2) + ' / ' + animation.duration.toFixed(2) + ' s';
}

function tick(now) {
  if (playing && measured && !busy) {
    try {
      const next = Math.floor((now - startAt) * properties.fps / 1000) % properties.count;
      if (next >= 0) drawPreview(next);
    } catch (error) {
      setPlaying(false);
      message(error.message, true);
    }
  }
  requestAnimationFrame(tick);
}

async function refreshPreview(resume) {
  try { await preparePreview(resume); }
  catch (error) { if (error.name !== 'AbortError') message(error.message, true); }
}

async function exclusive(operation) {
  if (busy) return;
  busy = true;
  updateControls();
  try { await operation(); }
  catch (error) { message(error.message, true); }
  finally { busy = false; updateControls(); }
}

function previewPng(canvas) {
  return new Promise((resolve, reject) => canvas.toBlob(blob =>
    blob ? resolve(blob) : reject(new Error('浏览器无法编码 PNG。')), 'image/png'));
}

async function exportFrames() {
  const opts = options();
  const items = selection();
  if (!opts || !items.length) return;
  await runExport(async (signal, destination) => {
    const result = await writeProject(player, source.name, items, opts, signal, destination);
    outputProject = { project: result.folder, destination: destination?.id ?? '' };
    const location = destination ? destination.path.replace(/\\$/, '') + '\\' : 'outputs/';
    message('已导出 ' + result.total + ' 帧 · ' + location + result.folder);
  });
}

async function runExport(operation) {
  const destination = ui['output-custom'].checked ? customDestination : null;
  if (ui['output-custom'].checked && !destination) return;
  const resume = playing;
  measureAbort?.abort();
  setPlaying(false);
  const controller = new AbortController();
  const signal = controller.signal;
  exportAbort = controller;
  updateReturnButton();
  outputProject = null;
  ui.progress.hidden = false;
  ui.progress.value = 0;
  ui.cancel.hidden = false;
  try { await operation(signal, destination); }
  catch (error) {
    if (signal.aborted && error.name === 'AbortError') message('已取消导出。');
    else throw error;
  } finally {
    exportAbort = null;
    ui.cancel.hidden = true;
    ui.cancel.disabled = false;
    ui.progress.hidden = true;
    await refreshPreview(resume);
  }
}

async function writeProject(renderer, name, items, opts, signal, destination, label = '') {
  let job;
  const counts = items.map(item => frameCount(item.duration, opts.fps));
  const total = counts.reduce((a, b) => a + b, 0);
  const suffix = label ? ' · ' + label : '';
  ui.progress.max = total;
  ui.progress.value = 0;
  try {
    signal.throwIfAborted();
    const data = await api('start', { body: JSON.stringify({
      project: stem(name), names: items.map(item => item.name), counts, destination: destination?.id,
    }) });
    job = (await data.json()).id;
    const maxCanvas = renderer.maxCanvas();
    let done = 0;
    for (const [index, item] of items.entries()) {
      message('正在计算画布 · ' + item.name + suffix);
      const bounds = await renderer.measure(item, opts.skin, opts.fps, counts[index], signal);
      const { width, height } = dimensions(bounds, opts.scale, 2);
      if (width > maxCanvas || height > maxCanvas) {
        throw new Error(item.name + ' 的输出为 ' + width + ' × ' + height + '，超出画布上限 ' +
          maxCanvas + ' px。请降低导出分辨率。');
      }
      renderer.start(item, opts.skin);
      for (let indexInAnimation = 0; indexInAnimation < counts[index]; indexInAnimation++) {
        signal.throwIfAborted();
        renderer.sample(indexInAnimation / opts.fps);
        renderer.draw(bounds, opts.scale, width, height);
        const body = await previewPng(renderer.canvas);
        await api(query('frame', { id: job, animation: index, frame: indexInAnimation }), { body, signal });
        ui.progress.value = ++done;
        message('正在导出 ' + done + ' / ' + total + ' 帧 · ' + item.name + suffix);
      }
    }
    signal.throwIfAborted();
    const folder = (await (await api(query('finish', { id: job }))).json()).project;
    job = null;
    return { folder, total };
  } catch (error) {
    if (job) {
      await api(query('cancel', { id: job })).catch(() => {
        throw new Error('导出中断，临时文件清理失败。');
      });
    }
    throw error;
  }
}

async function exportBatch() {
  const opts = options();
  if (!opts) return;
  rememberProject();
  const selected = projects.filter(project => project.selected);
  await runExport(async (signal, destination) => {
    let completed = 0, frames = 0, skipped = 0;
    const failures = [];
    for (const [index, project] of selected.entries()) {
      if (signal.aborted) break;
      let renderer;
      try {
        const label = '工程 ' + (index + 1) + ' / ' + selected.length + ' · ' + project.path;
        message('正在处理' + label);
        const variant = project.variants[project.index];
        if (variant.error) throw new Error(variant.error);
        const asset = { ...variant.data, atlas: project.manualAtlas ?? variant.atlas };
        const version = resolveVersion(asset.version, project.version);
        renderer = await createPlayer(asset, version, project.alpha, document.createElement('canvas'));
        project.issue = '';
        const preview = project.preview;
        const animations = renderer.animations.filter(item => !preview || preview.checked.has(item.name));
        if (!animations.length) { skipped++; continue; }
        const fps = ui.fps.value === '' ? automaticFps(asset, renderer) : opts.fps;
        const result = await writeProject(renderer, variant.file.name, animations,
          { ...opts, fps, skin: preview?.skin ?? '' }, signal, destination, label);
        completed++;
        frames += result.total;
      } catch (error) {
        if (error.name === 'AbortError' && signal.aborted) break;
        project.issue = error.message;
        failures.push(project.path + '：' + error.message);
      } finally {
        renderer?.dispose();
        showProjects();
      }
    }
    if (completed) outputProject = { destination: destination?.id ?? '' };
    const summary = (signal.aborted ? '已取消。' : '') + '已导出 ' + completed + ' / ' + selected.length +
      ' 个工程，共 ' + frames + ' 帧。' + (skipped ? ' ' + skipped + ' 个工程未勾选动画。' : '');
    const location = completed ? ' 保存位置 · ' + (destination?.path ?? 'outputs') : '';
    message(summary + location + (failures.length ? ' ' + failures.length + ' 个失败：' + failures.join('；') : ''), Boolean(failures.length));
  });
}

async function walk(entry, prefix = '') {
  if (entry.isFile) return new Promise((resolve, reject) => entry.file(
    file => resolve([{ path: prefix + file.name, file }]), reject));
  const reader = entry.createReader();
  const children = [];
  for (;;) {
    const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
    if (!batch.length) break;
    children.push(...batch);
  }
  return (await Promise.all(children.map(child => walk(child, prefix + entry.name + '/')))).flat();
}

const folderOf = path => path.slice(0, path.lastIndexOf('/') + 1);

function localAtlas(atlas, files) {
  return {
    label: atlas.file.name,
    async read(name) {
      if (name === atlas.file.name) return atlas.file;
      const relative = name.replaceAll('\\', '/');
      const parts = [];
      for (const part of (folderOf(atlas.path) + relative).split('/')) {
        if (part === '..') parts.pop();
        else if (part && part !== '.') parts.push(part);
      }
      const file = files.get(parts.join('/').toLowerCase());
      if (file) return file;
      throw new Error('找不到图集图片 ' + name + '。请拖入完整素材文件夹。');
    },
  };
}

function showProjects() {
  ui['projects-section'].hidden = !projects.length;
  ui['project-count'].textContent = '(' + projects.length + ')';
  ui.projects.replaceChildren(...projects.map(project => {
    const row = document.createElement('div');
    row.className = 'project' + (project === activeProject ? ' active' : '');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = project.selected;
    box.disabled = busy;
    box.setAttribute('aria-label', '批量导出 ' + project.path);
    box.onchange = () => { project.selected = box.checked; updateControls(); };
    const button = document.createElement('button');
    button.type = 'button';
    button.disabled = busy;
    button.setAttribute('aria-pressed', String(project === activeProject));
    button.onclick = () => exclusive(() => selectProject(project));
    const name = document.createElement('span');
    name.textContent = project.path;
    const status = document.createElement('small');
    status.textContent = project.issue || '素材齐全';
    status.classList.toggle('error', Boolean(project.issue));
    button.append(name, status);
    row.append(box, button);
    return row;
  }));
}

async function selectProject(project, index = project.index) {
  if (project.index === index) rememberProject();
  else {
    project.index = index;
    project.preview = null;
  }
  activeProject = project;
  ui.version.value = project.version;
  ui.alpha.value = project.alpha;
  ui.variant.replaceChildren(...project.variants.map((variant, index) => new Option(variant.file.name, index)));
  ui.variant.value = project.index;
  ui['variant-row'].hidden = project.variants.length < 2;
  const variant = project.variants[project.index];
  showProjects();
  try {
    await setSource(variant.file.name, variant.file, project.manualAtlas ?? variant.atlas, variant.data);
  } catch (error) {
    project.issue = variant.error || (!project.manualAtlas && !variant.atlas && variant.issue) || error.message;
    showProjects();
    message(project.issue, true);
  }
}

async function scanProjects(items) {
  message('正在扫描文件夹中的 Spine 工程…');
  const files = new Map(items.map(item => [item.path.toLowerCase(), item.file]));
  const atlases = new Map();
  const grouped = new Map();
  for (const item of items) {
    const folder = folderOf(item.path).toLowerCase();
    if (atlasPattern.test(item.file.name)) {
      if (!atlases.has(folder)) atlases.set(folder, []);
      atlases.get(folder).push(item);
    }
    if (!skeletonPattern.test(item.file.name)) continue;
    const path = folderOf(item.path) + stem(item.file.name);
    const key = path.toLowerCase();
    if (!grouped.has(key)) grouped.set(key, { path, folder, variants: [], index: 0, version: 'auto', alpha: 'auto' });
    grouped.get(key).variants.push(item);
  }
  const found = [];
  const projectsPerFolder = new Map();
  for (const project of grouped.values()) {
    project.variants.sort((a, b) => Number(!/\.json$/i.test(a.file.name)) - Number(!/\.json$/i.test(b.file.name)));
    for (const variant of project.variants) {
      try {
        variant.data = await readSkeleton(variant.file.name, variant.file);
      } catch (error) {
        variant.error = error.message;
      }
    }
    project.variants = project.variants.filter(variant => variant.data || variant.error);
    if (!project.variants.length) continue;
    if (project.variants.some(variant => variant.data)) {
      projectsPerFolder.set(project.folder, (projectsPerFolder.get(project.folder) ?? 0) + 1);
    }
    found.push(project);
  }
  for (const project of found) {
    const candidates = atlases.get(project.folder) ??
      (found.length === 1 ? [...atlases.values()].flat() : []);
    const canUseUnmatchedAtlas = projectsPerFolder.get(project.folder) === 1;
    for (const variant of project.variants) {
      if (!variant.data) continue;
      const exact = matchAtlas(candidates.map(item => item.file.name), variant.file.name, canUseUnmatchedAtlas);
      const atlas = candidates.find(item => item.file.name === exact);
      try {
        if (!atlas) throw new Error(candidates.length > 1 ? '有多个 Atlas，请为该工程选择图集。' :
          '未匹配到 Atlas，请为该工程选择图集。');
        variant.atlas = localAtlas(atlas, files);
        const version = resolveVersion(variant.data.version, 'auto');
        const pages = await atlasPages(version, await atlas.file.text());
        if (!pages.length) throw new Error('图集没有声明任何图片。');
        for (const page of pages) await variant.atlas.read(page.name);
      } catch (error) {
        variant.issue = error.message;
      }
    }
    project.index = Math.max(0, project.variants.findIndex(variant => variant.data));
    const preferred = project.variants[project.index];
    project.issue = preferred.error || preferred.issue || '';
    project.selected = !project.issue;
  }
  if (!found.length) throw new Error('未找到 Spine 骨骼数据文件（.json 或 .bytes）。');
  projects = found.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
  activeProject = null;
  await selectProject(projects.find(project => project.selected) ?? projects[0]);
}

async function dropped(entries, files) {
  const items = entries.length ? (await Promise.all(entries.map(entry => walk(entry)))).flat() :
    files.map(file => ({ path: file.name, file }));
  await scanProjects(items);
}

for (const id of ['pick', 'empty-pick']) byId(id).onclick = () => exclusive(chooseSkeleton);
ui['pick-atlas'].onclick = () => exclusive(chooseAtlas);
ui.version.onchange = ui.alpha.onchange = () => exclusive(reloadSource);
for (const id of ['pick-folder', 'empty-folder']) ui[id].onclick = () => ui['folder-input'].click();
ui['folder-input'].onchange = event => {
  const files = Array.from(event.target.files, file => ({ path: file.webkitRelativePath || file.name, file }));
  event.target.value = '';
  if (files.length) void exclusive(() => scanProjects(files));
};
ui.variant.onchange = () => exclusive(() => selectProject(activeProject, Number(ui.variant.value)));
ui.skin.onchange = () => refreshPreview(playing);
ui.fps.onchange = () => refreshPreview(playing);
ui.scale.onchange = () => refreshPreview(playing);
ui.fps.oninput = ui.scale.oninput = updateControls;
for (const { input, buttons } of presetGroups) {
  for (const preset of buttons) {
    preset.onclick = () => {
      input.value = preset.dataset.value;
      updateControls();
      void refreshPreview(playing);
    };
  }
}
ui.play.onclick = () => setPlaying(!playing);
ui.timeline.oninput = () => {
  setPlaying(false);
  try { drawPreview(Number(ui.timeline.value)); }
  catch (error) { message(error.message, true); }
};
ui['select-all'].onclick = () => {
  checked = new Set(checked.size === player.animations.length ? [] : player.animations.map(item => item.name));
  showAnimations();
  updateControls();
};
ui.export.onclick = () => exclusive(exportFrames);
ui['export-batch'].onclick = () => exclusive(exportBatch);
ui.cancel.onclick = () => exportAbort?.abort();
ui['return-home'].onclick = () => {
  if (!exportAbort) window.location.replace('/');
};
ui['open-output'].onclick = () => api('open').catch(error => message(error.message, true));
ui['open-project'].onclick = () => api(query('open', outputProject)).catch(error => message(error.message, true));
ui['output-default'].onchange = ui['output-custom'].onchange = updateControls;
ui['pick-output'].onclick = () => exclusive(async () => {
  const folder = await (await api(query('pick', { kind: 'output' }))).json();
  if (folder) customDestination = folder;
});

const drop = ui['drop-zone'];
for (const event of ['dragenter', 'dragover']) {
  drop.addEventListener(event, action => {
    action.preventDefault();
    action.dataTransfer.dropEffect = busy ? 'none' : 'copy';
    if (!busy) drop.classList.add('dragging');
  });
}
drop.addEventListener('dragleave', event => { if (!drop.contains(event.relatedTarget)) drop.classList.remove('dragging'); });
window.addEventListener('dragover', event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); });
window.addEventListener('drop', event => event.preventDefault());
drop.addEventListener('drop', event => {
  event.preventDefault();
  drop.classList.remove('dragging');
  const entries = Array.from(event.dataTransfer.items, item => item.webkitGetAsEntry?.()).filter(Boolean);
  const files = Array.from(event.dataTransfer.files);
  void exclusive(() => dropped(entries, files));
});
window.addEventListener('beforeunload', event => {
  if (exportAbort) { event.preventDefault(); event.returnValue = ''; }
});

updateControls();
requestAnimationFrame(tick);
