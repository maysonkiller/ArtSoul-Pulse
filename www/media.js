const modes = {
  photo: ['Фото', 'Выберите снимки', 'Откройте одно или несколько фото. Передать можно только выбранный снимок.'],
  video: ['Видео', 'Найдите нужный кадр', 'Откройте ролик и остановите его на нужном моменте. Кадр можно сохранить в PNG.'],
  audio: ['Аудио', 'Послушайте запись', 'Выберите аудиофайл из «Файлов». Прослушайте его здесь или поделитесь оригиналом.'],
  camera: ['Камера', 'Фото или видео', 'Откроется камера телефона. После съёмки подтвердите результат для просмотра.']
};

const icons = {
  back: '<path d="M20 12H4m7-7-7 7 7 7"/>',
  photo: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.5"/><path d="m4 18 5-4 3 2 4-5 5 5"/>',
  video: '<rect x="2" y="5" width="20" height="14" rx="3"/><path d="m10 9 5 3-5 3Z"/>',
  audio: '<path d="M3 11v2m3-6v10M9 4v16m3-12v8m3-10v12m3-9v6m3-4v2"/>',
  camera: '<path d="M7 6 9 3h6l2 3h3a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z"/><circle cx="12" cy="13" r="4"/>',
  film: '<rect x="2" y="6" width="13" height="12" rx="3"/><path d="m15 10 6-3v10l-6-3"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>',
  share: '<path d="M12 15V2m-4 4 4-4 4 4M6 10H4v11h16V10h-2"/>',
  chat: '<path d="M3 11a9 8 0 1 1 5 7.2L3 21l1.2-6A8 8 0 0 1 3 11Z"/><path d="M8 11h.2m3.7 0h.2m3.7 0h.2"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  prev: '<path d="m15 6-6 6 6 6"/>',
  next: '<path d="m9 6 6 6-6 6"/>',
  frame: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5"/><circle cx="12" cy="12" r="4"/>',
  save: '<path d="M12 2v13m-5-5 5 5 5-5M4 16v5h16v-5"/>'
};

function el(tag, name, text) {
  const node = document.createElement(tag);
  if (name) node.className = 'pm-' + name;
  if (text) node.textContent = text;
  return node;
}

function icon(name) {
  const wrap = el('span', 'icon');
  wrap.setAttribute('aria-hidden', 'true');
  wrap.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + icons[name] + '</svg>';
  return wrap;
}

function button(label, glyph, click, style = 'button') {
  const node = el('button', style);
  node.type = 'button';
  node.setAttribute('aria-label', label);
  node.append(icon(glyph));
  if (style !== 'round') node.append(document.createTextNode(label));
  node.addEventListener('click', click);
  return node;
}

function bytes(value) {
  const units = ['Б', 'КБ', 'МБ', 'ГБ'];
  let i = 0;
  while (value >= 1024 && i < units.length - 1) { value /= 1024; i++; }
  return value.toLocaleString('ru-RU', {maximumFractionDigits: 1}) + ' ' + units[i];
}

function duration(seconds) {
  if (!Number.isFinite(seconds)) return '';
  const count = Math.floor(seconds);
  return Math.floor(count / 60) + ':' + String(count % 60).padStart(2, '0');
}

function accepts(file, type) {
  if (!file?.size) return false;
  const mime = file.type.toLowerCase();
  if (type === 'photo') return /^image\/(?:bmp|gif|webp|png|jpe?g|avif|heic|heif|tiff)$/.test(mime)
    || (!mime && /\.(?:bmp|gif|webp|png|jpe?g|avif|heic|heif|tiff)$/i.test(file.name));
  if (type === 'video') return mime.startsWith('video/') || (!mime && /\.(?:mp4|mov|m4v|webm)$/i.test(file.name));
  return mime.startsWith('audio/') || (!mime && /\.(?:mp3|wav|m4a|aac|ogg|flac|caf)$/i.test(file.name));
}

