# ChatGPT plan for Pulse Connected

### Что подключается

На Android выберите сборку **Pulse Connected**. Для iPhone есть [отдельное руководство](../docs/ios-account.md). Обычная сборка не содержит классов ChatPlan и не запрашивает разрешение INTERNET. Вход доступен через настройки приложения после разблокировки телефона. В браузере введите данные только на официальной странице OpenAI. На локальной странице нажмите «Вернуться в Pulse» либо откройте приложение вручную и разблокируйте его. Кнопка лишь открывает приложение. Она не включает коды, токены или персональные данные.

Если OpenAI подтвердил личность без выдачи доступа к тарифу, Pulse сохраняет проверенную регистрацию и открывает локальный профиль. Запросы к моделям блокируются. В разделе «Мой ChatGPT» можно отдельно запросить разрешение на использование тарифа. Повторный вход сверяет идентификаторы регистрации и пользователя.

Если при первой регистрации сервер отклонил код входа, нажмите «Продолжить с ChatGPT» и выберите «Повторить последний вход». Этот вариант доступен один раз в течение десяти минут. Он открывает новый вход в браузере. До проверки личности приложение не сохраняет подключение.

Затем откройте беседу с ChatGPT. Выберите модель и проверьте текст в системном окне. При нажатии «Отправить» запрос уйдёт напрямую в OpenAI и может расходовать лимит вашего тарифа или кредиты. По умолчанию передаётся только показанный текст и каждое новое сообщение нужно подтверждать отдельно.

Галочка **«На время этой беседы»** разрешает отправлять последующие сообщения, включая распознанную речь, без повторного подтверждения. С каждым новым вопросом передаются до трёх последних пар реплик этой беседы, суммарно до 16 384 единиц UTF-16. Действует ограничение в 20 вопросов или 10 минут, начиная с первого нажатия «Отправить». Разрешение и временный контекст удаляются при остановке, закрытии беседы, смене входа, сворачивании приложения, отмене или сбое. Отмена не отзывает сообщение, которое сервер уже получил.

