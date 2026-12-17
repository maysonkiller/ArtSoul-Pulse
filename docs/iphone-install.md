# Как открыть Pulse 0.8.0 на iPhone

[English](#english) · [Будильник через «Команды»](iphone-alarm-shortcut.md)

[Голосовой чат](https://maysonkiller.github.io/ArtSoul-Pulse/v08/?open=chat) · [Мой ChatGPT](https://maysonkiller.github.io/ArtSoul-Pulse/v08/?open=account) · [Защита журнала](https://maysonkiller.github.io/ArtSoul-Pulse/v08/?open=protect) · [Настройка голоса](https://maysonkiller.github.io/ArtSoul-Pulse/v08/?open=listen)

**С телефона без Mac** можно открыть веб-версию в Safari. Она поддерживает голосовые команды, а ChatGPT открывает отдельно. **Для входа в свой ChatGPT внутри Pulse** нужна подписанная нативная сборка Connected. [Собрать её на Mac](#mac-и-xcode) можно с бесплатной Personal Team.

## Веб-версия в Safari

1. Откройте [Pulse 0.8.0](https://maysonkiller.github.io/ArtSoul-Pulse/v08/) в **Safari**. Если вы перешли из чата, выберите «Открыть в Safari».
2. Нажмите **Поделиться**. В некоторых версиях Safari кнопка находится в меню **…**.
3. Выберите **На экран «Домой»**. Если доступно, включите **Открыть как веб-приложение**. Нажмите **Добавить**.

Если пункта добавления на экран нет, прокрутите меню до конца и выберите «Редактировать действия». [Подсказка Apple](https://support.apple.com/ru-ru/guide/iphone/iphea86e5236/ios)

Чтобы продолжить разговор с историей ChatGPT, в Pulse выберите **Мой ChatGPT → Открыть ChatGPT**. Выберите беседу в своём аккаунте и включите голосовой режим там. Веб-версия Pulse не получает переписку и разрешения через этот вход.

## Микрофон, разговор и задачи

1. Откройте **Pulse → Голос** (`?open=listen`). Нажмите **Записать 5 секунд**, разрешите микрофон и скажите несколько слов. Нажмите **Прослушать**, затем **Стереть запись**. При сворачивании или уходе из раздела запись удаляется из памяти. Если нет доступа, проверьте разрешение на микрофон для сайта в Safari и настройки конфиденциальности iPhone.
2. В разделе **Голос на устройстве**, если он доступен, выберите **Подключить голос**. Дождитесь загрузки отдельного пакета Vosk для языка интерфейса. Русский пакет занимает около 51 МБ, английский — 47 МБ. Распознавание идёт на устройстве. Нажмите **Начать разговор**.
3. Для системной диктовки нажмите **Открыть поле команды**, затем микрофон клавиатуры. Продиктуйте команду и нажмите **Готово**. Системный сервис может обрабатывать звук вне телефона.
4. На главной выберите **Голосовой чат → Сказать**. Скажите «Создай заметку», дождитесь вопроса, ещё раз нажмите **Сказать** и ответьте «Купить краски». Проверьте карточку и сохраните заметку. В режиме **Диалог**, если он доступен, микрофон включается после ответа. Нажмите **Стоп** для завершения. При необходимости введите текст с клавиатуры.
5. Для передачи в чат откройте **Задача для ИИ** (`?open=workspace`), выберите **Телефон**, **ПК** или **Сайт** и опишите задачу без личных данных. Нажмите **Проверить запрос → Скопировать запрос**, вставьте текст в ChatGPT и отправьте сами. Pulse не подключается удалённо к ПК.

В браузере «Поставь будильник на пять утра на завтра» покажет дату и обратный отсчёт. Чтобы прозвучал сигнал, [настройте команду Pulse Alarm](iphone-alarm-shortcut.md) и проверьте результат в «Часах».

## Mac и Xcode

Для iPhone или iPad с версией системы 17 или новее установите Xcode 26 или новее и [XcodeGen](https://github.com/yonaskolb/XcodeGen) на Mac. Включите код блокировки на телефоне. Для AlarmKit нужна iOS или iPadOS 26+.

1. Сохраните исходники проекта, оставив папки `ios` и `www` рядом. Из корня проекта выполните команды ниже. [Инструкция по сборке](../ios/README.md).

   ```sh
   cd ios
   xcodegen generate
   open Pulse.xcodeproj
   ```

2. В **Xcode → Settings → Accounts** добавьте свой Apple Account. Выберите проект **Pulse**, цель **Pulse**, вкладку **Signing & Capabilities**. Включите **Automatically manage signing**, выберите свою **Personal Team** и уникальный **Bundle Identifier**. В [настройках проекта](../ios/project.yml) по умолчанию включён `PULSE_CONNECTED`.
3. Подключите iPhone и подтвердите доверие к своему Mac. Если Xcode попросит, включите [режим разработчика](https://developer.apple.com/documentation/xcode/enabling-developer-mode-on-a-device). В Xcode выберите свой iPhone и нажмите **Run**.
4. Бесплатная [Personal Team](https://developer.apple.com/help/account/basics/about-your-developer-account/) подходит для личной проверки. Профиль подписи действует **семь дней**. Для продления снова соберите и установите приложение через Xcode. Сохраните ту же команду и Bundle Identifier. Изменение идентификатора создаёт отдельную установку.

Открытия неподписанного IPA в «Файлах» недостаточно для установки. Для [TestFlight](testflight.md) нужно отдельное приглашение на подписанную сборку. Не передавайте пароли и коды Apple в чат или сторонним сайтам подписи.

## Свой ChatGPT в Connected

1. Разблокируйте устройство. В Pulse откройте **Мой ChatGPT → Продолжить с ChatGPT**. Войдите в свой аккаунт на странице OpenAI в окне Safari. Отдельно разрешите использование тарифа. При повторном входе выберите ту же регистрацию.
2. Создайте или разблокируйте защищённый журнал этого профиля. Выберите **Мой ChatGPT → Голосовой чат с ChatGPT**. Нажмите **Сказать** или введите вопрос. При запросе разрешите микрофон и распознавание речи. Системная диктовка может передавать звук Apple.
3. Выберите модель и проверьте текст. **Отправить один раз** передаст в OpenAI только его. **На время этой беседы** разрешает отправку следующих реплик без повторного подтверждения, включая распознанную речь и до трёх последних пар вопросов и ответов. Разрешение заканчивается через **10 минут или 20 вопросов**, включая первый, в зависимости от того, что наступит раньше.
4. Нажмите **Стоп**, закройте беседу или сверните приложение, чтобы прекратить автоматическую отправку. Модель не выполняет команды телефона. История ChatGPT не загружается. Беседа Pulse не добавляется в список чатов ChatGPT.

API-ключ не требуется. Запросы могут расходовать лимит тарифа или кредиты. Доступ зависит от аккаунта, региона и рабочего пространства. [Проверить расход в ChatGPT](https://chatgpt.com/settings/usage). Для смены аккаунта нажмите **Выйти из ChatGPT**. При удалении регистрации и получении новой прежний журнал может стать недоступным.

## Локальный журнал и быстрый вход

Создайте отдельную фразу от 12 символов и PIN из шести цифр. Используйте их только на экране защиты Pulse. Каждая регистрация Connected имеет свой локальный журнал. Safari и нативное приложение хранят данные раздельно. Облачная синхронизация и восстановление забытых секретов не предусмотрены. На новом телефоне нужно войти заново, настроить защиту и выдать разрешения.

На статическом сайте с речевым пакетом и в Connected можно включить **Доверять этому устройству**. Быстрый вход действует до **30 дней** на этом устройстве при совпадении публичного IP. Срок подписи Personal Team остаётся равным семи дням. Pulse сохраняет защищённый ключ журнала, не записывая фразу, PIN и исходный IP.

При включении функции, входе, возврате и раз в минуту в активном приложении Pulse проверяет публичный IP через **ipify**. Сервис видит адрес соединения. Фраза, PIN, аккаунт и записи журнала туда не передаются. При изменении адреса, ошибке проверки или истечении срока снова понадобятся оба секрета. Для отключения выберите **Доступ → Заблокировать**.

**На общем телефоне оставьте быстрый вход выключенным.** Домашняя сеть, мобильный оператор или VPN могут предоставлять один IP многим людям. Любой, кто получит доступ к разблокированному телефону в этой сети, сможет открыть журнал.

## Windows и личная подпись

Для компьютера с Windows возможен сторонний вариант через [AltStore Classic и AltServer](https://faq.altstore.io/altstore-classic/how-to-install-altstore-windows). Это отдельный продукт. Его совместимость с вашим устройством, версией iOS и Pulse здесь не проверялась. Изучите условия и требования, прежде чем предоставлять стороннему ПО доступ к учётной записи. Не передавайте пароли, двухфакторные коды и ключи в чат. Не загружайте приложение на неизвестные сайты для подписи.

Если вы уже используете AltStore Classic, сохраните IPA в «Файлы» на iPhone. Откройте [My Apps](https://faq.altstore.io/altstore-classic/your-altstore), выберите **+** и укажите файл. Нужен доступ к вашему AltServer для личной подписи и обновлений. Следите за сроком действия подписи. Если хотите использовать только инструменты Apple, выберите Xcode.

## Проверка, прежде чем доверить подъём

1. Разблокируйте устройство и откройте Pulse. Выберите микрофон или напишите «Разбуди меня через пять минут». В диалоге нажмите карточку проверки.
2. Сверьте дату, год и время. В нативной версии подтвердите создание и разрешите будильники. Проверьте, что запись появилась в «Будильниках Pulse». Такие будильники принадлежат Pulse и управляются отдельно от приложения «Часы».
3. Заблокируйте телефон и дождитесь звонка. До проверки используйте второй будильник в «Часах».
4. Для проверки даты произнесите «Поставь будильник на 5 утра на завтра». При местной дате 17 декабря 2026 года ожидается **18 декабря 2026 года, 05:00**. Если сейчас 21:30, на сон остаётся **07:30:00**. В 04:55 17 декабря до того же подъёма остаётся **24:05:00**. Открытие карточки после полуночи не переводит время на 19 декабря.

Вход с реальным аккаунтом и работа на физическом iPhone в рамках этой проверки не подтверждены. Проверьте голос, выдачу разрешений и блокировку на своём телефоне.

## English

[Voice chat](https://maysonkiller.github.io/ArtSoul-Pulse/v08/?open=chat) · [My ChatGPT](https://maysonkiller.github.io/ArtSoul-Pulse/v08/?open=account) · [Protect local history](https://maysonkiller.github.io/ArtSoul-Pulse/v08/?open=protect) · [Voice setup](https://maysonkiller.github.io/ArtSoul-Pulse/v08/?open=listen)

### Safari

Open [Pulse 0.8.0](https://maysonkiller.github.io/ArtSoul-Pulse/v08/) in Safari and choose **Share → Add to Home Screen**. Enable **Open as Web App** when offered, then tap **Add**. Choose **My ChatGPT → Open ChatGPT** to use voice in an existing ChatGPT conversation. ChatGPT opens separately.

1. In **Voice setup**, tap **Record 5 seconds**, grant microphone access and speak. Tap **Play recording → Erase recording**. Leaving this section or hiding the page clears the clip.
2. If available, tap **Enable voice** under **On-device voice**. The first Vosk download is about 47 MB for English or 51 MB for Russian. For system dictation, choose **Enter command**, tap the keyboard microphone and select **Go**. A system service may process speech online.
3. Select **Voice chat → Speak**, say “Create a note”, then tap **Speak** again and reply “Buy paint”. Review the card and save the note. Tap **Stop** to end a hands-free conversation.

### Install Connected on your own iPhone

Use iOS or iPadOS 17+, a device passcode, a Mac with Xcode 26+ and [XcodeGen](https://github.com/yonaskolb/XcodeGen). Keep the `ios` and `www` folders together. Run `xcodegen generate` from `ios` and open `Pulse.xcodeproj`. The [project settings](../ios/project.yml) enable `PULSE_CONNECTED` by default.

Add your Apple Account in **Xcode → Settings → Accounts**. Under **Pulse → Signing & Capabilities**, enable automatic signing, choose your **Personal Team** and enter a unique Bundle Identifier. Connect your iPhone, trust the Mac, enable [Developer Mode](https://developer.apple.com/documentation/xcode/enabling-developer-mode-on-a-device) if requested and select your device in Xcode. Press **Run**.

The free [Personal Team](https://developer.apple.com/help/account/basics/about-your-developer-account/) provisioning profile lasts **seven days**. Rebuild and install with the same team and bundle identifier to renew it. An unsigned IPA cannot be installed by tapping it in Files. [TestFlight](testflight.md#english) requires a separate invitation.

### Voice chat with your account

Choose **My ChatGPT → Continue with ChatGPT**, sign in on OpenAI’s page in Safari and authorize plan use. Create or unlock the local journal for this registration. Select **Voice chat with ChatGPT**. Speak or type a question, choose a model and check the text. Apple may process dictation audio.

**Send once** shares only the displayed text with OpenAI. **Allow for this conversation** authorizes follow-ups and up to three prior exchanges for **10 minutes or 20 questions**, whichever comes first. The first question counts. Tap **Stop**, close the conversation or leave the app to end automatic sending. Pulse does not import your ChatGPT history, save this conversation in ChatGPT or run replies as phone commands.

Your account, region and workspace determine access. Each request can use [your plan allowance or credits](https://chatgpt.com/settings/usage). Use **Sign out of ChatGPT** to switch accounts. Use the same registration to return to a journal. A new registration may lose access to the previous journal.

### Local protection

Choose a separate passphrase of at least 12 characters and a six-digit PIN. Journals stay local to each registration. Safari and the installed app use separate storage. There is no cloud sync or passphrase recovery. Set up your account, protection and permissions again on a new phone.

On the static voice site and in Connected, **Trust this device** enables quick unlock for up to **30 days** on the same device and public IP. It does not extend the seven-day Personal Team profile. Pulse stores a protected local key and keeps no copy of your passphrase, PIN or raw IP. At setup, unlock, return and once per minute while active, ipify sees your public IP. The request excludes your account, secrets and journal contents. A changed address, failed check or expired trust requires your passphrase and PIN again. **Settings → Lock Pulse** disables quick unlock.

**Keep this off on shared devices.** Routers, mobile carriers and VPNs can share an IP among many people. Anyone using the unlocked device on that network may be able to open your journal.

For a native alarm, AlarmKit requires iOS 26+ and permission. Safari users can [set up the Clock shortcut](iphone-alarm-shortcut.md). First verify a five-minute alarm on your locked device with a backup. Live sign-in and physical iPhone behavior have not been verified in this review.