export function mountMedia(root, kind, {notify, back, sendImage}) {
  const [title, prompt, hint] = modes[kind];
  const screen = el('section', 'media');
  screen.dataset.mode = kind;
  const header = el('header', 'header');
  const privacy = el('span', 'privacy', 'На устройстве');
  privacy.prepend(icon('lock'));
  const view = el('div', 'view');
  const inputs = el('div');
  inputs.hidden = true;
  let files = [], index = 0, type = kind;
  let currentURL, frameURL, player, revision = 0, closed = false;

  function release() {
    revision++;
    if (player) {
      player.pause();
      player.removeAttribute('src');
      player.load();
      player = null;
    }
    if (currentURL) URL.revokeObjectURL(currentURL);
    if (frameURL) URL.revokeObjectURL(frameURL);
    currentURL = frameURL = null;
    view.replaceChildren();
  }

  function cleanup() {
    if (closed) return;
    closed = true;
    release();
    files = [];
    inputs.replaceChildren();
    screen.remove();
  }

  header.append(button('Назад', 'back', () => { cleanup(); back(); }, 'round'), el('h1', 'title', title), privacy);
  screen.append(header, view, inputs);
  root.replaceChildren(screen);

  function picker(mediaType, capture = false) {
    const input = el('input');
    input.type = 'file';
    input.accept = mediaType === 'photo' ? 'image/*' : mediaType + '/*';
    input.multiple = mediaType === 'photo' && !capture;
    if (capture) input.setAttribute('capture', 'environment');
    input.addEventListener('change', () => {
      if (closed) return;
      const chosen = Array.from(input.files || []);
      input.value = '';
      if (!chosen.length) return;
      const valid = chosen.filter(file => accepts(file, mediaType));
      if (!valid.length) return notify('Выберите непустой файл подходящего формата.');
      if (valid.length < chosen.length) notify('Некоторые файлы не поддерживаются.');
      files = valid;
      type = mediaType;
      show(0);
    });
    inputs.append(input);
    return () => { player?.pause(); input.click(); };
  }

  const pick = kind !== 'camera' && picker(kind);
  const takePhoto = ['photo','camera'].includes(kind) && picker('photo', true);
  const takeVideo = ['video','camera'].includes(kind) && picker('video', true);

  function choices(initial) {
    const actions = el('div', 'actions');
    const style = initial ? 'primary' : 'button';
    if (pick) {
      const label = {photo: 'Выбрать фото', video: 'Выбрать видео', audio: 'Выбрать аудио'}[kind];
      actions.append(button(initial ? label : 'Выбрать заново', kind, pick, style));
    }
    if (takePhoto) actions.append(button('Снять фото', 'camera', takePhoto, pick ? 'button' : style));
    if (takeVideo) actions.append(button('Записать видео', 'film', takeVideo));
    return actions;
  }

  function empty() {
    release();
    const card = el('div', 'welcome');
    const illustration = el('div', 'art');
    illustration.append(icon(kind));
    card.append(illustration, el('h2', 'heading', prompt), el('p', 'hint', hint));
    view.append(card, choices(true), el('p', 'note', 'Просмотр на устройстве. Без вашего действия файлы никуда не отправляются.'));
  }

  function offerChat(container, image) {
    if (typeof sendImage !== 'function') return;
    const send = button('Показать в ChatGPT', 'chat', async () => {
      if (!image.isConnected || !image.naturalWidth) return;
      send.disabled = true;
      player?.pause();
      try {
        await sendImage(image);
      } catch {
        if (image.isConnected) notify('Не удалось передать изображение.');
      } finally {
        send.disabled = false;
      }
    });
    send.hidden = true;
    image.addEventListener('load', () => { send.hidden = false; }, {once: true});
    container.append(send);
  }

  function share(file) {
    const data = {files: [file]};
    const token = revision;
    player?.pause();
    try {
      if (!navigator.share || (navigator.canShare && !navigator.canShare(data))) {
        notify('Этот браузер не может передать файл. Воспользуйтесь «Поделиться» в «Фото» или «Файлах».');
        return;
      }
      navigator.share(data).catch(error => {
        if (error.name !== 'AbortError' && token === revision)
          notify('Не удалось передать файл. Проверьте доступ и формат.');
      });
    } catch {
      notify('Передача этого файла недоступна.');
    }
  }

  function pager() {
    const row = el('div', 'pager');
    const count = el('span', 'count', (index + 1) + ' из ' + files.length);
    count.setAttribute('aria-live', 'polite');
    const turn = step => show((index + step + files.length) % files.length);
    row.append(button('Предыдущее фото', 'prev', () => turn(-1), 'round'), count,
      button('Следующее фото', 'next', () => turn(1), 'round'));
    return row;
  }

  function frameTool(video, token) {
    const panel = el('div', 'capture');
    const result = el('div', 'result');
    const extract = button('Извлечь кадр', 'frame', () => {
      if (video.readyState < 2 || video.seeking || !video.videoWidth || !video.videoHeight)
        return notify('Запустите видео и остановите его на нужном кадре.');
      video.pause();
      const position = video.currentTime;
      const scale = Math.min(1, 3840 / Math.max(video.videoWidth, video.videoHeight),
        Math.sqrt(8294400 / (video.videoWidth * video.videoHeight)));
      const canvas = el('canvas');
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      const size = canvas.width + ' × ' + canvas.height;
      extract.disabled = true;
      const reset = () => { canvas.width = canvas.height = 0; extract.disabled = false; };
      try {
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(blob => {
          reset();
          if (revision !== token) return;
          if (!blob) return notify('Не удалось извлечь кадр в PNG.');
          const frame = new File([blob], 'frame-' + Math.round(position * 1000) + '.png', {type: 'image/png'});
          if (frameURL) URL.revokeObjectURL(frameURL);
          frameURL = URL.createObjectURL(frame);
          const image = el('img', 'frame');
          image.alt = 'Кадр из видео';
          const download = el('a', 'button', 'Сохранить PNG');
          download.prepend(icon('save'));
          download.href = frameURL;
          download.download = frame.name;
          result.replaceChildren(image, el('p', 'note', [duration(position), size, bytes(frame.size)].join(' · ')),
            button('Поделиться кадром', 'share', () => share(frame), 'primary'), download);
          offerChat(result, image);
          image.src = frameURL;
          result.scrollIntoView({block: 'nearest'});
        }, 'image/png');
      } catch {
        reset();
        notify('Не удалось извлечь кадр. Попробуйте другое видео.');
      }
    });
    panel.append(extract, result);
    return panel;
  }

  function show(next) {
    release();
    const token = revision;
    index = next;
    const file = files[index];
    const stage = el('div', 'stage');
    const media = el(type === 'photo' ? 'img' : type, 'preview');
    if (type === 'photo') {
      media.alt = file.name;
    } else {
      player = media;
      media.controls = true;
      media.preload = 'metadata';
      media.playsInline = true;
      if (type === 'audio') {
        stage.classList.add('pm-sound');
        stage.append(icon('audio'));
      }
    }
    const info = el('div', 'info');
    const name = el('bdi', 'filename', file.name);
    const meta = el('p', 'metadata');
    const describe = () => {
      const width = media.naturalWidth || media.videoWidth;
      const height = media.naturalHeight || media.videoHeight;
      meta.textContent = [bytes(file.size), width && height ? width + ' × ' + height : '',
        duration(media.duration), file.lastModified ? new Date(file.lastModified).toLocaleDateString('ru-RU') : '']
        .filter(Boolean).join(' · ');
    };
    describe();
    media.addEventListener(type === 'photo' ? 'load' : 'loadedmetadata', describe);
    media.addEventListener('error', () => {
      if (revision !== token) return;
      stage.replaceChildren(el('p', 'hint', 'Браузер не смог открыть этот формат. Можно поделиться оригиналом.'));
    }, {once: true});
    stage.append(media);
    const text = el('div', 'details');
    text.append(name, meta);
    info.append(text, button('Убрать из просмотра', 'close', () => {
      files.splice(index, 1);
      if (files.length) show(Math.min(index, files.length - 1));
      else empty();
    }, 'round'));
    view.append(stage);
    if (files.length > 1) view.append(pager());
    const label = {photo: 'Поделиться фото', video: 'Поделиться видео', audio: 'Поделиться аудио'}[type];
    view.append(info, button(label, 'share', () => share(file), 'primary'));
    if (type === 'photo') offerChat(view, media);
    if (type === 'video') view.append(frameTool(media, token));
    view.append(el('p', 'note', 'Выберите получателя в меню «Поделиться». В оригинале могут сохраниться дата и геопозиция.'), choices(false));
    currentURL = URL.createObjectURL(file);
    media.src = currentURL;
  }

  empty();
  return cleanup;
}
