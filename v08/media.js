import {isEN, locale, t} from './locale.js';

const modes = {
  photo: [t('Фото','Photos'), t('Выберите снимки','Choose photos'),
    t('Откройте одно или несколько фото. Передать можно только выбранный снимок.',
      'Open one or more photos. Only the photo on screen can be shared.')],
  video: [t('Видео','Videos'), t('Найдите нужный кадр','Find a frame'),
    t('Выберите один или несколько роликов. Остановите видео на нужном моменте, чтобы сохранить кадр в PNG.',
      'Choose one or more videos. Pause a video to save a frame as a PNG.')],
  audio: [t('Аудио','Audio'), t('Послушайте запись','Listen to a recording'),
    t('Выберите один файл или несколько для списка воспроизведения.',
      'Choose one audio file or select several to make a playlist.')],
  camera: [t('Камера','Camera'), t('Фото или видео','Photo or video'),
    t('Откроется камера телефона. После съёмки подтвердите результат для просмотра.',
      'Use your phone’s camera, then confirm the photo or video to preview it here.')]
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
  shuffle: '<path d="M3 6h2c5 0 7 12 13 12h3m-3-3 3 3-3 3M3 18h2c2 0 4-2 5-4m4-6q2-2 4-2h3m-3-3 3 3-3 3"/>',
  repeat: '<path d="M4 10V8a3 3 0 0 1 3-3h13l-3-3m3 3-3 3m3 6v2a3 3 0 0 1-3 3H4l3 3m-3-3 3-3m4-5 1-1v4"/>',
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
  const units = isEN ? ['B', 'KB', 'MB', 'GB'] : ['Б', 'КБ', 'МБ', 'ГБ'];
  let i = 0;
  while (value >= 1024 && i < units.length - 1) { value /= 1024; i++; }
  return value.toLocaleString(locale, {maximumFractionDigits: 1}) + ' ' + units[i];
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

// Voice and physical controls operate the same currently mounted local player.
let activeCommand;
export function mediaCommand(action) {
  return activeCommand?.(action) ?? '';
}

export function mountMedia(root, kind, {notify, back, sendImage}) {
  const [title, prompt, hint] = modes[kind];
  const screen = el('section', 'media');
  screen.dataset.mode = kind;
  const header = el('header', 'header');
  const privacy = el('span', 'privacy', t('На устройстве', 'On device'));
  privacy.prepend(icon('lock'));
  const view = el('div', 'view');
  const inputs = el('div');
  inputs.hidden = true;
  let files = [], index = 0, type = kind;
  let currentURL, frameURL, player, control, revision = 0, closed = false;

  function releaseFiles() {
    revision++;
    if (currentURL) URL.revokeObjectURL(currentURL);
    if (frameURL) URL.revokeObjectURL(frameURL);
    currentURL = frameURL = null;
  }

  function release() {
    if (control === activeCommand) activeCommand = undefined;
    control = undefined;
    if (player) {
      player.pause();
      player.removeAttribute('src');
      player.load();
      player = null;
    }
    releaseFiles();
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

  header.append(button(t('Назад', 'Back'), 'back', () => { cleanup(); back(); }, 'round'), el('h1', 'title', title), privacy);
  screen.append(header, view, inputs);
  root.replaceChildren(screen);

  function picker(mediaType, capture = false) {
    const input = el('input');
    input.type = 'file';
    input.accept = mediaType === 'photo' ? 'image/*' : mediaType + '/*';
    input.multiple = !capture;
    if (capture) input.setAttribute('capture', 'environment');
    input.addEventListener('change', () => {
      if (closed) return;
      const chosen = Array.from(input.files || []);
      input.value = '';
      if (!chosen.length) return;
      const valid = chosen.filter(file => accepts(file, mediaType));
      if (!valid.length) return notify(t('Выберите непустой файл подходящего формата.', 'Choose a non-empty file in a supported format.'));
      if (valid.length < chosen.length) notify(t('Некоторые файлы не поддерживаются.', 'Some files are unsupported.'));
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
      const label = {photo: t('Выбрать фото', 'Choose photos'), video: t('Выбрать видео', 'Choose videos'), audio: t('Выбрать аудио', 'Choose audio')}[kind];
      actions.append(button(initial ? label : t('Выбрать заново', 'Choose again'), kind, pick, style));
    }
    if (takePhoto) actions.append(button(t('Снять фото', 'Take a photo'), 'camera', takePhoto, pick ? 'button' : style));
    if (takeVideo) actions.append(button(t('Записать видео', 'Record video'), 'film', takeVideo));
    return actions;
  }

  function empty() {
    release();
    const card = el('div', 'welcome');
    const illustration = el('div', 'art');
    illustration.append(icon(kind));
    card.append(illustration, el('h2', 'heading', prompt), el('p', 'hint', hint));
    view.append(card, choices(true), el('p', 'note', t('Просмотр на устройстве. Без вашего действия файлы никуда не отправляются.', 'Files stay on your device unless you choose to share them.')));
  }

  function offerChat(container, image) {
    if (typeof sendImage !== 'function') return;
    const send = button(t('Показать в ChatGPT', 'Show in ChatGPT'), 'chat', async () => {
      if (!image.isConnected || !image.naturalWidth) return;
      send.disabled = true;
      player?.pause();
      try {
        await sendImage(image);
      } catch {
        if (image.isConnected) notify(t('Не удалось передать изображение.', 'Could not share the image.'));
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
        notify(t('Этот браузер не может передать файл. Воспользуйтесь «Поделиться» в «Фото» или «Файлах».', 'This browser cannot share the file. Try Share in Photos or Files.'));
        return;
      }
      navigator.share(data).catch(error => {
        if (error.name !== 'AbortError' && token === revision)
          notify(t('Не удалось передать файл. Проверьте доступ и формат.', 'Could not share the file. Check access and file format.'));
      });
    } catch {
      notify(t('Передача этого файла недоступна.', 'This file cannot be shared.'));
    }
  }

  function frameTool(video, token) {
    const panel = el('div', 'capture');
    const result = el('div', 'result');
    const extract = button(t('Извлечь кадр', 'Extract frame'), 'frame', () => {
      if (video.readyState < 2 || video.seeking || !video.videoWidth || !video.videoHeight)
        return notify(t('Запустите видео и остановите его на нужном кадре.', 'Play the video and pause on the frame you want.'));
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
          if (!blob) return notify(t('Не удалось извлечь кадр в PNG.', 'Could not extract a PNG frame.'));
          const frame = new File([blob], 'frame-' + Math.round(position * 1000) + '.png', {type: 'image/png'});
          if (frameURL) URL.revokeObjectURL(frameURL);
          frameURL = URL.createObjectURL(frame);
          const image = el('img', 'frame');
          image.alt = t('Кадр из видео', 'Video frame');
          const download = el('a', 'button', t('Сохранить PNG', 'Save PNG'));
          download.prepend(icon('save'));
          download.href = frameURL;
          download.download = frame.name;
          result.replaceChildren(image, el('p', 'note', [duration(position), size, bytes(frame.size)].join(' · ')),
            button(t('Поделиться кадром', 'Share frame'), 'share', () => share(frame), 'primary'), download);
          offerChat(result, image);
          image.src = frameURL;
          result.scrollIntoView({block: 'nearest'});
        }, 'image/png');
      } catch {
        reset();
        notify(t('Не удалось извлечь кадр. Попробуйте другое видео.', 'Could not extract the frame. Try another video.'));
      }
    });
    panel.append(extract, result);
    return panel;
  }

  function show(next) {
    release();
    const stage = el('div', 'stage');
    const media = el(type === 'photo' ? 'img' : type, 'preview');
    if (type !== 'photo') {
      player = media;
      media.controls = true;
      media.preload = 'metadata';
      media.playsInline = true;
      if (type === 'audio') {
        stage.classList.add('pm-sound');
        stage.append(icon('audio'));
      }
    }
    const error = el('p', 'hint', t('Браузер не смог открыть этот формат. Можно поделиться оригиналом.',
      'This browser could not open this format. You can still share the original.'));
    error.hidden = true;
    stage.append(media, error);
    const info = el('div', 'info');
    const name = el('bdi', 'filename');
    const meta = el('p', 'metadata');
    const count = el('span', 'count');
    count.setAttribute('aria-live', 'polite');
    let framePanel;
    let originalOrder;

    function describe() {
      const file = files[index];
      if (!file) return;
      const width = media.naturalWidth || media.videoWidth;
      const height = media.naturalHeight || media.videoHeight;
      meta.textContent = [bytes(file.size), width && height ? width + ' × ' + height : '',
        duration(media.duration), file.lastModified ? new Date(file.lastModified).toLocaleDateString(locale) : '']
        .filter(Boolean).join(' · ');
    }

    function play() {
      const token = revision;
      const retry = t('Нажмите кнопку воспроизведения на экране.', 'Tap Play on the screen.');
      try {
        media.play()?.catch(failure => {
          if (revision === token && failure.name !== 'AbortError') notify(retry);
        });
        return t('Включаю.', 'Starting playback.');
      } catch {
        return retry;
      }
    }

    // Keep the media element, its volume, native controls and playback settings
    // intact across track changes. Retire a stale PNG and any pending capture.
    function select(target, resume = false) {
      if (closed) return;
      const file = files[target];
      const url = URL.createObjectURL(file);
      releaseFiles();
      index = target;
      currentURL = url;
      name.textContent = file.name;
      count.textContent = (index + 1) + t(' из ', ' of ') + files.length;
      error.hidden = true;
      media.hidden = false;
      if (type === 'photo') media.alt = file.name;
      meta.textContent = bytes(file.size);
      media.src = url;
      if (type === 'video') {
        const panel = frameTool(media, revision);
        framePanel.replaceWith(panel);
        framePanel = panel;
      }
      if (resume) play();
    }

    const repeat = button(t('Повторять файл', 'Repeat one'), 'repeat', () => notify(command('repeat')), 'round');
    const shuffle = button(t('Перемешать', 'Shuffle'), 'shuffle', () => notify(command('shuffle')), 'round');
    function syncModes() {
      repeat.setAttribute('aria-pressed', String(media.loop));
      shuffle.setAttribute('aria-pressed', String(!!originalOrder));
      count.textContent = (index + 1) + t(' из ', ' of ') + files.length;
    }

    function command(action) {
      if (closed || player !== media || !media.isConnected) return '';
      if (action === 'toggle') action = media.paused || media.ended ? 'play' : 'pause';
      if (action === 'shuffle-on' || action === 'shuffle-off') {
        if (action === 'shuffle-on' && originalOrder) return t('Случайный порядок уже включён.', 'Shuffle is already on.');
        if (action === 'shuffle-off' && !originalOrder) return t('Случайный порядок уже выключен.', 'Shuffle is already off.');
        action = 'shuffle';
      }
      if (action === 'next' || action === 'previous' || action === 'shuffle') {
        if (files.length < 2) return t('В списке только один файл.', 'There is only one file in the playlist.');
        if (action === 'shuffle') {
          const selected = files[index];
          if (originalOrder) {
            files = originalOrder;
            originalOrder = undefined;
            index = files.indexOf(selected);
          } else {
            originalOrder = files;
            files = files.slice();
            files.splice(index, 1);
            for (let i = files.length - 1; i > 0; i--) {
              const j = Math.floor(Math.random() * (i + 1));
              [files[i], files[j]] = [files[j], files[i]];
            }
            files.unshift(selected);
            index = 0;
          }
          syncModes();
          return originalOrder ? t('Случайный порядок включён.', 'Shuffle on.') : t('Исходный порядок восстановлен.', 'Shuffle off.');
        }
        const step = action === 'next' ? 1 : -1;
        select((index + step + files.length) % files.length, !media.paused || media.ended);
        return t('Файл ', 'File ') + count.textContent + '.';
      }
      if (action === 'repeat' || action === 'repeat-on' || action === 'repeat-off') {
        media.loop = action === 'repeat' ? !media.loop : action === 'repeat-on';
        syncModes();
        return media.loop ? t('Повтор включён.', 'Repeat on.') : t('Повтор выключен.', 'Repeat off.');
      }
      if (action === 'louder' || action === 'quieter') {
        const up = action === 'louder';
        const level = Math.min(100, Math.max(0, Math.round(media.volume * 100) + (up ? 10 : -10)));
        try {
          media.volume = level / 100;
          if (Math.round(media.volume * 100) !== level) return ''; // hardware-only control
          if (up) media.muted = false;
        } catch { return ''; }
        return t('Громкость ', 'Volume ') + (media.muted ? 0 : level) + '%.';
      }
      if (action === 'pause') {
        media.pause();
        return t('Пауза.', 'Paused.');
      }
      if (!['play','restart','forward','rewind'].includes(action)) return '';
      if (media.error) return t('Не удалось открыть этот файл.', 'This file could not be opened.');
      if (action === 'play') return play();
      try {
        if (action === 'restart') {
          media.currentTime = 0;
          return play();
        }
        if (!Number.isFinite(media.duration)) return t('Дождитесь загрузки файла.', 'Wait for the file to load.');
        const step = action === 'forward' ? 10 : -10;
        media.currentTime = Math.max(0, Math.min(media.currentTime + step, media.duration));
        return t('Позиция ', 'Position ') + duration(media.currentTime) + '.';
      } catch {
        return t('Перемотка недоступна.', 'Seeking is unavailable.');
      }
    }

    media.addEventListener(type === 'photo' ? 'load' : 'loadedmetadata', describe);
    media.addEventListener('error', () => {
      if (!media.isConnected || (type !== 'photo' && !media.error)) return;
      media.hidden = true;
      error.hidden = false;
    });
    if (player) {
      control = activeCommand = command;
      media.addEventListener('ended', () => {
        if (player === media && media.ended && !media.loop && index + 1 < files.length)
          select(index + 1, true);
      });
    }
    const text = el('div', 'details');
    text.append(name, meta);
    info.append(text, button(t('Убрать из просмотра', 'Remove from preview'), 'close', () => {
      if (originalOrder) {
        const selected = files[index];
        files = originalOrder;
        index = files.indexOf(selected);
      }
      files.splice(index, 1);
      if (files.length) show(Math.min(index, files.length - 1));
      else empty();
    }, 'round'));
    view.append(stage);
    const row = el('div', 'pager');
    if (files.length > 1) {
      const turn = step => {
        if (player) command(step === 1 ? 'next' : 'previous');
        else show((index + step + files.length) % files.length);
      };
      if (player) row.append(shuffle);
      row.append(button(player ? t('Предыдущий файл', 'Previous file') : t('Предыдущее фото', 'Previous photo'), 'prev', () => turn(-1), 'round'),
        count, button(player ? t('Следующий файл', 'Next file') : t('Следующее фото', 'Next photo'), 'next', () => turn(1), 'round'));
    }
    if (player) {
      syncModes();
      if (files.length === 1) info.append(repeat);
      else row.append(repeat);
    }
    if (row.children.length) view.append(row);
    const label = {photo: t('Поделиться фото', 'Share photo'), video: t('Поделиться видео', 'Share video'), audio: t('Поделиться аудио', 'Share audio')}[type];
    view.append(info, button(label, 'share', () => share(files[index]), 'primary'));
    if (type === 'photo') offerChat(view, media);
    if (type === 'video') {
      framePanel = el('div');
      view.append(framePanel);
    }
    view.append(el('p', 'note', t('Выберите получателя в меню «Поделиться». В оригинале могут сохраниться дата и геопозиция.',
      'Choose a recipient in the share menu. The original file may include its date and location.')), choices(false));
    select(next);
  }

  empty();
  return cleanup;
}