Ответы отображаются как текст. Они не запускают команды телефона. История из приложения ChatGPT и файлы не загружаются. Pulse не подставляет API-ключ и не меняет способ оплаты при ошибке. Проверить расход можно в [настройках ChatGPT](https://chatgpt.com/settings/usage).

Кнопка «Выйти из ChatGPT» прекращает текущий сеанс и запрашивает отзыв токена. Если сервер не подтвердил отзыв, проверьте доступ в настройках ChatGPT. «Забыть подключения» также удаляет сохранённые регистрации с устройства. Если после этого ChatGPT выдаст другую регистрацию, прежний локальный журнал может стать недоступен. Доступность подключения зависит от аккаунта, политики рабочего пространства и региона. Проверка проводилась на тестовых данных без реального входа и расходования лимитов.

### Build and behavior

From the repository root, build the local inference module first as described in the main README. Use the Android SDK paths required by `android/build.sh`, then opt in explicitly.

```sh
CONNECTED=1 bash android/build.sh /tmp/Pulse-Connected.apk
```

Connected uses a separate package and data directory. Network calls for this integration run in native code. WebView network loads stay blocked. Offline builds omit the bridge and all ChatPlan Java sources. No developer API key, secret, proxy, paid API fallback or relayed credentials are used.

1. Choose **Continue with ChatGPT**. For a returning registration, choose a numbered account. The installed app uses a random stable host ID, a fresh PKCE verifier, state and nonce, and an external browser. It listens only on a temporary IPv4 loopback port at `/auth/callback`. Tap **Return to Pulse** or open the app manually. The package-bound browser link carries no authentication data and cannot sign you in. An attempt expires in ten minutes.
2. The public client exchanges the code with the issued client ID. The native implementation verifies RS256 via the issuer’s JWKS, issuer, audience, expiration, issue time, nonce and account binding. It requires the direct plan grant and resource invocation permission before inference. No token, ID token, verifier or authorization code is passed to the web app. Private connection preferences contain the installation ID, a separate random local salt, issued client IDs, installation-bound subject digests and welcome flags. A [verified identity without plan access](https://developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery) opens a local profile. No model or catalog requests are sent. Choosing to enable plan usage repeats OAuth with the same issued client ID and `prompt=consent`.
3. Choose **Start a ChatGPT conversation**. Inspect the message and select a model from the account’s catalog. By default each request requires **Send**. Checking **For this conversation** authorizes follow-ups on this model for up to 10 minutes or 20 questions including the first. Each request can use your plan allowance or credits. The request uses `store: false`, `stream: true` and no tools. Only the conversation option includes recent context from memory, at most three complete pairs of questions and replies totaling 16,384 UTF-16 units. The bridge emits only completed text replies. Stop, leaving the foreground, a failed turn, cancellation or a login change clears consent and context. Cancellation after transmission cannot undo usage. Failures never resubmit prompts.
4. Sign out to request remote revocation. Local tokens exist only in process memory, so killing the app can drop them before remote revocation. Disconnect in ChatGPT settings if access needs to be removed server-side. Forgetting connections clears local registrations but preserves the installation’s host ID. Authorization can be unavailable for an account, workspace or region.

The protocol follows OpenAI’s [registration guide](https://developers.openai.com/siwc/token-sharing-open-source/sign-in), [session management](https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions), [inference requirements](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference) and [preview limits](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations). This integration targets the local open-source client flow. It does not expose a hosted service.

### Session lifecycle

Each verified login gets a random session ID, including repeat logins to the same account. A successful refresh preserves this ID. When a refresh includes an ID token, its signature and account binding must verify again. The bridge checks both the login and the local conversation ID before applying prior consent. Switching profiles always starts without conversation permission.

The local profile ID is a salted digest of the installation-bound, verified account and issued client ID. The private salt survives forgetting registrations. A new client ID creates a separate local profile, because the subject alone cannot distinguish workspaces. This can prevent access to an older local journal. The profile ID is separate from authentication credentials.

The optional quick unlock check uses an isolated HTTPS GET to `https://api64.ipify.org/?format=json`. It has a five-second deadline and rejects redirects, oversized responses and invalid public addresses. The service sees the public IP. The request excludes ChatGPT credentials, profile ID, passphrase and PIN. The native bridge provides the address only to the local UI for comparison. An address may be shared by multiple people.

If the first code exchange returns `invalid_grant`, choose **Continue with ChatGPT** and then **Retry last sign-in**. This follows the [OpenAI code exchange guidance](https://developers.openai.com/siwc/token-sharing-open-source/sign-in). The unverified client ID stays in memory for one retry on the same installation within ten minutes. It cannot replace a saved registration. The second browser flow uses a new authorization code, state, nonce, and PKCE verifier. The app persists a connection only after signature and identity checks. Selecting another option or cancelling the picker discards the retry.

The Android client measures sign-in and token deadlines with `SystemClock.elapsedRealtime()`, which includes deep sleep. Refresh and revocation run serially. A successful rotation records the successor before the UI receives it. If sign-out races with that callback, revocation uses the latest token. An uncertain refresh outcome prevents an already-invalid old token’s HTTP 200 response from being mistaken for confirmed revocation. A validated session arriving after sign-in cancellation is also queued for revocation.

A 401 from a model or response route does not by itself end the local session. Terminal refresh-grant failures require fresh authorization. Error messages may include the HTTP status, a restricted error code, a parameter name and the OpenAI request ID for support. Server messages, tokens and raw response bodies are excluded.

### Offline protocol tests

Use JDK 17+ with the compiler module and a test-only Android JSON compatibility JAR. The following command downloads the dependency once into temporary storage. The test script checks its pinned SHA-256 before use. The Android app uses platform JSON classes.

```sh
export ANDROID_JSON_JAR="$(mktemp)"
curl -fsSL https://repo.maven.apache.org/maven2/com/vaadin/external/google/android-json/0.0.20131108.vaadin1/android-json-0.0.20131108.vaadin1.jar -o "$ANDROID_JSON_JAR"
bash chatgpt-plan/test.sh
```

The JVM tests create temporary RSA signing keys, synthetic JWTs, a loopback socket and in-process HTTPS stubs. Coverage includes replay, client substitution, sign-in retry, invalid identity assertions on sign-in and refresh, reduced scopes, stale sessions, deep sleep, model filtering, streaming limits and revocation. The tests also check that repeated logins have distinct session IDs and stable local profile IDs, expired conversations reject late answers, consent is checked immediately before writing the request body, and history keeps only complete pairs within its size limit.

The network check tests use synthetic HTTPS responses for public and non-public addresses, malformed input, redirects, oversized responses and cancellation. The tests make no real account, plan or IP lookup requests. Live authorization, browser return behavior, device-specific dialogs and network transitions still require physical testing.
