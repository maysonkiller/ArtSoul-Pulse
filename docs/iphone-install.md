# Как открыть Pulse 0.6 на iPhone

[English](#english) · [Будильник через «Команды»](iphone-alarm-shortcut.md)

## Сейчас с телефона

1. [Откройте страницу установки](https://maysonkiller.github.io/ArtSoul-Pulse/?open=install) в **Safari**. Если ссылка открылась внутри чата, выберите «Открыть в Safari».
2. Нажмите **Поделиться**. В некоторых версиях Safari кнопка находится в меню **…**.
3. Выберите **На экран «Домой»**. Если доступно, включите **Открыть как веб-приложение**. Нажмите **Добавить**.
4. Откройте иконку **Pulse**. Нажмите **Возможности телефона → Микрофон** и скажите «Проверка». Для разговора выберите **Поговорить**. Если браузер не поддерживает распознавание, нажмите микрофон клавиатуры.
5. Скажите или напишите «Поставь будильник на пять утра на завтра». Веб-приложение покажет дату и обратный отсчёт. Чтобы прозвучал сигнал, [настройте команду Pulse Alarm](iphone-alarm-shortcut.md) и проверьте результат в «Часах».

Если пункта добавления на экран нет, прокрутите меню до конца и выберите «Редактировать действия». [Подсказка Apple](https://support.apple.com/ru-ru/guide/iphone/iphea86e5236/ios)

Иконка открывает автономную веб-версию. Она работает отдельно от личной очереди ChatGPT. История, контакты и разрешения из других установок не переносятся.

## Установка с TestFlight

Для этого нужна ссылка-приглашение на подписанную сборку Pulse от разработчика. В этом выпуске её нет. При наличии приглашения установите [TestFlight](https://apps.apple.com/app/testflight/id899247664), откройте ссылку и нажмите **Принять → Установить**. [Инструкция для разработчика](testflight.md)

Прежний скачанный файл **Pulse-iOS-0.5-unsigned.ipa** не подписан. Вы не пропустили кнопку в «Файлах». Доверие в настройках iPhone не заменяет подпись. Не вводите Apple Account на сайтах чужих сервисов подписи и не устанавливайте незнакомые профили.

Для нативного приложения нужна iOS 17 или новее. Для системных будильников Pulse нужны iOS 26 или новее и отдельное разрешение. Версия указана в **Настройки → Основные → Об этом устройстве**.

## Mac и Xcode

1. Распакуйте проект Xcode из [выпуска 0.6](https://github.com/maysonkiller/ArtSoul-Pulse/releases/tag/v0.6.0-preview) или [сгенерируйте проект из кода](../ios/README.md). Сохраните рядом папки ios и www. Откройте **ios/Pulse.xcodeproj** в Xcode 26 или новее.
2. В **Xcode → Settings → Accounts** добавьте свой Apple Account. Выберите проект Pulse, цель Pulse и вкладку **Signing & Capabilities**. Включите автоматическую подпись, укажите свою Personal Team и уникальный Bundle Identifier.
3. Подключите iPhone и подтвердите доверие к своему Mac. Если устройство запрашивает [режим разработчика](https://developer.apple.com/documentation/xcode/enabling-developer-mode-on-a-device), включите его на телефоне. Выберите iPhone в Xcode и нажмите **Run**.
4. Бесплатная [Personal Team](https://developer.apple.com/help/account/basics/about-your-developer-account/) выдаёт профиль на семь дней. Пересоберите приложение до истечения профиля. Для [TestFlight](https://developer.apple.com/testflight/) нужен отдельный процесс распространения через Apple Developer Program и App Store Connect. Этот релиз не содержит приглашения в TestFlight.

## Windows и личная подпись

Для компьютера с Windows возможен сторонний вариант через [AltStore Classic и AltServer](https://faq.altstore.io/altstore-classic/how-to-install-altstore-windows). Это отдельный продукт. Его совместимость с вашим устройством, версией iOS и Pulse здесь не проверялась. Изучите условия и требования, прежде чем предоставлять стороннему ПО доступ к учётной записи. Не передавайте пароли, двухфакторные коды и ключи в чат. Не загружайте приложение на неизвестные сайты для подписи.

Если вы уже используете AltStore Classic, сохраните IPA в «Файлы» на iPhone. Откройте [My Apps](https://faq.altstore.io/altstore-classic/your-altstore), выберите **+** и укажите файл. Нужен доступ к вашему AltServer для личной подписи и обновлений. Следите за сроком действия подписи. Если хотите использовать только инструменты Apple, выберите Xcode.

## Проверка, прежде чем доверить подъём

1. Разблокируйте устройство и откройте Pulse. Выберите микрофон или напишите «Разбуди меня через пять минут». В диалоге нажмите карточку проверки.
2. Сверьте дату, год и время. В нативной версии подтвердите создание и разрешите будильники. Проверьте, что запись появилась в «Будильниках Pulse». Такие будильники принадлежат Pulse и управляются отдельно от приложения «Часы».
3. Заблокируйте телефон и дождитесь звонка. До проверки используйте второй будильник в «Часах».
4. Для проверки даты произнесите «Поставь будильник на 5 утра на завтра». При местной дате 17 декабря 2026 года ожидается **18 декабря 2026 года, 05:00**. Если сейчас 21:30, на сон остаётся **07:30:00**. В 04:55 17 декабря до того же подъёма остаётся **24:05:00**. Открытие карточки после полуночи не переводит время на 19 декабря.

## English

[Open Pulse in Safari](https://maysonkiller.github.io/ArtSoul-Pulse/?open=install) and choose **Share → Add to Home Screen**. Enable **Open as Web App** when offered, then tap **Add**. Launch the icon and select **Device check**. Use keyboard dictation if speech recognition is unavailable. The standalone web app has no private inbox and cannot use AlarmKit. [Configure a Clock shortcut](iphone-alarm-shortcut.md) for a supported handoff.

A downloaded unsigned IPA cannot be installed by tapping it in Files. A full installation requires a signed build via Xcode or a [TestFlight invitation](testflight.md#english). This preview does not include an invitation. AlarmKit requires iOS 26+ and permission. First verify a five-minute alarm on your own locked device with a backup.
