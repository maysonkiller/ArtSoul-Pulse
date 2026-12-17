# ChatGPT plan for Pulse Connected

### Что подключается

Только в отдельной сборке **Pulse Connected** для Android. Обычная сборка не содержит классов ChatPlan и не запрашивает разрешение INTERNET. Вход доступен через настройки приложения после разблокировки телефона. В браузере введите данные только на официальной странице OpenAI. После входа вернитесь в Pulse, разблокируйте приложение и снова откройте настройки.

Если при первой регистрации сервер отклонил код входа, нажмите «Продолжить с ChatGPT» и выберите «Повторить последний вход». Этот вариант доступен один раз в течение десяти минут. Он открывает новый вход в браузере. До проверки личности приложение не сохраняет подключение.

Затем откройте беседу с ChatGPT. Приложение запросит доступные модели для выбранного аккаунта. Перед каждой отправкой проверьте текст в системном окне и выберите модель. Нажатие «Отправить» может расходовать лимит тарифа или кредиты. При отмене до отправки текст остаётся на телефоне. Отмена после отправки не отзывает уже полученное сервером сообщение. Ответы выводятся как текст. История ChatGPT, файлы и предыдущие реплики в запрос не входят. Приложение не подставляет API-ключ и не меняет способ оплаты при ошибке.

Кнопка «Выйти из ChatGPT» прекращает текущий сеанс и запрашивает отзыв токена. Если сервер не подтвердил отзыв, проверьте доступ в настройках ChatGPT. «Забыть подключения» также удаляет сохранённые регистрации с устройства. Для отключения приложения в аккаунте используйте [настройки ChatGPT](https://chatgpt.com/). Доступность зависит от аккаунта, политики рабочего пространства и региона. Проверка проводилась с тестовым сервером, без реального входа и расходования лимитов.

### Build and behavior

From the repository root, build the local inference module first as described in the main README. Use the Android SDK paths required by `android/build.sh`, then opt in explicitly.

```sh
CONNECTED=1 bash android/build.sh /tmp/Pulse-Connected.apk
```

Connected uses a separate package and data directory. Network calls for this integration run in native code. WebView network loads stay blocked. Regular offline builds omit the bridge and all three Java sources. No developer API key, secret, proxy, paid API fallback or relayed credentials are used.

1. Choose **Continue with ChatGPT**. For a returning registration, choose a numbered account. The installed app uses a random stable host ID, a fresh PKCE verifier, state and nonce, and an external browser. It listens only on a temporary IPv4 loopback port at `/auth/callback`. Switch back to Pulse after the browser confirms receipt. An attempt expires in ten minutes.
2. The public client exchanges the code with the issued client ID. The native implementation verifies RS256 via the issuer’s JWKS, issuer, audience, expiration, issue time, nonce and account binding. It requires the direct plan grant and resource invocation permission before inference. No token, ID token, verifier or authorization code is passed to the web app. Only the installation ID, issued client IDs, installation-bound subject digests and consent flags are stored in private preferences.
3. Choose **Start a ChatGPT conversation**. The app fetches the signed-in account’s model catalog. Choose a visible model and inspect the single message in the native dialog. Only **Send** posts that message to the Responses API. This can consume plan allowance or credits. The request uses `store: false`, `stream: true`, one user message and no tools. The bridge emits only a completed text reply. Each new question stands alone. Cancellation after transmission cannot undo usage. Failures never resubmit prompts.
4. Sign out to request remote revocation. Local tokens exist only in process memory, so killing the app can drop them before remote revocation. Disconnect in ChatGPT settings if access needs to be removed server-side. Forgetting connections clears local registrations but preserves the installation’s host ID. Authorization can be unavailable for an account, workspace or region.

The protocol follows OpenAI’s [registration guide](https://developers.openai.com/siwc/token-sharing-open-source/sign-in), [session management](https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions), [inference requirements](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference) and [preview limits](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations). This integration targets the local open-source client flow. It does not expose a hosted service.

### Session lifecycle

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

The JVM tests create temporary RSA signing keys, synthetic JWTs, a real loopback socket and an in-process HTTPS stub. Coverage includes state and code replay, client substitution, single-use registration retry, denied consent, malformed and expired identity assertions, scope matching, deep sleep, route and refresh errors, stale-reference revocation after rotation, model filtering, a single streamed response, incomplete streams and revocation. No account or real plan requests are involved. Live authorization, OEM browser return behavior and device-specific consent dialogs still require physical testing.
