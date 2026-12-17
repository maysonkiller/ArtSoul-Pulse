# Pulse 0.9 · Личный плагин для Dot, Live и Codex

Этот набор превращает голосовую просьбу в ссылку на экран Pulse. У каждого тестировщика свой закрытый сайт ChatGPT Sites и свой плагин. Логин автора, общий сервер, ключ API и компьютер с запущенным Pulse не нужны. Нужен доступ к Sites и созданию плагинов в вашем ChatGPT.

**Проверить без установки плагина** · [Будильник на завтра, 05:00](https://maysonkiller.github.io/ArtSoul-Pulse/v09/#alarm?time=05%3A00&day=tomorrow) · [Голосовой чат](https://maysonkiller.github.io/ArtSoul-Pulse/v09/#chat)

## Одна просьба в ChatGPT

Приложите к новому чату с доступом к Sites эту папку в ZIP или файлы `worker/index.js`, `test.mjs`, `package.json`. Из всего проекта нужны только эти три файла. Если хотите личную публикацию, скопируйте следующий текст.

> Создай для меня новый закрытый ChatGPT Site «Pulse Личный» на шаблоне Worker ESM. Оставь доступ только мне. Скопируй без изменений приложенные worker/index.js и test.mjs в те же места нового проекта. Оставь служебные скрипты шаблона, установи type module в package.json. Сохрани новый идентификатор сайта, включи mcp в capabilities манифеста .openai/hosting.json. Не используй чужие сайты, базы данных, ключи или внешние API. Проверь node test.mjs, сборку, валидацию и POST /mcp. Если проверки успешны, опубликуй сайт только для меня. Используй созданный Sites плагин. Покажи, как его подключить, если он ещё не доступен. Вызови в нём pulse_alarm_link с kind alarm, time 05:00, day tomorrow. Покажи полную ссылку, не открывай её. Если что-то недоступно, сообщи, на каком шаге остановились.

Ответьте на запросы разрешений ChatGPT, если они появятся. После публикации найдите плагин в **Plugins → Personal → Created by you**. Если доступна кнопка **Install** или **Connect**, нажмите её и откройте новый чат. У каждого человека свой экземпляр. На личных аккаунтах и Pro передать плагин Sites другому пользователю по приглашению или ссылке нельзя.

## Голосовая проверка

1. В приложении ChatGPT для iPhone или Android откройте профиль своего Dot → **Customize → Plugins**. Проверьте, доступен ли «Pulse Личный». В ChatGPT Live попросите использовать этот плагин по имени. В Codex выберите установленный плагин, если он доступен. Доступность может отличаться между клиентами и аккаунтами.
2. Скажите «Через Pulse Личный подготовь будильник на завтра на пять утра и дай ссылку». Для второго сценария скажите «Открой голосовой чат Pulse». Если ChatGPT попросит подтверждение, используйте экран.
3. Откройте ссылку на нужном телефоне. Проверьте дату и время. «Завтра» вычисляется при открытии по часам телефона. Если с выдачи ссылки уже наступила полночь, дата может сдвинуться. Для надёжности повторно запросите ссылку. Для установки перейдите в доступное приложение и подтвердите действие. Проверьте результат в нём. В браузере не полагайтесь на звонок при блокировке экрана.

### Текст для Dot без плагина

> Когда я прошу через Pulse подготовить будильник, верни одну кликабельную ссылку вида https://maysonkiller.github.io/ArtSoul-Pulse/v09/#alarm?time=05%3A00&day=tomorrow . Подставь нужные час и минуты в 24-часовом формате с ведущими нулями, сохрани %3A между ними. Для «сегодня» укажи today, для «завтра» tomorrow, без указания дня next. При неясном времени уточни. Для другой даты не делай замену на ближайшее время. Для беседы дай https://maysonkiller.github.io/ArtSoul-Pulse/v09/#chat . Не передавай в адрес другие сведения. Скажи, что мне нужно открыть ссылку и подтвердить действие на телефоне. Не объявляй, что сигнал уже установлен.

## Что именно подключается

`pulse_alarm_link` собирает ссылку из строгого набора полей. Допустимы только `{"kind":"talk"}` и `{"kind":"alarm","time":"05:00","day":"tomorrow"}` с вариантами дня `today`, `tomorrow`, `next`. Обработчик не читает данные аккаунта, не хранит задания и не обращается к телефону или внешним API. Повторный вызов с теми же данными вернёт ту же ссылку. Он не включает микрофон, не планирует сигнал и не проверяет его состояние. Голос и память Dot остаются в ChatGPT. Кнопка беседы открывает собственный экран Pulse.

ChatGPT и Sites обрабатывают запрос по своим правилам. Фрагмент URL после `#` не отправляется серверу GitHub Pages в HTTP-запросе, но виден в тексте чата, адресе, истории браузера и клиентском коде. Не вставляйте секреты. Плагин не передаёт сеанс ChatGPT в веб-приложение Pulse.

Проверка локального кода без сети выполняется командой `node dot-starter/test.mjs` из корня репозитория или `node test.mjs` в папке набора на Node.js 22+. В наборе нет идентификатора существующего сайта. Тесты не проверяют публикацию в вашем аккаунте, доступность плагина в Dot и звонок на вашем телефоне.

---

## English · Personal Pulse plugin

With access to ChatGPT Sites and plugin creation, attach this directory as a ZIP or attach the three source files to a new chat. Use this prompt if you want to publish a private Site.

> Create a new, owner-only ChatGPT Site named Pulse Personal using the Worker ESM starter. Copy the attached worker/index.js and test.mjs unchanged to those paths. Keep the starter build scripts and set the package type to module. Keep the new Site’s own identifier and add mcp to capabilities in .openai/hosting.json. Use no other sites, credentials, databases or external APIs. Run node test.mjs, build and validate the Worker and check POST /mcp. If the checks pass, publish privately for my account. Use the plugin created by Sites, show the connection steps if needed, and call pulse_alarm_link with kind alarm, time 05:00 and day tomorrow. Show the complete clickable link without opening it. Report any unavailable step.

In ChatGPT, check **Plugins → Personal → Created by you**. Install or connect if prompted. Check **Customize → Plugins** in your dot’s mobile profile. In Live, Dot or Codex, where available, ask “Use Pulse Personal to prepare a 5 AM alarm for tomorrow.” Open the returned link on your phone, check the date and confirm there. Tomorrow is relative to the day you open the link. Verify the result in the device app. ChatGPT may require on-screen approval.

Without the plugin, ask your dot to fill in the [alarm link](https://maysonkiller.github.io/ArtSoul-Pulse/v09/#alarm?time=05%3A00&day=tomorrow) with a 24-hour time, encoded colon and day `today`, `tomorrow` or `next`, or to return the [voice chat link](https://maysonkiller.github.io/ArtSoul-Pulse/v09/#chat). Links only open a preview or chat. They cannot schedule alarms, start recording, or transfer your ChatGPT session. The Worker does not persist requests. Time is visible in the conversation, browser and URL fragment. ChatGPT and Sites policies apply. Personal and Pro users each need their own Site plugin. Run `node test.mjs` locally with Node.js 22+. This checks code only.

[ChatGPT Sites and plugins](https://help.openai.com/en/articles/20001547-hosting-a-plugin-with-chatgpt-sites) · [Dot](https://help.openai.com/en/articles/20001530-getting-started-with-your-dot) · [ChatGPT Voice](https://help.openai.com/en/articles/20001274-chatgpt-voice)
